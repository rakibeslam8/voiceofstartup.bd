-- update-89 (15 Dec 2026): coupons for PR subscriptions + subscribing now needs payment details (no "pay later" for the first month).
-- Existing coupons do NOT work on subscriptions unless the admin ticks a plan (or picks "Subscriptions only"), so nothing already live changes.
-- Applied as migrations "sub_coupons_pay_first_a" (columns, scope, coupon check) and "sub_coupons_pay_first_b" (functions).

-- ===== part a: columns, scope, coupon check =====
alter table public.pr_coupons drop constraint if exists pr_coupons_scope_check;
alter table public.pr_coupons add constraint pr_coupons_scope_check check (scope in ('pr', 'listing', 'all', 'competition', 'sub'));
alter table public.pr_sub_periods add column if not exists coupon_code text, add column if not exists discount numeric not null default 0, add column if not exists base_price numeric;
create index if not exists pr_sub_periods_coupon on public.pr_sub_periods (coupon_code) where coupon_code is not null;

create or replace function public._coupon_check(p_uid uuid, p_code text, p_target text, p_base numeric)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cc text := upper(btrim(coalesce(p_code, ''))); cd public.pr_coupons; used int; usedu int; disc numeric; keys_ok boolean; ok boolean;
  is_comp boolean := coalesce(p_target, '') like 'comp:%'; is_sub boolean := coalesce(p_target, '') like 'sub:%';
begin
  if cc = '' then return jsonb_build_object('coupon', null, 'discount', 0, 'error', null); end if;
  select * into cd from public.pr_coupons where code = cc and deleted_at is null;
  if cd.id is null or not cd.active then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_invalid'); end if;
  keys_ok := cd.service_keys is null or cardinality(cd.service_keys) = 0 or p_target = any(cd.service_keys);
  ok := case cd.scope
          when 'listing' then p_target = 'listing'
          when 'competition' then is_comp and keys_ok
          when 'sub' then is_sub and keys_ok
          when 'pr' then p_target <> 'listing' and not is_comp and not is_sub and keys_ok
          else not is_comp and keys_ok and (not is_sub or (cd.service_keys is not null and cardinality(cd.service_keys) > 0))   -- "everything" coupons reach a subscription plan only when that plan is ticked
        end;
  if not ok then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_not_for_service'); end if;
  if cd.starts_at is not null and cd.starts_at > now() then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_not_started'); end if;
  if cd.expires_at is not null and cd.expires_at <= now() then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_expired'); end if;
  if p_base < cd.min_amount then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_min_amount'); end if;
  select (select count(*) from public.pr_orders where coupon_code = cc and status not in ('cancelled','rejected') and deleted_at is null)
       + (select count(*) from public.listing_payments where coupon_code = cc and status in ('pending','verified'))
       + (select count(*) from public.comp_applications where coupon_code = cc and status <> 'withdrawn' and pay_status in ('pending','verified','waived'))
       + (select count(*) from public.pr_sub_periods where coupon_code = cc and status <> 'cancelled'),
         (select count(*) from public.pr_orders where coupon_code = cc and user_id = p_uid and status not in ('cancelled','rejected') and deleted_at is null)
       + (select count(*) from public.listing_payments where coupon_code = cc and user_id = p_uid and status in ('pending','verified'))
       + (select count(*) from public.comp_applications where coupon_code = cc and user_id = p_uid and status <> 'withdrawn' and pay_status in ('pending','verified','waived'))
       + (select count(*) from public.pr_sub_periods z join public.pr_subscriptions y on y.id = z.sub_id where z.coupon_code = cc and y.user_id = p_uid and z.status <> 'cancelled')
    into used, usedu;
  if cd.max_uses is not null and used >= cd.max_uses then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_used_up'); end if;
  if usedu >= cd.per_user then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_already_used'); end if;
  disc := case when cd.kind = 'percent' then round(p_base * cd.value / 100) else least(cd.value, p_base) end;
  if cd.max_discount is not null then disc := least(disc, cd.max_discount); end if;
  disc := least(greatest(disc, 0), p_base);
  return jsonb_build_object('coupon', cc, 'discount', disc, 'error', null);
end $$;
revoke all on function public._coupon_check(uuid, text, text, numeric) from public, anon, authenticated;

-- ===== part b: member functions =====
-- price check for the subscribe form (no write)
create or replace function public.sub_quote(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl public.pr_plans; cc text := upper(btrim(coalesce(p ->> 'code', ''))); ck jsonb;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subquote', 60, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
  select * into pl from public.pr_plans where key = lower(coalesce(p ->> 'plan', '')) and active and deleted_at is null;
  if pl.id is null then raise exception 'PR: plan_unavailable'; end if;
  ck := public._coupon_check(uid, cc, 'sub:' || pl.key, pl.price);
  return jsonb_build_object('base', pl.price, 'discount', (ck ->> 'discount')::numeric, 'amount', greatest(pl.price - (ck ->> 'discount')::numeric, 0), 'coupon', ck ->> 'coupon', 'coupon_error', ck ->> 'error');
end $$;

-- subscribe: coupon supported, payment details are required unless the total is 0
create or replace function public.sub_subscribe(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl public.pr_plans; brief jsonb; sid uuid; pid uuid; sno text; amt numeric; pe boolean := (public._txt(p ->> 'trx', 40) is not null); today date := (now() at time zone 'Asia/Dhaka')::date;
  cc text := upper(btrim(coalesce(p ->> 'coupon', ''))); ck jsonb; disc numeric := 0;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subnew', 6, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if coalesce((public._sub_cfg() ->> 'enabled')::boolean, false) is not true then raise exception 'PR: subs_off'; end if;
  select * into pl from public.pr_plans where key = lower(coalesce(p ->> 'plan', '')) and active and deleted_at is null;
  if pl.id is null then raise exception 'PR: plan_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtext('subplan:' || pl.id::text));
  perform pg_advisory_xact_lock(hashtext('pruser:' || uid::text));
  if exists (select 1 from public.pr_subscriptions s where s.user_id = uid and s.plan_id = pl.id and s.deleted_at is null and s.status in ('pending', 'active', 'paused')) then raise exception 'PR: sub_exists'; end if;
  if pl.seats is not null and public._sub_seats_used(pl.id) >= pl.seats then raise exception 'PR: sold_out'; end if;
  brief := public._sub_brief(p -> 'brief', false);
  amt := pl.price;
  if cc <> '' then
    if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
    perform pg_advisory_xact_lock(hashtext('prcoupon:' || cc));
    ck := public._coupon_check(uid, cc, 'sub:' || pl.key, pl.price);
    if ck ->> 'error' is not null then raise exception 'PR: %', ck ->> 'error'; end if;
    disc := (ck ->> 'discount')::numeric; amt := greatest(pl.price - disc, 0);
  end if;
  if amt > 0 and not pe then raise exception 'PR: pay_required'; end if;
  sno := 'SUB-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_sub_seq')::text, 4, '0');
  insert into public.pr_subscriptions (sub_no, user_id, user_email, plan_id, plan_key, plan_name_bn, plan_name_en, price, items, perks, status, brief)
  values (sno, uid, lower(auth.jwt() ->> 'email'), pl.id, pl.key, pl.name_bn, pl.name_en, pl.price, pl.items, pl.perks, case when amt = 0 then 'active' else 'pending' end, brief) returning id into sid;
  insert into public.pr_sub_periods (sub_id, cycle, days, price, items, perks, start_day, end_day, pay_status, paid_at, verified_by, coupon_code, discount, base_price)
  values (sid, 1, pl.period_days, amt, pl.items, pl.perks, case when amt = 0 then today end, case when amt = 0 then today + pl.period_days - 1 end, case when amt = 0 then 'verified' else 'none' end,
          case when amt = 0 then now() end, case when amt = 0 then (case when cc <> '' then 'coupon' else 'free' end) end, nullif(cc, ''), disc, case when cc <> '' then pl.price end) returning id into pid;
  if amt > 0 then perform public._sub_apply_payment(pid, coalesce(p ->> 'method', ''), p ->> 'sender', p ->> 'trx'); end if;
  perform public._notify(null, true, 'pr_order', 'New subscription: ' || sno, 'নতুন সাবস্ক্রিপশন: ' || sno, pl.name_en || ' · ৳' || amt::text || case when cc <> '' then ' · coupon ' || cc else '' end || ' · ' || (brief ->> 'brand'), pl.name_bn || ' · ৳' || amt::text || case when cc <> '' then ' · কুপন ' || cc else '' end || ' · ' || (brief ->> 'brand'), '/admin/#/subs', jsonb_build_object('sub', sid));
  return jsonb_build_object('sub_id', sid, 'sub_no', sno, 'period_id', pid, 'amount', amt, 'discount', disc, 'pay_status', (select pay_status from public.pr_sub_periods where id = pid));
end $$;

-- apply / remove a coupon on a month that is still unpaid (renewals, or a month the admin created unpaid)
create or replace function public.sub_apply_coupon(p_period uuid, p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions; cc text := upper(btrim(coalesce(p_code, ''))); base numeric; ck jsonb; disc numeric := 0; net numeric; old text; v_st date;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subcpn', 30, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
  select * into q from public.pr_sub_periods where id = p_period for update;
  select * into s from public.pr_subscriptions where id = q.sub_id and deleted_at is null;
  if q.id is null or s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if q.status <> 'open' or s.status = 'cancelled' or q.pay_status not in ('none', 'rejected') then raise exception 'Payment is not needed for this order'; end if;
  base := coalesce(q.base_price, q.price); old := q.coupon_code;
  if cc = '' then
    update public.pr_sub_periods set price = base, discount = 0, coupon_code = null, base_price = null, updated_at = now() where id = q.id;
    return jsonb_build_object('amount', base, 'discount', 0, 'coupon', null, 'coupon_error', null, 'free', false);
  end if;
  perform pg_advisory_xact_lock(hashtext('prcoupon:' || cc));
  if old is not null then update public.pr_sub_periods set coupon_code = null where id = q.id; end if;   -- this month's own earlier use must not count against the new check
  ck := public._coupon_check(uid, cc, 'sub:' || s.plan_key, base);
  if ck ->> 'error' is not null then
    if old is not null then update public.pr_sub_periods set coupon_code = old where id = q.id; end if;
    return jsonb_build_object('amount', q.price, 'discount', q.discount, 'coupon', old, 'coupon_error', ck ->> 'error', 'free', false);
  end if;
  disc := (ck ->> 'discount')::numeric; net := greatest(base - disc, 0);
  update public.pr_sub_periods set price = net, discount = disc, coupon_code = cc, base_price = base, updated_at = now() where id = q.id;
  if net = 0 then   -- the coupon covers the whole month: start it now, no payment
    v_st := greatest((now() at time zone 'Asia/Dhaka')::date, coalesce((select max(z.end_day) + 1 from public.pr_sub_periods z where z.sub_id = q.sub_id and z.pay_status = 'verified' and z.id <> q.id), (now() at time zone 'Asia/Dhaka')::date));
    update public.pr_sub_periods set pay_status = 'verified', status = 'open', paid_at = now(), verified_by = 'coupon', start_day = v_st, end_day = v_st + q.days - 1, updated_at = now() where id = q.id;
    update public.pr_subscriptions set status = case when status = 'pending' then 'active' else status end, updated_at = now() where id = s.id;
    perform public._notify(null, true, 'pr_order', 'Subscription month started by coupon: ' || s.sub_no, 'কুপনে সাবস্ক্রিপশনের মাস চালু: ' || s.sub_no, s.plan_name_en || ' · coupon ' || cc, coalesce(s.plan_name_bn, s.plan_name_en) || ' · কুপন ' || cc, '/admin/#/subs', jsonb_build_object('sub', s.id));
  end if;
  return jsonb_build_object('amount', net, 'discount', disc, 'coupon', cc, 'coupon_error', null, 'free', net = 0);
end $$;

-- sub_my: periods also show the coupon
create or replace function public.sub_my() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('submy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'sub_no', s.sub_no, 'status', s.status, 'plan_id', s.plan_id, 'plan_key', s.plan_key, 'plan_name_bn', s.plan_name_bn, 'plan_name_en', s.plan_name_en,
      'price', s.price, 'created_at', s.created_at, 'brief', s.brief, 'admin_note', s.admin_note,
      'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cycle', q.cycle, 'start', q.start_day, 'end', q.end_day, 'days', q.days, 'price', q.price, 'pay_status', q.pay_status, 'pay_method', q.pay_method,
                    'trx_id', q.trx_id, 'admin_note', q.admin_note, 'items', q.items, 'perks', q.perks, 'created_at', q.created_at, 'coupon', q.coupon_code, 'discount', q.discount, 'base_price', q.base_price,
                    'used', (select coalesce(jsonb_object_agg(x.service_key, x.n), '{}'::jsonb) from (select o.service_key, sum(o.qty)::int n from public.pr_orders o where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1) x)
                  ) order by q.cycle desc), '[]'::jsonb) from public.pr_sub_periods q where q.sub_id = s.id and q.status = 'open'),
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_no', o.order_no, 'service_key', o.service_key, 'name_bn', o.service_name_bn, 'name_en', o.service_name_en, 'qty', o.qty, 'status', o.status,
                    'delivered_url', o.delivered_url, 'created_at', o.created_at, 'period', o.sub_period_id,
                    'dates', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.pr_bookings b where b.order_id = o.id)) order by o.created_at desc), '[]'::jsonb)
                  from public.pr_orders o where o.sub_id = s.id and o.deleted_at is null)
    ) order by s.created_at desc), '[]'::jsonb) into r
  from public.pr_subscriptions s where s.user_id = auth.uid() and s.deleted_at is null;
  return r;
end $$;

revoke all on function public.sub_quote(jsonb), public.sub_apply_coupon(uuid, text) from public, anon;
grant execute on function public.sub_quote(jsonb), public.sub_apply_coupon(uuid, text) to authenticated;
grant execute on function public.sub_subscribe(jsonb), public.sub_my() to authenticated;
