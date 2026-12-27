-- update-225: monthly limits inside multi-month packs + "items will expire" warnings
--
-- Owner decision (27 Dec 2026): when a customer pays for 3 / 6 / 12 months at once, every month has its OWN items.
-- Items must be booked inside that month (the booking day counts), what is left expires when the month ends and the next
-- month starts fresh. The PUBLISH date stays free (the calendar rules are not changed).
--  * New packs only: new column pr_sub_periods.monthly (true for every NEW period with months > 1).
--    Packs sold before this update (2 of them) keep the old rule: one pool for the whole period.
--  * A free listing (funding_listing) stays one pool for the whole pack (it is a single-use coupon with its own expiry).
--  * Warnings: bell + phone push + e-mail (kind sub_notice, same path as the other subscription notices),
--    only when something is still unused. For months before the last one: `remind_days` before the month ends and
--    again the day before. The last month / single months: the existing "ends soon / ends tomorrow" notices now also list
--    what is still unused.
-- Everything is data + closed helpers; nothing new is callable by the browser.

alter table public.pr_sub_periods add column if not exists monthly boolean not null default false;
alter table public.pr_sub_periods add column if not exists exp_sent text[] not null default '{}';

-- every NEW multi-month period is a monthly pack (old rows keep false = one pool)
create or replace function public.trg_sub_period_monthly() returns trigger language plpgsql set search_path = public as $$
begin
  new.monthly := coalesce(new.months, 1) > 1;
  return new;
end $$;
revoke all on function public.trg_sub_period_monthly() from public, anon, authenticated;
drop trigger if exists trg_sub_period_monthly on public.pr_sub_periods;
create trigger trg_sub_period_monthly before insert on public.pr_sub_periods for each row execute function public.trg_sub_period_monthly();

-- share of a total quota that belongs to month k (0-based) of m: the shares always add up to the total
create or replace function public._sub_month_quota(qty int, k int, m int) returns int language sql immutable set search_path = public as $$
  select case when m <= 1 then qty else (qty * (k + 1)) / m - (qty * k) / m end
$$;

-- The month that contains day d: index, number of months, dates, this month's items and what was used in it.
-- Not a monthly pack -> the whole period counts as one month.
create or replace function public._sub_month_state(q public.pr_sub_periods, d date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mm int := case when q.monthly and coalesce(q.months, 1) > 1 then q.months else 1 end;
        md int; k int := 0; ms date; me date; it jsonb; e jsonb; svc text; qty int; n int; items jsonb := '[]'::jsonb; used jsonb := '{}'::jsonb;
begin
  if q.start_day is null or q.end_day is null then return null; end if;
  if mm > 1 then
    md := greatest(q.days / mm, 1);
    k := least(greatest((d - q.start_day) / md, 0), mm - 1);
    ms := q.start_day + k * md;
    me := case when k = mm - 1 then q.end_day else ms + md - 1 end;
  else
    ms := q.start_day; me := q.end_day;
  end if;
  for e in select x from jsonb_array_elements(q.items) x loop
    it := e;
    svc := it ->> 'svc';
    qty := case when jsonb_typeof(it -> 'qty') = 'number' then (it ->> 'qty')::int end;
    if mm > 1 and qty is not null and svc is distinct from 'funding_listing' then
      it := jsonb_set(it, '{qty}', to_jsonb(public._sub_month_quota(qty, k, mm)));
    end if;
    items := items || jsonb_build_array(it);
  end loop;
  for svc, n in
    select o.service_key, sum(o.qty)::int from public.pr_orders o
     where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled', 'rejected')
       and (mm = 1 or ((k = 0 or (o.created_at at time zone 'Asia/Dhaka')::date >= ms) and (k = mm - 1 or (o.created_at at time zone 'Asia/Dhaka')::date <= me)))
     group by 1
  loop
    used := used || jsonb_build_object(svc, n);
  end loop;
  return jsonb_build_object('monthly', mm > 1, 'idx', k, 'of', mm, 'start', ms, 'end', me, 'items', items, 'used', used);
end $$;

-- what is still unused in the month that contains day d: [{svc, left, en, bn}] (unlimited items and the free listing are left out)
create or replace function public._sub_unused(q public.pr_sub_periods, d date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare st jsonb := public._sub_month_state(q, d); it jsonb; l int; r jsonb := '[]'::jsonb; sv public.pr_services;
begin
  if st is null then return r; end if;
  for it in select x from jsonb_array_elements(st -> 'items') x loop
    if it ->> 'svc' = 'funding_listing' or coalesce(jsonb_typeof(it -> 'qty'), '') <> 'number' then continue; end if;
    l := (it ->> 'qty')::int - coalesce((st -> 'used' ->> (it ->> 'svc'))::int, 0);
    if l > 0 then
      select * into sv from public.pr_services where key = it ->> 'svc';
      r := r || jsonb_build_array(jsonb_build_object('svc', it ->> 'svc', 'left', l, 'en', coalesce(sv.name_en, it ->> 'svc'), 'bn', coalesce(sv.name_bn, sv.name_en, it ->> 'svc')));
    end if;
  end loop;
  return r;
end $$;

-- "2 × Article, 1 × Facebook post" (Bangla digits and names when bn is true)
create or replace function public._sub_unused_text(a jsonb, bn boolean) returns text language sql immutable set search_path = public as $$
  select coalesce(string_agg(case when bn then translate(x ->> 'left', '0123456789', '০১২৩৪৫৬৭৮৯') || ' × ' || (x ->> 'bn') else (x ->> 'left') || ' × ' || (x ->> 'en') end, ', ' order by n), '')
    from jsonb_array_elements(a) with ordinality t(x, n)
$$;

revoke all on function public._sub_month_quota(int, int, int), public._sub_month_state(public.pr_sub_periods, date),
  public._sub_unused(public.pr_sub_periods, date), public._sub_unused_text(jsonb, boolean) from public, anon, authenticated;

-- ===== booking: the quota and the usage are those of the CURRENT month for a monthly pack =====
create or replace function public.sub_book_item(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions; sv public.pr_services; v_qty int; dts date[] := '{}'; used int; quota int; in_plan boolean; brief jsonb; oid uuid; ono text;
        fld jsonb; fv text; extra jsonb := '[]'::jsonb; today date := (now() at time zone 'Asia/Dhaka')::date; b jsonb := case when jsonb_typeof(p -> 'brief') = 'object' then p -> 'brief' else '{}'::jsonb end;
        mst jsonb;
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
  if in_plan is distinct from true then raise exception 'PR: not_in_plan'; end if;
  perform pg_advisory_xact_lock(hashtext('subuse:' || q.id::text));
  v_qty := coalesce((p ->> 'qty')::int, 1);
  if v_qty < 1 or v_qty > 50 then raise exception 'PR: qty_invalid'; end if;
  if q.monthly and coalesce(q.months, 1) > 1 then
    -- monthly pack: only this month's share of the item counts, and only what was booked in this month
    mst := public._sub_month_state(q, today);
    select (e ->> 'qty')::int into quota from jsonb_array_elements(mst -> 'items') e where e ->> 'svc' = sv.key limit 1;
    used := coalesce((mst -> 'used' ->> sv.key)::int, 0);
  else
    select coalesce(sum(o.qty), 0)::int into used from public.pr_orders o where o.sub_period_id = q.id and o.service_key = sv.key and o.deleted_at is null and o.status not in ('cancelled', 'rejected');
  end if;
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
end $function$;

-- ===== "My subscription": a monthly pack shows THIS month's items and usage (the page code needs no change for the numbers) =====
create or replace function public.sub_my()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('submy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'sub_no', s.sub_no, 'status', s.status, 'plan_id', s.plan_id, 'plan_key', s.plan_key, 'plan_name_bn', s.plan_name_bn, 'plan_name_en', s.plan_name_en,
      'price', s.price, 'bulk', (select c.bulk from public.pr_custom_plans c where c.sub_id = s.id and c.deleted_at is null limit 1), 'created_at', s.created_at, 'brief', s.brief, 'admin_note', s.admin_note,
      'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cycle', q.cycle, 'start', q.start_day, 'end', q.end_day, 'days', q.days, 'months', q.months, 'list_price', q.list_price, 'price', q.price, 'pay_status', q.pay_status, 'pay_method', q.pay_method,
                    'trx_id', q.trx_id, 'admin_note', q.admin_note, 'perks', q.perks, 'created_at', q.created_at, 'coupon', q.coupon_code, 'discount', q.discount, 'base_price', q.base_price,
                    'monthly', coalesce((ms.st ->> 'monthly')::boolean, false),
                    'm_idx', ms.st -> 'idx', 'm_of', ms.st -> 'of', 'm_start', ms.st -> 'start', 'm_end', ms.st -> 'end',
                    'items', case when coalesce((ms.st ->> 'monthly')::boolean, false) then ms.st -> 'items' else q.items end,
                    'used', (case when coalesce((ms.st ->> 'monthly')::boolean, false) then ms.st -> 'used'
                                  else (select coalesce(jsonb_object_agg(x.service_key, x.n), '{}'::jsonb) from (select o.service_key, sum(o.qty)::int n from public.pr_orders o where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1) x) end)
                            || jsonb_build_object('funding_listing', (select count(*)::int from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)),
                    'svcs', (select coalesce(jsonb_object_agg(sv.key, jsonb_build_object('name_bn', sv.name_bn, 'name_en', sv.name_en, 'icon', sv.icon)), '{}'::jsonb) from public.pr_services sv where sv.key in (select i ->> 'svc' from jsonb_array_elements(q.items) i)),
                    'listing_codes', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'used', exists (select 1 from public.listing_payments lp where lp.coupon_code = c.code and lp.status in ('pending','verified')), 'expires', c.expires_at) order by c.created_at), '[]'::jsonb) from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)
                  ) order by q.cycle desc), '[]'::jsonb)
                  from public.pr_sub_periods q
                  cross join lateral (select public._sub_month_state(q, least(greatest((now() at time zone 'Asia/Dhaka')::date, q.start_day), q.end_day)) as st) ms
                  where q.sub_id = s.id and q.status = 'open'),
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_no', o.order_no, 'service_key', o.service_key, 'name_bn', o.service_name_bn, 'name_en', o.service_name_en, 'qty', o.qty, 'status', o.status,
                    'delivered_url', o.delivered_url, 'created_at', o.created_at, 'period', o.sub_period_id,
                    'dates', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.pr_bookings b where b.order_id = o.id)) order by o.created_at desc), '[]'::jsonb)
                  from public.pr_orders o where o.sub_id = s.id and o.deleted_at is null)
    ) order by s.created_at desc), '[]'::jsonb) into r
  from public.pr_subscriptions s where s.user_id = auth.uid() and s.deleted_at is null;
  return r;
end $function$;

-- ===== reminders: unused items in the "ends soon / ends tomorrow" notices + new "items expire" notices for every month before the last =====
create or replace function public._sub_remind()
returns integer language plpgsql security definer set search_path to 'public' as $function$
declare q record; pr public.pr_sub_periods; n int := 0; today date := (now() at time zone 'Asia/Dhaka')::date; rd int := coalesce(nullif(public._sub_cfg() ->> 'remind_days', '')::int, 5);
        un jsonb; te text; tb text; st jsonb; k int; mo int; me date; urgent boolean; dn text; dbn text;
begin
  -- 1) the period ends soon (first notice)
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.remind_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day between today and today + rd
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    select * into pr from public.pr_sub_periods where id = q.id;
    un := public._sub_unused(pr, today); te := public._sub_unused_text(un, false); tb := public._sub_unused_text(un, true);
    perform public._notify(q.user_id, false, 'sub_notice', 'Your subscription ends soon', 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হচ্ছে',
      q.plan_name_en || ' ends on ' || to_char(q.end_day, 'DD Mon YYYY') || '. '
        || case when te <> '' then 'Not used yet, and it expires then: ' || te || '. Book it in My subscription first, and renew to keep your items and your price.' else 'Renew now to keep your items and your price.' end,
      coalesce(q.plan_name_bn, q.plan_name_en) || ' — মেয়াদ শেষ ' || to_char(q.end_day, 'DD Mon YYYY') || '। '
        || case when tb <> '' then 'এখনো ব্যবহার হয়নি, মেয়াদ শেষে বাতিল হবে: ' || tb || '। আগে “আমার সাবস্ক্রিপশন” থেকে বুক করুন, তারপর আইটেম ও দাম ধরে রাখতে নবায়ন করুন।' else 'আইটেম ও দাম ধরে রাখতে এখনই নবায়ন করুন।' end,
      '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set remind_sent_at = now(), remind2_sent_at = case when q.end_day <= today + 1 then now() else remind2_sent_at end where id = q.id;
    n := n + 1;
  end loop;
  -- 2) last day / tomorrow (second notice)
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.remind_sent_at is not null and p.remind2_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day between today and today + 1
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    select * into pr from public.pr_sub_periods where id = q.id;
    un := public._sub_unused(pr, today); te := public._sub_unused_text(un, false); tb := public._sub_unused_text(un, true);
    perform public._notify(q.user_id, false, 'sub_notice', case when q.end_day = today then 'Your subscription ends today' else 'Your subscription ends tomorrow' end, case when q.end_day = today then 'আপনার সাবস্ক্রিপশন আজ শেষ হচ্ছে' else 'আপনার সাবস্ক্রিপশন কাল শেষ হচ্ছে' end,
      q.plan_name_en || ' — last day is ' || to_char(q.end_day, 'DD Mon YYYY') || '. '
        || case when te <> '' then 'These items expire then: ' || te || '. Book them now, and renew so you do not lose your monthly items.' else 'Renew today so you do not lose your monthly items.' end,
      coalesce(q.plan_name_bn, q.plan_name_en) || ' — শেষ দিন ' || to_char(q.end_day, 'DD Mon YYYY') || '। '
        || case when tb <> '' then 'এই আইটেমগুলো তখন বাতিল হবে: ' || tb || '। এখনই বুক করুন, আর মাসিক আইটেম না হারাতে নবায়ন করুন।' else 'মাসিক আইটেম না হারাতে আজই নবায়ন করুন।' end,
      '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set remind2_sent_at = now() where id = q.id;
    n := n + 1;
  end loop;
  -- 3) the period has ended
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.ended_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day < today and p.end_day >= today - 3
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    perform public._notify(q.user_id, false, 'sub_notice', 'Your subscription has ended', 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে',
      q.plan_name_en || ' ended on ' || to_char(q.end_day, 'DD Mon YYYY') || '. Renew to start a new period.', coalesce(q.plan_name_bn, q.plan_name_en) || ' — মেয়াদ শেষ হয়েছে ' || to_char(q.end_day, 'DD Mon YYYY') || '। নতুন মেয়াদ শুরু করতে নবায়ন করুন।', '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set ended_sent_at = now() where id = q.id;
    n := n + 1;
  end loop;
  -- 4) monthly packs: a month (before the last one) ends soon and items are still unused -> they expire, the next month starts fresh
  for q in select p.id, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.monthly and p.months > 1 and p.start_day is not null and today between p.start_day and p.end_day
              and s.status = 'active' and s.deleted_at is null loop
    select * into pr from public.pr_sub_periods where id = q.id;
    st := public._sub_month_state(pr, today);
    k := (st ->> 'idx')::int; mo := (st ->> 'of')::int; me := (st ->> 'end')::date;
    continue when k >= mo - 1;                       -- the last month is covered by notices 1 and 2
    continue when me - today > rd;
    urgent := me - today <= 1;
    continue when pr.exp_sent @> array[k::text || case when urgent then ':b' else ':a' end];
    un := public._sub_unused(pr, today); te := public._sub_unused_text(un, false); tb := public._sub_unused_text(un, true);
    continue when te = '';                           -- everything used: nothing to warn about
    dn := case when me = today then 'today' when me = today + 1 then 'tomorrow' else 'on ' || to_char(me, 'DD Mon YYYY') end;
    dbn := case when me = today then 'আজ' when me = today + 1 then 'কাল' else to_char(me, 'DD Mon YYYY') || ' তারিখে' end;
    perform public._notify(q.user_id, false, 'sub_notice',
      case when urgent then 'Items expire ' || case when me = today then 'today' else 'tomorrow' end || ' — book them now' else 'Items will expire soon — book them' end,
      case when urgent then 'আইটেম ' || case when me = today then 'আজ' else 'কাল' end || ' বাতিল হবে — এখনই বুক করুন' else 'আইটেম শীঘ্রই বাতিল হবে — বুক করুন' end,
      q.plan_name_en || ' · month ' || (k + 1) || ' of ' || mo || ' ends ' || dn || '. Not used yet: ' || te || '. Unused items expire when the month ends — book them in My subscription before then. Next month starts fresh.',
      coalesce(q.plan_name_bn, q.plan_name_en) || ' · ' || translate((k + 1)::text, '0123456789', '০১২৩৪৫৬৭৮৯') || '/' || translate(mo::text, '0123456789', '০১২৩৪৫৬৭৮৯') || ' নং মাস ' || dbn || ' শেষ হচ্ছে। এখনো ব্যবহার হয়নি: ' || tb || '। মাস শেষে বাকি আইটেম বাতিল হয় — তার আগে “আমার সাবস্ক্রিপশন” থেকে বুক করুন। পরের মাস নতুন করে শুরু হবে।',
      '/pr#subs', jsonb_build_object('period', q.id, 'month', k + 1));
    update public.pr_sub_periods set exp_sent = exp_sent || case when urgent then array[k::text || ':a', k::text || ':b'] else array[k::text || ':a'] end where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $function$;

-- ===== texts (data) =====
-- rule lines shown under the plans on /pr (only if the owner has not edited them)
update public.site_settings set
  value = jsonb_set(jsonb_set(value, '{rules_bn,0}', to_jsonb('প্রতি মাসের মধ্যে আইটেমগুলো বুক করুন; মাস শেষে বাকি আইটেম বাতিল হয় (৩, ৬ বা ১২ মাস একসাথে নিলেও প্রতি মাসের আইটেম আলাদা)। বাতিলের আগে আমরা জানিয়ে দেব।'::text)), '{rules_en,0}', to_jsonb('Book your items within each month; unused items expire when that month ends (with a 3, 6 or 12-month pack every month has its own items). We remind you before they expire.'::text)),
  updated_at = now()
where key = 'pr_subs'
  and value #>> '{rules_bn,0}' = 'মাসের মধ্যে আইটেমগুলো বুক করুন; মেয়াদ শেষে বাকি আইটেম বাতিল হয়।'
  and value #>> '{rules_en,0}' = 'Book your items within the month; unused items expire when the month ends.';

-- help-chat answer about paying several months at once
update public.help_faq set
  a_en = replace(a_en, 'The monthly limits of your plan are added together for the whole period (3 months = 3 times the monthly limit) and you can use them any time inside that period.', 'Every month of the pack has its own items: book them within that month, because unused items expire when the month ends and the next month starts fresh. You can still choose any free day for the publish date, and we remind you before a month ends if some items are still unused.'),
  a_bn = replace(a_bn, 'প্ল্যানের মাসিক সীমা পুরো মেয়াদের জন্য যোগ হয়ে যায় (৩ মাস = মাসিক সীমার ৩ গুণ) এবং মেয়াদের ভেতর যেকোনো সময় ব্যবহার করা যায়।', 'প্যাকের প্রতি মাসের আইটেম আলাদা — যে মাসের আইটেম সেই মাসের মধ্যেই বুক করতে হয়; মাস শেষে বাকি আইটেম বাতিল হয় এবং পরের মাস নতুন করে শুরু হয়। প্রকাশের তারিখ আপনি যেকোনো খালি দিন বেছে নিতে পারবেন। কোনো মাসের আইটেম বাকি থাকলে মাস শেষের আগে আমরা জানিয়ে দেব।')
where q_en = 'Can I pay for several months at once and get a discount?';
