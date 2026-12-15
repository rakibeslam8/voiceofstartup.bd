-- update-92 (15 Dec 2026): subscriptions — (1) every coupon type works on subscriptions, (2) subscriber seats: post/reel 3 per day,
-- (3) pay for several months at once with an admin-set discount (pooled limits), (4) e-mail + in-app + push notices for subscribers,
-- (5) longer reminder series. Applied as migrations "sub_months_a" (schema, helpers, mail trigger), "sub_months_b" (functions),
-- "sub_months_c" (reminders, FAQ).

-- ===== part a: schema =====
alter table public.pr_plans add column if not exists bulk jsonb not null default '[]'::jsonb;
alter table public.pr_sub_periods add column if not exists months int not null default 1 check (months between 1 and 24),
  add column if not exists remind2_sent_at timestamptz, add column if not exists ended_sent_at timestamptz;
alter table public.comp_mail_outbox add column if not exists kind text not null default 'comp';
update public.pr_slot_groups set sub_cap = 3 where key in ('post', 'reel');     -- owner: 3 posts per day for subscribers (articles stay 10)

-- bulk = [{"months":3,"percent":10}, ...] : pay N months at once and get percent off
create or replace function public._sub_bulk_norm(a jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare i jsonb; o jsonb := '[]'::jsonb; m int; p int;
begin
  if a is null or jsonb_typeof(a) is distinct from 'array' then return '[]'::jsonb; end if;
  if jsonb_array_length(a) > 6 then raise exception 'PR: bulk_invalid'; end if;
  for i in select * from jsonb_array_elements(a) loop
    m := case when (i ->> 'months') ~ '^[0-9]{1,2}$' then (i ->> 'months')::int end;
    p := case when (i ->> 'percent') ~ '^[0-9]{1,2}$' then (i ->> 'percent')::int end;
    if m is null or p is null or m < 2 or m > 24 or p < 1 or p > 90 then raise exception 'PR: bulk_invalid'; end if;
    if exists (select 1 from jsonb_array_elements(o) x where (x ->> 'months')::int = m) then raise exception 'PR: bulk_invalid'; end if;
    o := o || jsonb_build_array(jsonb_build_object('months', m, 'percent', p));
  end loop;
  return coalesce((select jsonb_agg(x order by (x ->> 'months')::int) from jsonb_array_elements(o) x), '[]'::jsonb);
end $$;

create or replace function public.trg_pr_plans_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.items := public._sub_items_norm(coalesce(new.items, '[]'::jsonb));
  new.perks := public._sub_perks_norm(coalesce(new.perks, '[]'::jsonb));
  new.bulk := public._sub_bulk_norm(coalesce(new.bulk, '[]'::jsonb));
  new.name_bn := btrim(new.name_bn); new.name_en := btrim(new.name_en); new.updated_at := now();
  return new;
end $$;

-- starter discounts (the admin can change or remove them per plan): 3 months 10%, 6 months 15%, 12 months 20%
update public.pr_plans set bulk = '[{"months":3,"percent":10},{"months":6,"percent":15},{"months":12,"percent":20}]'::jsonb where bulk = '[]'::jsonb and deleted_at is null;

-- price of N months of a plan (list price x months, minus the plan's bulk percent). 1 month = list price.
create or replace function public._sub_months_price(pl public.pr_plans, m int) returns numeric language plpgsql stable security definer set search_path = public as $$
declare pct int := 0; b jsonb;
begin
  if m is null or m < 1 or m > 24 then raise exception 'PR: months_invalid'; end if;
  if m > 1 then
    select x into b from jsonb_array_elements(pl.bulk) x where (x ->> 'months')::int = m limit 1;
    if b is null then raise exception 'PR: months_invalid'; end if;
    pct := (b ->> 'percent')::int;
  end if;
  if pl.period_days * m > 800 then raise exception 'PR: months_invalid'; end if;
  return round(pl.price * m * (100 - pct) / 100.0);
end $$;

-- the monthly limits of a plan, times the number of months (an unlimited item stays unlimited)
create or replace function public._sub_items_mul(a jsonb, m int) returns jsonb language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(case when (i ->> 'qty') is null or jsonb_typeof(i -> 'qty') = 'null' then i else jsonb_set(i, '{qty}', to_jsonb(least(((i ->> 'qty')::int) * m, 999))) end), '[]'::jsonb) from jsonb_array_elements(a) i
$$;
revoke all on function public._sub_bulk_norm(jsonb), public._sub_months_price(public.pr_plans, int), public._sub_items_mul(jsonb, int) from public, anon, authenticated;

-- ===== coupons: every type works on subscriptions now (owner decision) =====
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
          when 'pr' then p_target <> 'listing' and not is_comp and keys_ok           -- all PR services AND subscriptions
          else not is_comp and keys_ok                                                -- "everything"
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

-- ===== e-mail copies of subscriber notices (same queue, same sender as the competition e-mails) =====
create or replace function public._sub_mail_on() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> 'mail')::boolean from public.site_settings where key = 'pr_subs'), true) $$;
revoke all on function public._sub_mail_on() from public, anon, authenticated;

create or replace function public.trg_comp_mail_enqueue() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; is_sub boolean;
begin
  if new.for_admin or new.user_id is null or new.kind not in ('comp_stage', 'comp_update', 'sub_notice') then return null; end if;
  is_sub := new.kind = 'sub_notice';
  if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
  if is_sub then if not public._sub_mail_on() then return null; end if; else if not public._comp_mail_on() then return null; end if; end if;
  select lower(email) into em from auth.users where id = new.user_id;
  if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
  insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind)
  values (new.id, new.user_id, em, new.title_en, new.title_bn, new.body_en, new.body_bn, new.link, case when is_sub then 'sub' else 'comp' end);
  return null;
end $$;
revoke all on function public.trg_comp_mail_enqueue() from public, anon, authenticated;

-- ===== part b: multi-month pay, quote, renew, plan list, my subscription, notices =====
alter table public.pr_sub_periods drop constraint if exists pr_sub_periods_days_check;
alter table public.pr_sub_periods add constraint pr_sub_periods_days_check check (days >= 1 and days <= 800);
alter table public.pr_sub_periods add column if not exists list_price numeric;   -- price before the multi-month discount (list price x months)

create or replace function public.sub_quote(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl public.pr_plans; cc text := upper(btrim(coalesce(p ->> 'code', ''))); ck jsonb; m int := 1; base numeric;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subquote', 60, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
  if (p ->> 'months') is not null then m := case when (p ->> 'months') ~ '^[0-9]{1,2}$' then (p ->> 'months')::int else 0 end; end if;
  select * into pl from public.pr_plans where key = lower(coalesce(p ->> 'plan', '')) and active and deleted_at is null;
  if pl.id is null then raise exception 'PR: plan_unavailable'; end if;
  base := public._sub_months_price(pl, m);
  ck := public._coupon_check(uid, cc, 'sub:' || pl.key, base);
  return jsonb_build_object('months', m, 'list', pl.price * m, 'base', base, 'discount', (ck ->> 'discount')::numeric, 'amount', greatest(base - (ck ->> 'discount')::numeric, 0), 'coupon', ck ->> 'coupon', 'coupon_error', ck ->> 'error');
end $$;

create or replace function public.sub_subscribe(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl public.pr_plans; brief jsonb; sid uuid; pid uuid; sno text; amt numeric; pe boolean := (public._txt(p ->> 'trx', 40) is not null); today date := (now() at time zone 'Asia/Dhaka')::date;
  cc text := upper(btrim(coalesce(p ->> 'coupon', ''))); ck jsonb; disc numeric := 0; m int := 1; base numeric; dy int; its jsonb;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subnew', 6, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if coalesce((public._sub_cfg() ->> 'enabled')::boolean, false) is not true then raise exception 'PR: subs_off'; end if;
  if (p ->> 'months') is not null then m := case when (p ->> 'months') ~ '^[0-9]{1,2}$' then (p ->> 'months')::int else 0 end; end if;
  select * into pl from public.pr_plans where key = lower(coalesce(p ->> 'plan', '')) and active and deleted_at is null;
  if pl.id is null then raise exception 'PR: plan_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtext('subplan:' || pl.id::text));
  perform pg_advisory_xact_lock(hashtext('pruser:' || uid::text));
  if exists (select 1 from public.pr_subscriptions s where s.user_id = uid and s.plan_id = pl.id and s.deleted_at is null and s.status in ('pending', 'active', 'paused')) then raise exception 'PR: sub_exists'; end if;
  if pl.seats is not null and public._sub_seats_used(pl.id) >= pl.seats then raise exception 'PR: sold_out'; end if;
  brief := public._sub_brief(p -> 'brief', false);
  base := public._sub_months_price(pl, m); amt := base; dy := pl.period_days * m; its := public._sub_items_mul(pl.items, m);
  if cc <> '' then
    if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
    perform pg_advisory_xact_lock(hashtext('prcoupon:' || cc));
    ck := public._coupon_check(uid, cc, 'sub:' || pl.key, base);
    if ck ->> 'error' is not null then raise exception 'PR: %', ck ->> 'error'; end if;
    disc := (ck ->> 'discount')::numeric; amt := greatest(base - disc, 0);
  end if;
  if amt > 0 and not pe then raise exception 'PR: pay_required'; end if;
  sno := 'SUB-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_sub_seq')::text, 4, '0');
  insert into public.pr_subscriptions (sub_no, user_id, user_email, plan_id, plan_key, plan_name_bn, plan_name_en, price, items, perks, status, brief)
  values (sno, uid, lower(auth.jwt() ->> 'email'), pl.id, pl.key, pl.name_bn, pl.name_en, pl.price, pl.items, pl.perks, case when amt = 0 then 'active' else 'pending' end, brief) returning id into sid;
  insert into public.pr_sub_periods (sub_id, cycle, days, months, price, list_price, items, perks, start_day, end_day, pay_status, paid_at, verified_by, coupon_code, discount, base_price)
  values (sid, 1, dy, m, amt, pl.price * m, its, pl.perks, case when amt = 0 then today end, case when amt = 0 then today + dy - 1 end, case when amt = 0 then 'verified' else 'none' end,
          case when amt = 0 then now() end, case when amt = 0 then (case when cc <> '' then 'coupon' else 'free' end) end, nullif(cc, ''), disc, case when cc <> '' then base end) returning id into pid;
  if amt > 0 then perform public._sub_apply_payment(pid, coalesce(p ->> 'method', ''), p ->> 'sender', p ->> 'trx'); end if;
  perform public._notify(null, true, 'pr_order', 'New subscription: ' || sno, 'নতুন সাবস্ক্রিপশন: ' || sno, pl.name_en || case when m > 1 then ' · ' || m || ' months' else '' end || ' · ৳' || amt::text || case when cc <> '' then ' · coupon ' || cc else '' end || ' · ' || (brief ->> 'brand'), pl.name_bn || case when m > 1 then ' · ' || m || ' মাস' else '' end || ' · ৳' || amt::text || case when cc <> '' then ' · কুপন ' || cc else '' end || ' · ' || (brief ->> 'brand'), '/admin/#/subs', jsonb_build_object('sub', sid));
  if amt = 0 then
    perform public._notify(uid, false, 'sub_notice', 'Your subscription is active', 'আপনার সাবস্ক্রিপশন চালু হয়েছে', pl.name_en || ' · ' || sno || ' · until ' || to_char(today + dy - 1, 'DD Mon YYYY'), pl.name_bn || ' · ' || sno || ' · ' || to_char(today + dy - 1, 'DD Mon YYYY') || ' পর্যন্ত', '/pr#subs', jsonb_build_object('sub', sid));
  end if;
  return jsonb_build_object('sub_id', sid, 'sub_no', sno, 'period_id', pid, 'amount', amt, 'discount', disc, 'months', m, 'pay_status', (select pay_status from public.pr_sub_periods where id = pid));
end $$;

drop function if exists public.sub_renew(uuid);
create or replace function public.sub_renew(p_sub uuid, p_months int default 1) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.pr_subscriptions; pl public.pr_plans; q public.pr_sub_periods; n int; pid uuid; v_items jsonb; v_perks jsonb; pr numeric; lp numeric; dy int; m int := coalesce(p_months, 1);
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subrenew', 10, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into s from public.pr_subscriptions where id = p_sub and deleted_at is null;
  if s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if s.status not in ('active', 'paused') then raise exception 'PR: sub_not_active'; end if;
  perform pg_advisory_xact_lock(hashtext('subrenew:' || s.id::text));
  select * into q from public.pr_sub_periods where sub_id = s.id and status = 'open' and pay_status in ('none', 'pending', 'rejected') order by cycle desc limit 1;
  if q.id is not null then return jsonb_build_object('period_id', q.id, 'amount', q.price, 'months', q.months, 'pay_status', q.pay_status, 'existing', true); end if;
  select * into pl from public.pr_plans where id = s.plan_id and active and deleted_at is null;
  select coalesce(max(cycle), 0) + 1 into n from public.pr_sub_periods where sub_id = s.id;
  if pl.id is not null then
    pr := public._sub_months_price(pl, m); lp := pl.price * m; v_items := public._sub_items_mul(pl.items, m); v_perks := pl.perks; dy := pl.period_days * m;
  else
    if m <> 1 then raise exception 'PR: months_invalid'; end if;
    pr := s.price; lp := s.price; v_items := s.items; v_perks := s.perks; dy := 30;
  end if;
  insert into public.pr_sub_periods (sub_id, cycle, days, months, price, list_price, items, perks, pay_status) values (s.id, n, dy, m, pr, lp, v_items, v_perks, 'none') returning id into pid;
  return jsonb_build_object('period_id', pid, 'amount', pr, 'months', m, 'pay_status', 'none', 'existing', false);
end $$;
revoke all on function public.sub_renew(uuid, int) from public, anon;
grant execute on function public.sub_renew(uuid, int) to authenticated;

-- public plan list carries the multi-month discounts; "my subscription" carries months + list price
do $$ declare d text; begin
  select pg_get_functiondef('public.get_pr_plans()'::regprocedure) into d;
  if position('''bulk''' in d) = 0 then
    if position('''perks'', p.perks,' in d) = 0 then raise exception 'get_pr_plans pattern not found'; end if;
    d := replace(d, '''perks'', p.perks,', '''perks'', p.perks, ''bulk'', p.bulk,');
    execute d;
  end if;
  select pg_get_functiondef('public.sub_my()'::regprocedure) into d;
  if position('''list_price''' in d) = 0 then
    if position('''days'', q.days,' in d) = 0 then raise exception 'sub_my pattern not found'; end if;
    d := replace(d, '''days'', q.days,', '''days'', q.days, ''months'', q.months, ''list_price'', q.list_price,');
    execute d;
  end if;
end $$;

-- notices to the subscriber (bell + phone push + e-mail copy): kind 'sub_notice'
create or replace function public.admin_sub_verify(p_period uuid, p_ok boolean, p_note text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.pr_sub_periods; s public.pr_subscriptions; v_st date; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into q from public.pr_sub_periods where id = p_period for update;
  if q.id is null then raise exception 'Not found'; end if;
  select * into s from public.pr_subscriptions where id = q.sub_id;
  if p_ok then
    v_st := greatest(today, coalesce((select max(z.end_day) + 1 from public.pr_sub_periods z where z.sub_id = q.sub_id and z.pay_status = 'verified' and z.id <> q.id), today));
    update public.pr_sub_periods set pay_status = 'verified', status = 'open', paid_at = now(), verified_by = 'admin', start_day = v_st, end_day = v_st + q.days - 1, admin_note = nullif(left(coalesce(p_note, ''), 300), ''), updated_at = now() where id = q.id;
    update public.pr_subscriptions set status = case when status in ('pending', 'cancelled') then 'active' else status end, updated_at = now() where id = s.id;
    perform public._notify(s.user_id, false, 'sub_notice', 'Your subscription is active', 'আপনার সাবস্ক্রিপশন চালু হয়েছে', s.plan_name_en || ' · ' || s.sub_no || ' · ' || to_char(v_st, 'DD Mon') || ' – ' || to_char(v_st + q.days - 1, 'DD Mon YYYY'), coalesce(s.plan_name_bn, s.plan_name_en) || ' · ' || s.sub_no || ' · ' || to_char(v_st, 'DD Mon') || ' – ' || to_char(v_st + q.days - 1, 'DD Mon YYYY'), '/pr#subs', jsonb_build_object('sub', s.id));
  else
    update public.pr_sub_periods set pay_status = 'rejected', admin_note = nullif(left(coalesce(p_note, ''), 300), ''), updated_at = now() where id = q.id;
    perform public._notify(s.user_id, false, 'sub_notice', 'Subscription payment not accepted', 'সাবস্ক্রিপশনের পেমেন্ট গৃহীত হয়নি', coalesce(nullif(p_note, ''), 'Please send the correct payment details again.') || ' · ' || s.sub_no, coalesce(nullif(p_note, ''), 'সঠিক তথ্য দিয়ে আবার পেমেন্ট করুন।') || ' · ' || s.sub_no, '/pr#subs', jsonb_build_object('sub', s.id));
  end if;
  return jsonb_build_object('id', q.id, 'ok', p_ok);
end $$;

-- a renewal started by a 100% coupon also tells the subscriber
do $$ declare d text; begin
  select pg_get_functiondef('public.sub_apply_coupon(uuid,text)'::regprocedure) into d;
  if position('sub_notice' in d) = 0 then
    if position('  return jsonb_build_object(''amount'', net,' in d) = 0 then raise exception 'sub_apply_coupon pattern not found'; end if;
    d := replace(d, E'    perform public._notify(null, true, ''pr_order'', ''Subscription month started by coupon: ''',
      E'    perform public._notify(uid, false, ''sub_notice'', ''Your subscription is active'', ''আপনার সাবস্ক্রিপশন চালু হয়েছে'', s.plan_name_en || '' · '' || s.sub_no || '' · '' || to_char(v_st, ''DD Mon'') || '' – '' || to_char(v_st + q.days - 1, ''DD Mon YYYY''), coalesce(s.plan_name_bn, s.plan_name_en) || '' · '' || s.sub_no || '' · '' || to_char(v_st, ''DD Mon'') || '' – '' || to_char(v_st + q.days - 1, ''DD Mon YYYY''), ''/pr#subs'', jsonb_build_object(''sub'', s.id));\n    perform public._notify(null, true, ''pr_order'', ''Subscription month started by coupon: ''');
    execute d;
  end if;
end $$;

-- ===== part c: reminders (first, last-day, ended) =====
create or replace function public._sub_remind() returns integer language plpgsql security definer set search_path = public as $$
declare q record; n int := 0; today date := (now() at time zone 'Asia/Dhaka')::date; rd int := coalesce(nullif(public._sub_cfg() ->> 'remind_days', '')::int, 5);
begin
  -- 1) a few days before the end
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.remind_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day between today and today + rd
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    perform public._notify(q.user_id, false, 'sub_notice', 'Your subscription ends soon', 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হচ্ছে',
      q.plan_name_en || ' ends on ' || to_char(q.end_day, 'DD Mon YYYY') || '. Renew now to keep your items and your price.', coalesce(q.plan_name_bn, q.plan_name_en) || ' — মেয়াদ শেষ ' || to_char(q.end_day, 'DD Mon YYYY') || '। আইটেম ও দাম ধরে রাখতে এখনই নবায়ন করুন।', '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set remind_sent_at = now(), remind2_sent_at = case when q.end_day <= today + 1 then now() else remind2_sent_at end where id = q.id;
    n := n + 1;
  end loop;
  -- 2) last day / tomorrow, if still not renewed
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.remind_sent_at is not null and p.remind2_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day between today and today + 1
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    perform public._notify(q.user_id, false, 'sub_notice', case when q.end_day = today then 'Your subscription ends today' else 'Your subscription ends tomorrow' end, case when q.end_day = today then 'আপনার সাবস্ক্রিপশন আজ শেষ হচ্ছে' else 'আপনার সাবস্ক্রিপশন কাল শেষ হচ্ছে' end,
      q.plan_name_en || ' — last day is ' || to_char(q.end_day, 'DD Mon YYYY') || '. Renew today so you do not lose your monthly items.', coalesce(q.plan_name_bn, q.plan_name_en) || ' — শেষ দিন ' || to_char(q.end_day, 'DD Mon YYYY') || '। মাসিক আইটেম না হারাতে আজই নবায়ন করুন।', '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set remind2_sent_at = now() where id = q.id;
    n := n + 1;
  end loop;
  -- 3) ended yesterday (or a few days ago) and not renewed
  for q in select p.id, p.end_day, s.user_id, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.ended_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day < today and p.end_day >= today - 3
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    perform public._notify(q.user_id, false, 'sub_notice', 'Your subscription has ended', 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে',
      q.plan_name_en || ' ended on ' || to_char(q.end_day, 'DD Mon YYYY') || '. Renew to start a new period.', coalesce(q.plan_name_bn, q.plan_name_en) || ' — মেয়াদ শেষ হয়েছে ' || to_char(q.end_day, 'DD Mon YYYY') || '। নতুন মেয়াদ শুরু করতে নবায়ন করুন।', '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set ended_sent_at = now() where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._sub_remind() from public, anon, authenticated;
