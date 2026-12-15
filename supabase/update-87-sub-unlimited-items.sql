-- update-87: a plan item with NO number means unlimited (bookable as often as the calendar and the month allow).
-- Stored as qty null. A number 1..999 still works as a monthly limit.
create or replace function public._sub_items_norm(a jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i jsonb; o jsonb := '[]'::jsonb; k text; q int;
begin
  if jsonb_typeof(a) is distinct from 'array' or jsonb_array_length(a) > 12 then raise exception 'PR: items_invalid'; end if;
  for i in select * from jsonb_array_elements(a) loop
    k := lower(btrim(coalesce(i ->> 'svc', '')));
    -- qty empty / null = unlimited for that item (still limited by the calendar and the month); otherwise a whole number 1..999
    if coalesce(i ->> 'qty', '') = '' then q := null;
    elsif (i ->> 'qty') ~ '^[0-9]{1,3}$' then q := (i ->> 'qty')::int; if q < 1 then raise exception 'PR: items_invalid'; end if;
    else raise exception 'PR: items_invalid'; end if;
    if k = '' then raise exception 'PR: items_invalid'; end if;
    if not exists (select 1 from public.pr_services where key = k and deleted_at is null) then raise exception 'PR: items_invalid'; end if;
    if exists (select 1 from jsonb_array_elements(o) x where x ->> 'svc' = k) then raise exception 'PR: items_invalid'; end if;
    o := o || jsonb_build_array(jsonb_build_object('svc', k, 'qty', q));
  end loop;
  return o;
end $$;

create or replace function public.sub_book_item(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions; sv public.pr_services; v_qty int; dts date[] := '{}'; used int; quota int; in_plan boolean; brief jsonb; oid uuid; ono text;
        fld jsonb; fv text; extra jsonb := '[]'::jsonb; today date := (now() at time zone 'Asia/Dhaka')::date; b jsonb := case when jsonb_typeof(p -> 'brief') = 'object' then p -> 'brief' else '{}'::jsonb end;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subbook', 30, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into q from public.pr_sub_periods where id = (p ->> 'period')::uuid;
  select * into s from public.pr_subscriptions where id = q.sub_id and deleted_at is null;
  if q.id is null or s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if s.status <> 'active' then raise exception 'PR: sub_not_active'; end if;
  if q.status <> 'open' or q.pay_status <> 'verified' or q.start_day is null or today < q.start_day or today > q.end_day then raise exception 'PR: period_over'; end if;
  select * into sv from public.pr_services where key = lower(coalesce(p ->> 'service', '')) and deleted_at is null and active;
  if sv.id is null then raise exception 'PR: service_unavailable'; end if;
  select true, (i ->> 'qty')::int into in_plan, quota from jsonb_array_elements(q.items) i where i ->> 'svc' = sv.key limit 1;
  if in_plan is distinct from true then raise exception 'PR: not_in_plan'; end if;   -- quota null = unlimited
  perform pg_advisory_xact_lock(hashtext('subuse:' || q.id::text));
  v_qty := coalesce((p ->> 'qty')::int, 1);
  if v_qty < 1 or v_qty > 50 then raise exception 'PR: qty_invalid'; end if;
  select coalesce(sum(o.qty), 0)::int into used from public.pr_orders o where o.sub_period_id = q.id and o.service_key = sv.key and o.deleted_at is null and o.status not in ('cancelled', 'rejected');
  if quota is not null and used + v_qty > quota then raise exception 'PR: quota_left'; end if;
  brief := public._sub_brief(b, true);
  if sv.slot_group is not null then
    begin
      select coalesce(array_agg(t::date order by t), '{}') into dts from jsonb_array_elements_text(case when jsonb_typeof(p -> 'dates') = 'array' then p -> 'dates' else '[]'::jsonb end) t;
    exception when others then raise exception 'PR: date_invalid';
    end;
    if coalesce(array_length(dts, 1), 0) <> v_qty then raise exception 'PR: dates_required'; end if;
    brief := brief - 'date';
  end if;
  for fld in select * from jsonb_array_elements(sv.extra_fields) loop
    fv := public._txt(b #>> array['extra', fld ->> 'id'], case when fld ->> 'type' = 'textarea' then 1200 else 300 end);
    if fv is null then
      if coalesce((fld ->> 'required')::boolean, false) then raise exception 'PR: field_required %', coalesce(fld ->> 'en', fld ->> 'id'); end if;
      continue;
    end if;
    if fld ->> 'type' = 'select' and not exists (select 1 from jsonb_array_elements(coalesce(fld -> 'options', '[]'::jsonb)) o where o ->> 'en' = fv) then raise exception 'PR: field_invalid'; end if;
    if fld ->> 'type' = 'number' and fv !~ '^-?[0-9]+(\.[0-9]+)?$' then raise exception 'PR: field_invalid'; end if;
    if fld ->> 'type' = 'date' and fv !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'PR: field_invalid'; end if;
    if fld ->> 'type' = 'url' and fv !~* '^https?://' then fv := 'https://' || fv; end if;
    extra := extra || jsonb_build_array(jsonb_build_object('id', fld ->> 'id', 'bn', fld ->> 'bn', 'en', fld ->> 'en', 'v', fv));
  end loop;
  if jsonb_array_length(extra) > 0 then brief := brief || jsonb_build_object('extra', extra); end if;
  ono := 'PR-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_order_seq')::text, 4, '0');
  insert into public.pr_orders (order_no, user_id, user_email, service_id, service_key, service_name_en, service_name_bn, qty, unit_price, subtotal, discount, amount, kind, brief, pay_status, paid_at, verified_by, sub_id, sub_period_id)
  values (ono, uid, lower(auth.jwt() ->> 'email'), sv.id, sv.key, sv.name_en, sv.name_bn, v_qty, 0, 0, 0, 0, 'subscription', brief, 'verified', now(), 'subscription', s.id, q.id) returning id into oid;
  if sv.slot_group is not null then perform public._sub_book(oid, sv.slot_group, dts); end if;
  perform public._notify(null, true, 'pr_order', 'Subscription item booked: ' || ono, 'সাবস্ক্রিপশনের আইটেম বুক: ' || ono, sv.name_en || ' × ' || v_qty || ' · ' || s.plan_name_en || ' · ' || (brief ->> 'brand'), sv.name_bn || ' × ' || v_qty || ' · ' || coalesce(s.plan_name_bn, s.plan_name_en) || ' · ' || (brief ->> 'brand'), '/admin/#/pr', jsonb_build_object('order', oid));
  return jsonb_build_object('id', oid, 'order_no', ono, 'dates', to_jsonb(dts), 'left', case when quota is null then null else quota - used - v_qty end);
end $$;
