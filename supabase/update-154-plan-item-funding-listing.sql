-- update-154: "Company listing for funding" becomes a plan ITEM (pick it in Admin -> Plans -> Items, like Article / Reels).
-- A subscriber with an active paid month can claim a one-time 100% listing code (claim = one pr_coupons row).
-- Nothing is charged automatically; nothing existing is changed (plans are NOT touched here).

-- 1) the service (switched OFF = never sold as a normal package; it only exists to be picked as a plan item)
insert into public.pr_services (key, category, icon, name_bn, name_en, desc_bn, desc_en, unit_bn, unit_en, price, min_qty, max_qty, active, popular, sort, slot_group)
select 'funding_listing', 'other', '🏢', 'ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং', 'Company listing for funding',
       'VOSB কোম্পানি ডিরেক্টরিতে ফান্ডিংয়ের জন্য ১টি কোম্পানি ফ্রি লিস্টিং (সাধারণ মূল্য ৳১,০০০)।',
       'List one company in the VOSB directory for funding — free with this plan (normally ৳1,000).',
       'প্রতি লিস্টিং', 'per listing', null, 1, 5, false, false, 150, null
where not exists (select 1 from public.pr_services where key = 'funding_listing');

-- 2) claim a free-listing code (subscriber only, own active paid month only)
create or replace function public.sub_claim_listing(p_period uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions; quota int; in_plan boolean; used int; cc text;
        today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if p_period is null then raise exception 'PR: period_over'; end if;
  if not public.rl_user('sublisting', 10, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into q from public.pr_sub_periods where id = p_period;
  select * into s from public.pr_subscriptions where id = q.sub_id and deleted_at is null;
  if q.id is null or s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if s.status <> 'active' then raise exception 'PR: sub_not_active'; end if;
  if q.status <> 'open' or q.pay_status <> 'verified' or q.start_day is null or today < q.start_day or today > q.end_day then raise exception 'PR: period_over'; end if;
  select true, (i ->> 'qty')::int into in_plan, quota from jsonb_array_elements(q.items) i where i ->> 'svc' = 'funding_listing' limit 1;
  if in_plan is distinct from true then raise exception 'PR: not_in_plan'; end if;
  perform pg_advisory_xact_lock(hashtext('sublist:' || q.id::text));
  select count(*)::int into used from public.pr_coupons where note = 'sublist:' || q.id::text and deleted_at is null;
  if quota is not null and used >= quota then raise exception 'PR: quota_left'; end if;
  cc := 'FL-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
  insert into public.pr_coupons (code, kind, value, min_amount, scope, service_keys, expires_at, max_uses, per_user, active, note)
  values (cc, 'percent', 100, 0, 'listing', null, ((q.end_day + 14)::timestamp at time zone 'Asia/Dhaka'), 1, 1, true, 'sublist:' || q.id::text);
  return jsonb_build_object('code', cc);
end $$;
revoke all on function public.sub_claim_listing(uuid) from public, anon;
grant execute on function public.sub_claim_listing(uuid) to authenticated;

-- 3) sub_my: also returns service names/icons of the month's items (so items that are switched off still show a name),
--    the listing claim count inside "used", and the claimed codes
create or replace function public.sub_my()
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('submy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'sub_no', s.sub_no, 'status', s.status, 'plan_id', s.plan_id, 'plan_key', s.plan_key, 'plan_name_bn', s.plan_name_bn, 'plan_name_en', s.plan_name_en,
      'price', s.price, 'created_at', s.created_at, 'brief', s.brief, 'admin_note', s.admin_note,
      'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cycle', q.cycle, 'start', q.start_day, 'end', q.end_day, 'days', q.days, 'months', q.months, 'list_price', q.list_price, 'price', q.price, 'pay_status', q.pay_status, 'pay_method', q.pay_method,
                    'trx_id', q.trx_id, 'admin_note', q.admin_note, 'items', q.items, 'perks', q.perks, 'created_at', q.created_at, 'coupon', q.coupon_code, 'discount', q.discount, 'base_price', q.base_price,
                    'used', (select coalesce(jsonb_object_agg(x.service_key, x.n), '{}'::jsonb) from (select o.service_key, sum(o.qty)::int n from public.pr_orders o where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1) x)
                            || jsonb_build_object('funding_listing', (select count(*)::int from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)),
                    'svcs', (select coalesce(jsonb_object_agg(sv.key, jsonb_build_object('name_bn', sv.name_bn, 'name_en', sv.name_en, 'icon', sv.icon)), '{}'::jsonb) from public.pr_services sv where sv.key in (select i ->> 'svc' from jsonb_array_elements(q.items) i)),
                    'listing_codes', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'used', exists (select 1 from public.listing_payments lp where lp.coupon_code = c.code and lp.status in ('pending','verified')), 'expires', c.expires_at) order by c.created_at), '[]'::jsonb) from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)
                  ) order by q.cycle desc), '[]'::jsonb) from public.pr_sub_periods q where q.sub_id = s.id and q.status = 'open'),
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_no', o.order_no, 'service_key', o.service_key, 'name_bn', o.service_name_bn, 'name_en', o.service_name_en, 'qty', o.qty, 'status', o.status,
                    'delivered_url', o.delivered_url, 'created_at', o.created_at, 'period', o.sub_period_id,
                    'dates', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.pr_bookings b where b.order_id = o.id)) order by o.created_at desc), '[]'::jsonb)
                  from public.pr_orders o where o.sub_id = s.id and o.deleted_at is null)
    ) order by s.created_at desc), '[]'::jsonb) into r
  from public.pr_subscriptions s where s.user_id = auth.uid() and s.deleted_at is null;
  return r;
end $$;
