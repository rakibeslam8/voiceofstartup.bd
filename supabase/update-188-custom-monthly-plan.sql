-- update-188: "Custom plan" in the monthly plans (owner 25 Dec 2026 14:09).
-- The customer picks any of our services and how many per month, sends it as a request (no payment). The admin sees a price ESTIMATE worked out from the
-- LIVE prices at that moment, sets the monthly quote (+ multi-month discounts), the customer then chooses 1 / 3 / 6 / 12 months and pays like any other plan.
-- After the payment the normal subscription system takes over (verify, My subscription, booking, renewals, reminders, invoices).
-- Security: new table has RLS (admin only); every function is security definer with a fixed search_path; customer functions need a signed-in user and are rate limited;
-- admin functions call is_admin(); helpers are closed to browsers; the private settings row (site_settings.pr_custom) is admin-only.

-- 1) table + private settings
create sequence if not exists public.pr_custom_seq;
create table if not exists public.pr_custom_plans (
  id uuid primary key default gen_random_uuid(),
  req_no text not null unique,
  user_id uuid not null,
  user_email text,
  items jsonb not null default '[]'::jsonb,
  brief jsonb not null default '{}'::jsonb,
  note text check (note is null or char_length(note) <= 1200),
  status text not null default 'requested' check (status in ('requested', 'quoted', 'accepted', 'declined', 'cancelled', 'expired')),
  monthly_price numeric check (monthly_price is null or (monthly_price > 0 and monthly_price <= 10000000)),
  bulk jsonb not null default '[]'::jsonb,
  quote_note text check (quote_note is null or char_length(quote_note) <= 600),
  valid_until date,
  quoted_at timestamptz,
  est_suggest numeric,
  months int check (months is null or months between 1 and 24),
  sub_id uuid references public.pr_subscriptions (id),
  admin_note text check (admin_note is null or char_length(admin_note) <= 400),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists pr_custom_plans_user_idx on public.pr_custom_plans (user_id);
create index if not exists pr_custom_plans_sub_idx on public.pr_custom_plans (sub_id) where sub_id is not null;
create unique index if not exists pr_custom_plans_open_uq on public.pr_custom_plans (user_id) where status in ('requested', 'quoted') and deleted_at is null;
alter table public.pr_custom_plans enable row level security;
drop policy if exists "Admin reads custom plans" on public.pr_custom_plans;
create policy "Admin reads custom plans" on public.pr_custom_plans for select to authenticated using (public.is_admin());
revoke all on public.pr_custom_plans from anon, authenticated;
grant select on public.pr_custom_plans to authenticated;
drop trigger if exists audit_pr_custom_plans on public.pr_custom_plans;
create trigger audit_pr_custom_plans after insert or update or delete on public.pr_custom_plans for each row execute function public._audit();

insert into public.site_settings (key, value) values ('pr_custom', '{"enabled": true, "exclude": ["combo"], "bulk": [{"months": 3, "percent": 10}, {"months": 6, "percent": 15}, {"months": 12, "percent": 20}], "valid_days": 7, "floor_pct": 10, "rates": {}}'::jsonb) on conflict (key) do nothing;

-- 2) helpers (closed to browsers)
create or replace function public._custom_cfg() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.site_settings where key = 'pr_custom'), '{}'::jsonb)
$$;

create or replace function public._custom_items(a jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare o jsonb; i jsonb; ex jsonb := coalesce(public._custom_cfg() -> 'exclude', '["combo"]'::jsonb);
begin
  o := public._sub_items_norm(a);
  if jsonb_array_length(o) < 1 then raise exception 'PR: items_invalid'; end if;
  for i in select * from jsonb_array_elements(o) loop
    if (i ->> 'qty')::int > 99 or ex ? (i ->> 'svc') then raise exception 'PR: items_invalid'; end if;
    if not exists (select 1 from public.pr_services s where s.key = i ->> 'svc' and s.active and s.deleted_at is null) then raise exception 'PR: service_unavailable'; end if;
  end loop;
  return o;
end $$;

create or replace function public._custom_summary(a jsonb, bn boolean) returns text language sql stable security definer set search_path = public as $$
  select coalesce(string_agg((i ->> 'qty') || ' × ' || case when bn then coalesce(s.name_bn, i ->> 'svc') else coalesce(s.name_en, i ->> 'svc') end, ', ' order by t.ord), '')
    from jsonb_array_elements(coalesce(a, '[]'::jsonb)) with ordinality t(i, ord) left join public.pr_services s on s.key = i ->> 'svc'
$$;

-- The price estimate for the admin. Everything is read from the live tables at the moment it is called:
--  * priced services: today's list price x quantity
--  * services without a list price: the rate the admin typed (now or saved in settings), else the average of the real orders of the last 180 days, else "no price" (flagged)
--  * the bundle discount = the least-discounted active plan whose items are ALL priced (price / list worth); if no such plan, the least-discounted active plan
--  * suggested = priced list total x that ratio + the flat (rate / recent) total, rounded to 50 (100 above 20,000)
create or replace function public._custom_estimate(p_items jsonb, p_rates jsonb default null) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb := public._custom_cfg(); sr jsonb := coalesce(cfg -> 'rates', '{}'::jsonb); rt jsonb := case when jsonb_typeof(p_rates) = 'object' then p_rates else '{}'::jsonb end;
  i jsonb; s public.pr_services; svc text; q int; unit numeric; src text; rate numeric; rec_avg numeric; rec_n int; lines jsonb := '[]'::jsonb; list_total numeric := 0; flat_total numeric := 0; missing jsonb := '[]'::jsonb;
  pl record; worth numeric; allp boolean; ratio numeric; pu numeric; plans_j jsonb := '[]'::jsonb; ref numeric; ref_all numeric; basis text;
  fp numeric := coalesce(nullif(cfg ->> 'floor_pct', '')::numeric, 10); sug numeric; low numeric; high numeric; step numeric; bk jsonb; b jsonb; mon jsonb := '[]'::jsonb;
begin
  for i in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    svc := i ->> 'svc'; q := coalesce(nullif(i ->> 'qty', '')::int, 1);
    select * into s from public.pr_services x where x.key = svc;
    select round(avg(o.unit_price)), count(*)::int into rec_avg, rec_n from public.pr_orders o
     where o.service_key = svc and o.kind in ('paid', 'quote') and o.unit_price > 0 and o.deleted_at is null and o.status not in ('cancelled', 'rejected') and o.created_at > now() - interval '180 days';
    unit := null; src := 'none'; rate := null;
    if coalesce(s.price, 0) > 0 then unit := s.price; src := 'list';
    else
      rate := case when (rt ->> svc) ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then (rt ->> svc)::numeric when (sr ->> svc) ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then (sr ->> svc)::numeric end;
      if coalesce(rate, 0) > 0 then unit := rate; src := 'rate';
      elsif coalesce(rec_avg, 0) > 0 then unit := rec_avg; src := 'recent'; end if;
    end if;
    if src = 'list' then list_total := list_total + unit * q; elsif src <> 'none' then flat_total := flat_total + unit * q; else missing := missing || to_jsonb(svc); end if;
    lines := lines || jsonb_build_array(jsonb_build_object('svc', svc, 'name', coalesce(s.name_en, svc), 'icon', s.icon, 'unit_en', s.unit_en, 'qty', q, 'unit', unit, 'source', src, 'line', case when unit is null then null else unit * q end,
      'recent_avg', rec_avg, 'recent_n', coalesce(rec_n, 0), 'active', coalesce(s.active, false)));
  end loop;
  for pl in select p.key, p.name_en, p.price, p.items from public.pr_plans p where p.active and p.deleted_at is null order by p.sort, p.created_at loop
    worth := 0; allp := true;
    for i in select * from jsonb_array_elements(pl.items) loop
      if i ->> 'svc' = 'funding_listing' then continue; end if;
      if jsonb_typeof(i -> 'qty') is distinct from 'number' then allp := false; continue; end if;
      select x.price into pu from public.pr_services x where x.key = i ->> 'svc';
      if coalesce(pu, 0) > 0 then worth := worth + pu * (i ->> 'qty')::int; else allp := false; end if;
    end loop;
    ratio := case when worth > 0 then round(pl.price / worth, 4) end;
    plans_j := plans_j || jsonb_build_array(jsonb_build_object('key', pl.key, 'name', pl.name_en, 'price', pl.price, 'worth', worth, 'ratio', ratio, 'all_priced', allp));
    if ratio is not null then ref_all := greatest(coalesce(ref_all, 0), ratio); if allp then ref := greatest(coalesce(ref, 0), ratio); end if; end if;
  end loop;
  basis := case when ref is not null then 'plans with every item priced' when ref_all is not null then 'all active plans' else 'no plan to compare (list price used)' end;
  ref := least(coalesce(ref, ref_all, 1), 1);
  if list_total + flat_total > 0 then
    step := case when list_total * ref + flat_total < 20000 then 50 else 100 end;
    sug := round((list_total * ref + flat_total) / step) * step;
    low := round(sug * (100 - fp) / 100 / step) * step;
    high := greatest(round((list_total + flat_total) / step) * step, sug);
    bk := coalesce(cfg -> 'bulk', '[]'::jsonb);
    for b in select * from jsonb_array_elements(bk) loop
      mon := mon || jsonb_build_array(jsonb_build_object('months', (b ->> 'months')::int, 'percent', (b ->> 'percent')::int, 'total', round(sug * (b ->> 'months')::int * (100 - (b ->> 'percent')::int) / 100.0)));
    end loop;
  end if;
  return jsonb_build_object('as_of', now(), 'lines', lines, 'list_total', list_total, 'flat_total', flat_total, 'missing', missing, 'ref_ratio', ref, 'ref_basis', basis, 'plans', plans_j,
    'floor_pct', fp, 'suggest', sug, 'low', low, 'high', high, 'months', mon, 'bulk', coalesce(cfg -> 'bulk', '[]'::jsonb), 'valid_days', coalesce(nullif(cfg ->> 'valid_days', '')::int, 7));
end $$;

revoke all on function public._custom_cfg(), public._custom_items(jsonb), public._custom_summary(jsonb, boolean), public._custom_estimate(jsonb, jsonb) from public, anon, authenticated;

-- 3) customer functions
create or replace function public.custom_request(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); today date := (now() at time zone 'Asia/Dhaka')::date; its jsonb; brief jsonb; nt text; rno text; rid uuid; se text; sb text;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('custreq', 5, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if coalesce((public._sub_cfg() ->> 'enabled')::boolean, false) is not true or coalesce((public._custom_cfg() ->> 'enabled')::boolean, false) is not true then raise exception 'PR: custom_off'; end if;
  perform pg_advisory_xact_lock(hashtext('pruser:' || uid::text));
  update public.pr_custom_plans set status = 'expired', updated_at = now() where user_id = uid and status = 'quoted' and valid_until < today and deleted_at is null;
  if exists (select 1 from public.pr_custom_plans where user_id = uid and status in ('requested', 'quoted') and deleted_at is null) then raise exception 'PR: request_open'; end if;
  if exists (select 1 from public.pr_subscriptions s where s.user_id = uid and s.plan_key = 'custom' and s.deleted_at is null and s.status in ('pending', 'active', 'paused')) then raise exception 'PR: sub_exists'; end if;
  its := public._custom_items(p -> 'items');
  brief := public._sub_brief(p -> 'brief', false);
  nt := public._txt(p ->> 'note', 1200);
  rno := 'CP-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_custom_seq')::text, 4, '0');
  insert into public.pr_custom_plans (req_no, user_id, user_email, items, brief, note) values (rno, uid, lower(auth.jwt() ->> 'email'), its, brief, nt) returning id into rid;
  se := public._custom_summary(its, false); sb := public._custom_summary(its, true);
  perform public._notify(null, true, 'pr_order', 'New custom plan request: ' || rno, 'নতুন কাস্টম প্ল্যানের অনুরোধ: ' || rno, se || ' · ' || (brief ->> 'brand'), sb || ' · ' || (brief ->> 'brand'), '/admin/#/pr/subs', jsonb_build_object('custom', rid));
  perform public._notify(uid, false, 'sub_notice', 'Your custom plan request was received', 'আপনার কাস্টম প্ল্যানের অনুরোধ পেয়েছি', rno || ' · ' || se, rno || ' · ' || sb, '/pr#subs', jsonb_build_object('custom', rid));
  return jsonb_build_object('id', rid, 'req_no', rno);
end $$;

create or replace function public.custom_my() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('custmy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'req_no', c.req_no, 'status', case when c.status = 'quoted' and c.valid_until < today then 'expired' else c.status end,
      'monthly_price', c.monthly_price, 'bulk', c.bulk, 'quote_note', c.quote_note, 'valid_until', c.valid_until, 'created_at', c.created_at, 'note', c.note, 'brief', c.brief,
      'items', (select coalesce(jsonb_agg(jsonb_build_object('svc', i ->> 'svc', 'qty', (i ->> 'qty')::int, 'name_bn', s.name_bn, 'name_en', s.name_en, 'icon', s.icon) order by t.ord), '[]'::jsonb)
                  from jsonb_array_elements(c.items) with ordinality t(i, ord) left join public.pr_services s on s.key = i ->> 'svc')) order by c.created_at desc), '[]'::jsonb) into r
    from (select * from public.pr_custom_plans x where x.user_id = auth.uid() and x.deleted_at is null and x.status in ('requested', 'quoted', 'declined', 'expired') order by x.created_at desc limit 5) c;
  return r;
end $$;

create or replace function public.custom_cancel(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.pr_custom_plans;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('custcancel', 20, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into c from public.pr_custom_plans where id = p_id and deleted_at is null for update;
  if c.id is null or c.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if c.status not in ('requested', 'quoted') then raise exception 'This request can no longer be cancelled here — please contact VOSB'; end if;
  update public.pr_custom_plans set status = 'cancelled', updated_at = now() where id = c.id;
  return jsonb_build_object('id', c.id);
end $$;

-- price preview (months + coupon) for an accepted-to-be quote
create or replace function public.sub_custom_quote(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.pr_custom_plans; pl public.pr_plans; cc text := upper(btrim(coalesce(p ->> 'code', ''))); ck jsonb; m int := 1; base numeric; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subquote', 60, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
  if (p ->> 'months') is not null then m := case when (p ->> 'months') ~ '^[0-9]{1,2}$' then (p ->> 'months')::int else 0 end; end if;
  select * into c from public.pr_custom_plans where id = case when (p ->> 'req') ~ '^[0-9a-f-]{36}$' then (p ->> 'req')::uuid end and user_id = uid and deleted_at is null;
  if c.id is null or c.status <> 'quoted' or c.monthly_price is null then raise exception 'PR: quote_missing'; end if;
  if c.valid_until < today then raise exception 'PR: quote_expired'; end if;
  pl.price := c.monthly_price; pl.bulk := c.bulk; pl.period_days := 30;
  base := public._sub_months_price(pl, m);
  ck := public._coupon_check(uid, cc, 'sub:custom', base);
  return jsonb_build_object('months', m, 'list', c.monthly_price * m, 'base', base, 'discount', (ck ->> 'discount')::numeric, 'amount', greatest(base - (ck ->> 'discount')::numeric, 0), 'coupon', ck ->> 'coupon', 'coupon_error', ck ->> 'error');
end $$;

-- accept the quote: creates the subscription (plan "custom"), the first period (1 / 3 / 6 / 12 months ...) and, when payment details come with it, the payment to verify
create or replace function public.sub_custom_subscribe(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c public.pr_custom_plans; pl public.pr_plans; sid uuid; pid uuid; sno text; amt numeric; base numeric; disc numeric := 0; m int := 1; dy int; its jsonb; ck jsonb; cc text := upper(btrim(coalesce(p ->> 'coupon', '')));
  pe boolean := (public._txt(p ->> 'trx', 40) is not null); today date := (now() at time zone 'Asia/Dhaka')::date; brand text;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subnew', 6, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if coalesce((public._sub_cfg() ->> 'enabled')::boolean, false) is not true then raise exception 'PR: subs_off'; end if;
  if (p ->> 'months') is not null then m := case when (p ->> 'months') ~ '^[0-9]{1,2}$' then (p ->> 'months')::int else 0 end; end if;
  perform pg_advisory_xact_lock(hashtext('pruser:' || uid::text));
  select * into c from public.pr_custom_plans where id = case when (p ->> 'req') ~ '^[0-9a-f-]{36}$' then (p ->> 'req')::uuid end and user_id = uid and deleted_at is null for update;
  if c.id is null or c.status <> 'quoted' or c.monthly_price is null then raise exception 'PR: quote_missing'; end if;
  if c.valid_until < today then raise exception 'PR: quote_expired'; end if;
  if exists (select 1 from public.pr_subscriptions s where s.user_id = uid and s.plan_key = 'custom' and s.deleted_at is null and s.status in ('pending', 'active', 'paused')) then raise exception 'PR: sub_exists'; end if;
  pl.price := c.monthly_price; pl.bulk := c.bulk; pl.period_days := 30;
  base := public._sub_months_price(pl, m); amt := base; dy := 30 * m; its := public._sub_items_mul(c.items, m); brand := c.brief ->> 'brand';
  if cc <> '' then
    if length(cc) > 30 then raise exception 'PR: coupon_invalid'; end if;
    perform pg_advisory_xact_lock(hashtext('prcoupon:' || cc));
    ck := public._coupon_check(uid, cc, 'sub:custom', base);
    if ck ->> 'error' is not null then raise exception 'PR: %', ck ->> 'error'; end if;
    disc := (ck ->> 'discount')::numeric; amt := greatest(base - disc, 0);
  end if;
  if amt > 0 and not pe then raise exception 'PR: pay_required'; end if;
  sno := 'SUB-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_sub_seq')::text, 4, '0');
  insert into public.pr_subscriptions (sub_no, user_id, user_email, plan_id, plan_key, plan_name_bn, plan_name_en, price, items, perks, status, brief)
  values (sno, uid, lower(auth.jwt() ->> 'email'), null, 'custom', 'কাস্টম প্ল্যান', 'Custom plan', c.monthly_price, c.items, '[]'::jsonb, case when amt = 0 then 'active' else 'pending' end, c.brief) returning id into sid;
  insert into public.pr_sub_periods (sub_id, cycle, days, months, price, list_price, items, perks, start_day, end_day, pay_status, paid_at, verified_by, coupon_code, discount, base_price)
  values (sid, 1, dy, m, amt, c.monthly_price * m, its, '[]'::jsonb, case when amt = 0 then today end, case when amt = 0 then today + dy - 1 end, case when amt = 0 then 'verified' else 'none' end,
          case when amt = 0 then now() end, case when amt = 0 then (case when cc <> '' then 'coupon' else 'free' end) end, nullif(cc, ''), disc, case when cc <> '' then base end) returning id into pid;
  if amt > 0 then perform public._sub_apply_payment(pid, coalesce(p ->> 'method', ''), p ->> 'sender', p ->> 'trx'); end if;
  update public.pr_custom_plans set status = 'accepted', months = m, sub_id = sid, updated_at = now() where id = c.id;
  perform public._notify(null, true, 'pr_order', 'New subscription: ' || sno, 'নতুন সাবস্ক্রিপশন: ' || sno, 'Custom plan' || case when m > 1 then ' · ' || m || ' months' else '' end || ' · ৳' || amt::text || case when cc <> '' then ' · coupon ' || cc else '' end || ' · ' || brand,
    'কাস্টম প্ল্যান' || case when m > 1 then ' · ' || m || ' মাস' else '' end || ' · ৳' || amt::text || case when cc <> '' then ' · কুপন ' || cc else '' end || ' · ' || brand, '/admin/#/subs', jsonb_build_object('sub', sid));
  if amt = 0 then
    perform public._notify(uid, false, 'sub_notice', 'Your subscription is active', 'আপনার সাবস্ক্রিপশন চালু হয়েছে', 'Custom plan · ' || sno || ' · until ' || to_char(today + dy - 1, 'DD Mon YYYY'), 'কাস্টম প্ল্যান · ' || sno || ' · ' || to_char(today + dy - 1, 'DD Mon YYYY') || ' পর্যন্ত', '/pr#subs', jsonb_build_object('sub', sid));
  end if;
  return jsonb_build_object('sub_id', sid, 'sub_no', sno, 'period_id', pid, 'amount', amt, 'discount', disc, 'months', m, 'pay_status', (select pay_status from public.pr_sub_periods where id = pid));
end $$;

-- 4) owner-only functions
create or replace function public.admin_custom_estimate(p_id uuid, p_rates jsonb default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.pr_custom_plans;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into c from public.pr_custom_plans where id = p_id;
  if c.id is null then raise exception 'Not found'; end if;
  return public._custom_estimate(c.items, p_rates);
end $$;

create or replace function public.admin_custom_quote(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.pr_custom_plans; cfg jsonb := public._custom_cfg(); price numeric; bk jsonb; dys int; vu date; nt text; est jsonb; today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into c from public.pr_custom_plans where id = p_id and deleted_at is null for update;
  if c.id is null then raise exception 'Not found'; end if;
  if c.status not in ('requested', 'quoted', 'expired') then raise exception 'PR: quote_state'; end if;
  if (p ->> 'price') !~ '^[0-9]{1,8}$' or (p ->> 'price')::numeric < 1 then raise exception 'PR: price_invalid'; end if;
  price := (p ->> 'price')::numeric;
  bk := public._sub_bulk_norm(case when jsonb_typeof(p -> 'bulk') = 'array' then p -> 'bulk' else coalesce(cfg -> 'bulk', '[]'::jsonb) end);
  dys := case when (p ->> 'days') ~ '^[0-9]{1,2}$' and (p ->> 'days')::int between 1 and 60 then (p ->> 'days')::int else coalesce(nullif(cfg ->> 'valid_days', '')::int, 7) end;
  vu := today + dys; nt := public._txt(p ->> 'note', 600);
  est := public._custom_estimate(c.items, null);
  update public.pr_custom_plans set status = 'quoted', monthly_price = price, bulk = bk, quote_note = nt, valid_until = vu, quoted_at = now(), est_suggest = nullif(est ->> 'suggest', '')::numeric, updated_at = now() where id = c.id;
  perform public._notify(c.user_id, false, 'sub_notice', 'Your custom plan price is ready', 'আপনার কাস্টম প্ল্যানের দাম প্রস্তুত', c.req_no || ' · ৳' || to_char(price, 'FM9,999,999') || ' a month · valid until ' || to_char(vu, 'DD Mon YYYY'),
    c.req_no || ' · প্রতি মাসে ৳' || to_char(price, 'FM9,999,999') || ' · ' || to_char(vu, 'DD Mon YYYY') || ' পর্যন্ত বৈধ', '/pr#subs', jsonb_build_object('custom', c.id));
  return jsonb_build_object('id', c.id, 'valid_until', vu);
end $$;

create or replace function public.admin_custom_decline(p_id uuid, p_note text default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.pr_custom_plans; nt text := public._txt(p_note, 600);
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into c from public.pr_custom_plans where id = p_id and deleted_at is null for update;
  if c.id is null then raise exception 'Not found'; end if;
  if c.status not in ('requested', 'quoted', 'expired') then raise exception 'PR: quote_state'; end if;
  update public.pr_custom_plans set status = 'declined', quote_note = nt, updated_at = now() where id = c.id;
  perform public._notify(c.user_id, false, 'sub_notice', 'Your custom plan request needs a change', 'আপনার কাস্টম প্ল্যানের অনুরোধে পরিবর্তন দরকার', c.req_no || coalesce(' · ' || nt, ''), c.req_no || coalesce(' · ' || nt, ''), '/pr#subs', jsonb_build_object('custom', c.id));
  return jsonb_build_object('id', c.id);
end $$;

create or replace function public.admin_custom_set(p_id uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.pr_custom_plans;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into c from public.pr_custom_plans where id = p_id for update;
  if c.id is null then raise exception 'Not found'; end if;
  if p ? 'note' then update public.pr_custom_plans set admin_note = public._txt(p ->> 'note', 400), updated_at = now() where id = c.id; end if;
  if p ? 'deleted' then
    if (p ->> 'deleted')::boolean and c.status in ('requested', 'quoted') then update public.pr_custom_plans set status = 'cancelled', updated_at = now() where id = c.id; end if;
    update public.pr_custom_plans set deleted_at = case when (p ->> 'deleted')::boolean then now() end, updated_at = now() where id = c.id;
  end if;
  return jsonb_build_object('id', c.id);
end $$;

revoke all on function public.custom_request(jsonb), public.custom_my(), public.custom_cancel(uuid), public.sub_custom_quote(jsonb), public.sub_custom_subscribe(jsonb),
  public.admin_custom_estimate(uuid, jsonb), public.admin_custom_quote(uuid, jsonb), public.admin_custom_decline(uuid, text), public.admin_custom_set(uuid, jsonb) from public, anon;
grant execute on function public.custom_request(jsonb), public.custom_my(), public.custom_cancel(uuid), public.sub_custom_quote(jsonb), public.sub_custom_subscribe(jsonb),
  public.admin_custom_estimate(uuid, jsonb), public.admin_custom_quote(uuid, jsonb), public.admin_custom_decline(uuid, text), public.admin_custom_set(uuid, jsonb) to authenticated;

-- 5) warm e-mail / bell texts for the three new situations (English mail, Bangla for the site and bell)
create or replace function public._mail_custom_status(p_title text, p_body_en text, p_body_bn text, p_nm text, p_nb text)
returns table (se text, sb text, be text, bb text) language plpgsql immutable set search_path = public as $$
declare t text := btrim(coalesce(p_title, '')); bo text := btrim(coalesce(p_body_en, '')); bn text := btrim(coalesce(nullif(btrim(coalesce(p_body_bn, '')), ''), p_body_en, ''));
  ne text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there'); nb text := coalesce(nullif(btrim(coalesce(p_nb, '')), ''), 'বন্ধু');
  cno text := substring(t || ' ' || bo from '(CP-[0-9]+-[0-9]+)'); dt text := substring(bo from '([0-9]{1,2} [A-Za-z]{3} [0-9]{4})');
  gr_e text := 'Hello ' || ne || E',\n\n'; gr_b text := 'প্রিয় ' || nb || E',\n\n'; sg_e text := E'\n\nWarm regards,\nVoice of Startup Bangladesh team'; sg_b text := E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম';
  help_e text := 'If you need anything, our team is just a message away in the help chat.'; help_b text := 'কিছু লাগলে হেল্প চ্যাটে আমরা আছি।'; reason text; reason_b text;
begin
  if lower(t) = 'your custom plan request was received' then
    se := 'We received your custom plan request' || coalesce(' · ' || cno, ''); sb := 'আপনার কাস্টম প্ল্যানের অনুরোধ পেয়েছি' || coalesce(' · ' || cno, '');
    be := gr_e || E'Thank you for building a plan with Voice of Startup Bangladesh — we have received your request' || coalesce(' (' || cno || ')', '') || E'.'
       || case when bo <> '' then E'\n\nWhat you chose:\n' || bo else '' end
       || E'\n\nOur team will look at your selection and send you a monthly price made for it. There is nothing to pay now. We will e-mail you as soon as the price is ready, and you can also see it at any time in My subscription. ' || help_e || sg_e;
    bb := gr_b || E'আমাদের সঙ্গে নিজের প্ল্যান সাজানোর জন্য ধন্যবাদ — আপনার অনুরোধ' || coalesce(' (' || cno || ')', '') || E' আমরা পেয়েছি।'
       || case when bn <> '' then E'\n\nআপনি যা বেছেছেন:\n' || bn else '' end
       || E'\n\nআমাদের টিম আপনার বাছাই দেখে আপনার জন্য মাসিক একটি দাম জানাবে। এখন কিছু দিতে হবে না। দাম প্রস্তুত হলেই ই-মেইলে জানাব, আর ‘আমার সাবস্ক্রিপশন’-এও যেকোনো সময় দেখতে পারবেন। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) = 'your custom plan price is ready' then
    se := 'Your custom plan price is ready' || coalesce(' · ' || cno, ''); sb := 'আপনার কাস্টম প্ল্যানের দাম প্রস্তুত' || coalesce(' · ' || cno, '');
    be := gr_e || E'Thank you for your patience — the price for your custom plan is ready.'
       || case when bo <> '' then E'\n\nYour quote:\n' || bo else '' end
       || E'\n\nOpen My subscription to see everything in your plan, choose how many months you would like to pay for, and confirm with your payment whenever you are ready.' || coalesce(' We are keeping this price for you until ' || dt || '.', '')
       || E'\n\nIf you would like to change anything, just message us in the help chat and we will gladly adjust it with you.' || sg_e;
    bb := gr_b || E'অপেক্ষা করার জন্য ধন্যবাদ — আপনার কাস্টম প্ল্যানের দাম প্রস্তুত।'
       || case when bn <> '' then E'\n\nআপনার কোটেশন:\n' || bn else '' end
       || E'\n\n‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যানের সবকিছু দেখুন, কত মাসের জন্য পেমেন্ট করবেন বেছে নিন এবং প্রস্তুত হলে পেমেন্ট নিশ্চিত করুন।' || coalesce(' এই দাম আমরা ' || dt || ' পর্যন্ত আপনার জন্য রাখছি।', '')
       || E'\n\nকিছু বদলাতে চাইলে হেল্প চ্যাটে লিখুন — আমরা আপনার সঙ্গে মিলিয়ে ঠিক করে দেব।' || sg_b;
    return next; return;
  elsif lower(t) = 'your custom plan request needs a change' then
    reason := nullif(btrim(regexp_replace(bo, '^CP-[0-9]+-[0-9]+\s*·?\s*', '')), ''); reason_b := nullif(btrim(regexp_replace(bn, '^CP-[0-9]+-[0-9]+\s*·?\s*', '')), '');
    se := 'About your custom plan request' || coalesce(' · ' || cno, ''); sb := 'আপনার কাস্টম প্ল্যানের অনুরোধ প্রসঙ্গে' || coalesce(' · ' || cno, '');
    be := gr_e || E'Thank you for telling us what you need. We were not able to prepare a price for exactly this selection' || coalesce(' (' || cno || ')', '') || E' this time.'
       || case when reason is not null then E'\n\nNote from our team:\n' || reason else '' end
       || E'\n\nYou are very welcome to send a new request with a different selection, or write to us in the help chat — we will be happy to find a plan that works well for you.' || sg_e;
    bb := gr_b || E'আপনার প্রয়োজনের কথা জানানোর জন্য ধন্যবাদ। এবার এই বাছাইয়ের জন্য আমরা দাম জানাতে পারছি না' || coalesce(' (' || cno || ')', '') || E'।'
       || case when reason_b is not null then E'\n\nআমাদের টিমের নোট:\n' || reason_b else '' end
       || E'\n\nআপনি অন্য বাছাই দিয়ে নতুন অনুরোধ পাঠাতে পারেন, অথবা হেল্প চ্যাটে লিখুন — আপনার জন্য মানানসই প্ল্যান খুঁজে দিতে পেরে আমরা খুশি হব।' || sg_b;
    return next; return;
  end if;
  return;
end $$;
revoke all on function public._mail_custom_status(text, text, text, text, text) from public, anon, authenticated;

-- 6) patches of existing functions (text replacement inside the live definitions; each one stops with an error when its marker is missing)
do $upd$
declare d text;
begin
  -- the public plans call tells the page whether the Custom plan card is on and which services are left out
  d := pg_get_functiondef('public.get_pr_plans()'::regprocedure);
  if position('''custom'', jsonb_build_object' in d) = 0 then
    if position('''plans'', r);' in d) = 0 then raise exception 'marker missing: get_pr_plans'; end if;
    d := replace(d, '''plans'', r);', '''plans'', r, ''custom'', jsonb_build_object(''enabled'', coalesce((public._custom_cfg() ->> ''enabled'')::boolean, false), ''exclude'', coalesce(public._custom_cfg() -> ''exclude'', ''["combo"]''::jsonb)));');
    execute d;
  end if;

  -- My subscription gets the multi-month discount table of a custom subscription (renew for 1 / 3 / 6 / 12 months)
  d := pg_get_functiondef('public.sub_my()'::regprocedure);
  if position('pr_custom_plans' in d) = 0 then
    if position('''price'', s.price, ''created_at'', s.created_at,' in d) = 0 then raise exception 'marker missing: sub_my'; end if;
    d := replace(d, '''price'', s.price, ''created_at'', s.created_at,', '''price'', s.price, ''bulk'', (select c.bulk from public.pr_custom_plans c where c.sub_id = s.id and c.deleted_at is null limit 1), ''created_at'', s.created_at,');
    execute d;
  end if;

  -- renewing a custom subscription: same monthly price, with the multi-month discounts that were in its quote
  d := pg_get_functiondef('public.sub_renew(uuid,integer)'::regprocedure);
  if position('pr_custom_plans' in d) = 0 then
    if position('pl public.pr_plans; q public.pr_sub_periods;' in d) = 0 or position('if m <> 1 then raise exception ''PR: months_invalid''; end if;' in d) = 0
       or position('pr := s.price; lp := s.price; v_items := s.items; v_perks := s.perks; dy := 30;' in d) = 0 then raise exception 'marker missing: sub_renew'; end if;
    d := replace(d, 'pl public.pr_plans; q public.pr_sub_periods;', 'pl public.pr_plans; cq public.pr_custom_plans; cpl public.pr_plans; q public.pr_sub_periods;');
    d := replace(d, 'if m <> 1 then raise exception ''PR: months_invalid''; end if;', 'select * into cq from public.pr_custom_plans where sub_id = s.id and deleted_at is null limit 1; if cq.id is not null then cpl.price := cq.monthly_price; cpl.bulk := cq.bulk; cpl.period_days := 30; pr := public._sub_months_price(cpl, m); lp := cq.monthly_price * m; v_items := public._sub_items_mul(s.items, m); v_perks := s.perks; dy := 30 * m; else if m <> 1 then raise exception ''PR: months_invalid''; end if;');
    d := replace(d, 'pr := s.price; lp := s.price; v_items := s.items; v_perks := s.perks; dy := 30;', 'pr := s.price; lp := s.price; v_items := s.items; v_perks := s.perks; dy := 30; end if;');
    execute d;
  end if;

  -- the mail text builder hands the three custom-plan titles to the new function
  d := pg_get_functiondef('public._mail_sub_status(text,text,text,text,text)'::regprocedure);
  if position('_mail_custom_status' in d) = 0 then
    if position('  gr_e := ''Hello '' || ne' in d) = 0 then raise exception 'marker missing: _mail_sub_status'; end if;
    d := replace(d, '  gr_e := ''Hello '' || ne', '  if lower(t) like ''your custom plan%'' then return query select * from public._mail_custom_status(p_title, p_body_en, p_body_bn, p_nm, p_nb); return; end if;' || E'\n' || '  gr_e := ''Hello '' || ne');
    execute d;
  end if;
end $upd$;

-- 7) the request number is shown once in the mail (subject + first sentence), not again in front of the item list
do $upd$
declare d text;
begin
  d := pg_get_functiondef('public._mail_custom_status(text,text,text,text,text)'::regprocedure);
  if position('regexp_replace(coalesce(p_body_en' in d) = 0 then
    if position('bo text := btrim(coalesce(p_body_en, ''''))' in d) = 0 or position('cno text := substring(t || '' '' || bo from' in d) = 0 or position('the price for your custom plan is ready.' in d) = 0 then raise exception 'marker missing: _mail_custom_status'; end if;
    d := replace(d, 'bo text := btrim(coalesce(p_body_en, ''''))', 'bo text := btrim(regexp_replace(coalesce(p_body_en, ''''), ''^\s*CP-[0-9]+-[0-9]+\s*·?\s*'', ''''))');
    d := replace(d, 'bn text := btrim(coalesce(nullif(btrim(coalesce(p_body_bn, '''')), ''''), p_body_en, ''''))', 'bn text := btrim(regexp_replace(coalesce(nullif(btrim(coalesce(p_body_bn, '''')), ''''), p_body_en, ''''), ''^\s*CP-[0-9]+-[0-9]+\s*·?\s*'', ''''))');
    d := replace(d, 'cno text := substring(t || '' '' || bo from', 'cno text := substring(t || '' '' || coalesce(p_body_en, '''') from');
    d := replace(d, 'the price for your custom plan is ready.''', 'the price for your custom plan'' || coalesce('' ('' || cno || '')'', '''') || E'' is ready.''');
    execute d;
  end if;
end $upd$;
