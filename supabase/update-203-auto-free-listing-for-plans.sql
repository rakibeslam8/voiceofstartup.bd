-- update-203: Pro / Premium subscribers get their free company listing AUTOMATICALLY wherever they list (owner request 26 Dec 2026 11:25).
--  * the plan item "funding_listing" (qty 1) is put back in Pro and Premium (it had been replaced by a plain text line on 24 Dec 08:35),
--    and added to the open months / subscriptions of Pro and Premium subscribers
--  * listing_sub_free(): tells the signed-in person if a free listing from their plan is still available
--  * apply_listing_free(company, null): with no code it uses the plan's free listing (makes the single-use 100% coupon itself and applies it)
-- Nothing is charged; the waived fee is recorded as a coupon payment of 0 (no income), exactly like a coupon code.

create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn); d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;

-- closed helper: take one free listing from the person's current paid month (returns the coupon code, or null)
create or replace function public._sub_listing_take(p_uid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare q record; used int; cc text; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if p_uid is null then return null; end if;
  for q in
    select p.id, p.end_day, (e.i ->> 'qty')::int as qty
      from public.pr_sub_periods p
      join public.pr_subscriptions s on s.id = p.sub_id and s.deleted_at is null and s.status = 'active' and s.user_id = p_uid
      cross join lateral jsonb_array_elements(p.items) as e(i)
     where p.status = 'open' and p.pay_status = 'verified' and p.start_day is not null and today between p.start_day and p.end_day
       and e.i ->> 'svc' = 'funding_listing'
     order by p.end_day, p.id
  loop
    perform pg_advisory_xact_lock(hashtext('sublist:' || q.id::text));
    select count(*)::int into used from public.pr_coupons where note = 'sublist:' || q.id::text and deleted_at is null;
    if q.qty is null or used < q.qty then
      cc := 'FL-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
      insert into public.pr_coupons (code, kind, value, min_amount, scope, service_keys, expires_at, max_uses, per_user, active, note)
      values (cc, 'percent', 100, 0, 'listing', null, ((q.end_day + 14)::timestamp at time zone 'Asia/Dhaka'), 1, 1, true, 'sublist:' || q.id::text);
      return cc;
    end if;
  end loop;
  return null;
end $$;
revoke all on function public._sub_listing_take(uuid) from public, anon, authenticated;

-- for the listing screen: is a free listing from the plan available to me?
create or replace function public.listing_sub_free() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); r record; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if uid is null then return jsonb_build_object('available', false); end if;
  for r in
    select p.id, s.plan_name_en, s.plan_name_bn, (e.i ->> 'qty')::int as qty
      from public.pr_sub_periods p
      join public.pr_subscriptions s on s.id = p.sub_id and s.deleted_at is null and s.status = 'active' and s.user_id = uid
      cross join lateral jsonb_array_elements(p.items) as e(i)
     where p.status = 'open' and p.pay_status = 'verified' and p.start_day is not null and today between p.start_day and p.end_day
       and e.i ->> 'svc' = 'funding_listing'
     order by p.end_day, p.id
  loop
    if r.qty is null or (select count(*) from public.pr_coupons c where c.note = 'sublist:' || r.id::text and c.deleted_at is null) < r.qty then
      return jsonb_build_object('available', true, 'plan_en', r.plan_name_en, 'plan_bn', r.plan_name_bn);
    end if;
  end loop;
  return jsonb_build_object('available', false);
end $$;
revoke all on function public.listing_sub_free() from public, anon;
grant execute on function public.listing_sub_free() to authenticated;

-- apply_listing_free: no code = use the plan's free listing
do $$
begin
  perform pg_temp._patch('public.apply_listing_free(uuid,text)'::regprocedure,
    $q$if cc = '' then raise exception 'PR: coupon_invalid'; end if;$q$,
    $q$if cc = '' then cc := coalesce(public._sub_listing_take(uid), ''); end if;
  if cc = '' then raise exception 'PR: coupon_invalid'; end if;$q$);
end $$;

-- data: the item is back in Pro and Premium (and the duplicate text line is removed)
update public.pr_plans
   set items = items || '[{"svc":"funding_listing","qty":1}]'::jsonb,
       perks = coalesce((select jsonb_agg(x) from jsonb_array_elements(perks) x where x ->> 'en' is distinct from '1 company listing for funding'), '[]'::jsonb),
       updated_at = now()
 where key in ('pro', 'premium') and not (items @> '[{"svc":"funding_listing"}]'::jsonb);

-- data: open months and active subscriptions of Pro / Premium get the item too (same plan, same promise)
update public.pr_sub_periods p
   set items = p.items || '[{"svc":"funding_listing","qty":1}]'::jsonb,
       perks = coalesce((select jsonb_agg(x) from jsonb_array_elements(p.perks) x where x ->> 'en' is distinct from '1 company listing for funding'), '[]'::jsonb)
  from public.pr_subscriptions s
 where s.id = p.sub_id and s.deleted_at is null and s.status = 'active' and s.plan_key in ('pro', 'premium')
   and p.status = 'open' and not (p.items @> '[{"svc":"funding_listing"}]'::jsonb);
update public.pr_subscriptions s
   set items = s.items || '[{"svc":"funding_listing","qty":1}]'::jsonb,
       perks = coalesce((select jsonb_agg(x) from jsonb_array_elements(s.perks) x where x ->> 'en' is distinct from '1 company listing for funding'), '[]'::jsonb)
 where s.deleted_at is null and s.status = 'active' and s.plan_key in ('pro', 'premium') and not (s.items @> '[{"svc":"funding_listing"}]'::jsonb);

-- one-off data step (done by the owner in Admin > Companies > Payments, not part of this migration):
-- the pending ৳1,000 payment of company "Jutopia" (VL-4F8CA6F6) re-used the TrxID of her Pro subscription payment, so it is to be REJECTED
-- with a note; the company then goes back to "changes requested" and she can use the free listing on the payment step.
