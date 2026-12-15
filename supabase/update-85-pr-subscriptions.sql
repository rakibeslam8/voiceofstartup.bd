-- update-85: PR monthly subscriptions (plans, subscribers, monthly periods, item booking on the REAL calendar).
-- Nothing existing is changed in behaviour: PR services, prices, coupons, free campaigns, the always-booked "hold" window and normal orders stay exactly as they are.
-- A subscriber books each included item through sub_book_item(): it creates a normal pr_orders row (kind 'subscription', amount 0) so the PR orders list, schedule and My orders work as before.
-- Security: every table has RLS; browsers read subscriptions only through sub_my(); every function is security definer with a fixed search_path; anon can only call get_pr_plans (rate limited).

-- 1) orders may now be of kind 'subscription', and remember which subscription period paid for them
alter table public.pr_orders drop constraint if exists pr_orders_kind_check;
alter table public.pr_orders add constraint pr_orders_kind_check check (kind = any (array['paid'::text, 'quote'::text, 'free'::text, 'subscription'::text]));

-- 2) tables
create sequence if not exists public.pr_sub_seq;

create table if not exists public.pr_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_-]{2,30}$'),
  name_bn text not null check (char_length(name_bn) between 1 and 80),
  name_en text not null check (char_length(name_en) between 1 and 80),
  tag_bn text check (tag_bn is null or char_length(tag_bn) <= 160),
  tag_en text check (tag_en is null or char_length(tag_en) <= 160),
  price numeric not null default 0 check (price >= 0 and price <= 10000000),
  period_days int not null default 30 check (period_days between 1 and 400),
  items jsonb not null default '[]'::jsonb,
  perks jsonb not null default '[]'::jsonb,
  seats int check (seats is null or seats >= 0),
  badge_bn text check (badge_bn is null or char_length(badge_bn) <= 40),
  badge_en text check (badge_en is null or char_length(badge_en) <= 40),
  popular boolean not null default false,
  active boolean not null default false,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table if not exists public.pr_subscriptions (
  id uuid primary key default gen_random_uuid(),
  sub_no text not null unique,
  user_id uuid not null,
  user_email text,
  plan_id uuid references public.pr_plans (id),
  plan_key text not null,
  plan_name_bn text,
  plan_name_en text,
  price numeric not null default 0,
  items jsonb not null default '[]'::jsonb,
  perks jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'active', 'paused', 'cancelled')),
  brief jsonb not null default '{}'::jsonb,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists pr_subscriptions_user_idx on public.pr_subscriptions (user_id);
create index if not exists pr_subscriptions_plan_idx on public.pr_subscriptions (plan_id);

create table if not exists public.pr_sub_periods (
  id uuid primary key default gen_random_uuid(),
  sub_id uuid not null references public.pr_subscriptions (id),
  cycle int not null default 1,
  days int not null default 30 check (days between 1 and 400),
  price numeric not null default 0 check (price >= 0),
  items jsonb not null default '[]'::jsonb,
  perks jsonb not null default '[]'::jsonb,
  start_day date,
  end_day date,
  pay_method text,
  sender_msisdn text,
  trx_id text,
  pay_status text not null default 'none' check (pay_status in ('none', 'pending', 'verified', 'rejected')),
  paid_at timestamptz,
  verified_by text,
  status text not null default 'open' check (status in ('open', 'cancelled')),
  admin_note text,
  remind_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pr_sub_periods_sub_idx on public.pr_sub_periods (sub_id);
create unique index if not exists pr_sub_periods_trx_uq on public.pr_sub_periods (trx_id) where trx_id is not null;

alter table public.pr_orders add column if not exists sub_id uuid references public.pr_subscriptions (id);
alter table public.pr_orders add column if not exists sub_period_id uuid references public.pr_sub_periods (id);
create index if not exists pr_orders_sub_period_idx on public.pr_orders (sub_period_id) where sub_period_id is not null;

-- 3) RLS: only the owner account reads/writes plans directly; subscribers use the functions below
alter table public.pr_plans enable row level security;
alter table public.pr_subscriptions enable row level security;
alter table public.pr_sub_periods enable row level security;
drop policy if exists "Admin manages plans" on public.pr_plans;
create policy "Admin manages plans" on public.pr_plans for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "Admin reads subscriptions" on public.pr_subscriptions;
create policy "Admin reads subscriptions" on public.pr_subscriptions for select to authenticated using (public.is_admin());
drop policy if exists "Admin reads sub periods" on public.pr_sub_periods;
create policy "Admin reads sub periods" on public.pr_sub_periods for select to authenticated using (public.is_admin());
revoke all on public.pr_plans, public.pr_subscriptions, public.pr_sub_periods from anon, authenticated;
grant select, insert, update on public.pr_plans to authenticated;
grant select on public.pr_subscriptions, public.pr_sub_periods to authenticated;

drop trigger if exists audit_pr_plans on public.pr_plans;
create trigger audit_pr_plans after insert or update or delete on public.pr_plans for each row execute function public._audit();
drop trigger if exists audit_pr_subscriptions on public.pr_subscriptions;
create trigger audit_pr_subscriptions after insert or update or delete on public.pr_subscriptions for each row execute function public._audit();
drop trigger if exists audit_pr_sub_periods on public.pr_sub_periods;
create trigger audit_pr_sub_periods after insert or update or delete on public.pr_sub_periods for each row execute function public._audit();

-- 4) helpers (closed to browsers)
create or replace function public._sub_cfg() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.site_settings where key = 'pr_subs'), '{}'::jsonb)
$$;

create or replace function public._sub_items_norm(a jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i jsonb; o jsonb := '[]'::jsonb; k text; q int;
begin
  if jsonb_typeof(a) is distinct from 'array' or jsonb_array_length(a) > 12 then raise exception 'PR: items_invalid'; end if;
  for i in select * from jsonb_array_elements(a) loop
    k := lower(btrim(coalesce(i ->> 'svc', '')));
    q := case when (i ->> 'qty') ~ '^[0-9]{1,3}$' then (i ->> 'qty')::int end;
    if k = '' or q is null or q < 1 then raise exception 'PR: items_invalid'; end if;
    if not exists (select 1 from public.pr_services where key = k and deleted_at is null) then raise exception 'PR: items_invalid'; end if;
    if exists (select 1 from jsonb_array_elements(o) x where x ->> 'svc' = k) then raise exception 'PR: items_invalid'; end if;
    o := o || jsonb_build_array(jsonb_build_object('svc', k, 'qty', q));
  end loop;
  return o;
end $$;

create or replace function public._sub_perks_norm(a jsonb) returns jsonb language plpgsql immutable set search_path = public as $$
declare i jsonb; o jsonb := '[]'::jsonb; bn text; en text;
begin
  if jsonb_typeof(a) is distinct from 'array' or jsonb_array_length(a) > 12 then raise exception 'PR: perks_invalid'; end if;
  for i in select * from jsonb_array_elements(a) loop
    bn := public._txt(i ->> 'bn', 120); en := public._txt(i ->> 'en', 120);
    if bn is null and en is null then continue; end if;
    o := o || jsonb_build_array(jsonb_build_object('bn', coalesce(bn, en), 'en', coalesce(en, bn)));
  end loop;
  return o;
end $$;

create or replace function public.trg_pr_plans_check() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.items := public._sub_items_norm(coalesce(new.items, '[]'::jsonb));
  new.perks := public._sub_perks_norm(coalesce(new.perks, '[]'::jsonb));
  new.name_bn := btrim(new.name_bn); new.name_en := btrim(new.name_en); new.updated_at := now();
  return new;
end $$;
drop trigger if exists pr_plans_check on public.pr_plans;
create trigger pr_plans_check before insert or update on public.pr_plans for each row execute function public.trg_pr_plans_check();

-- a TrxID that is already used by a subscription payment cannot be used again on a PR order
create or replace function public.trg_pr_orders_trx_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.trx_id is not null and exists (select 1 from public.pr_sub_periods where trx_id = new.trx_id) then raise exception 'This Transaction ID has already been used'; end if;
  return new;
end $$;
drop trigger if exists pr_orders_trx_guard on public.pr_orders;
create trigger pr_orders_trx_guard before insert or update of trx_id on public.pr_orders for each row execute function public.trg_pr_orders_trx_guard();

create or replace function public._sub_seats_used(p_plan uuid) returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.pr_subscriptions s
   where s.plan_id = p_plan and s.deleted_at is null and (
     (s.status = 'pending' and (s.created_at > now() - interval '7 days' or exists (select 1 from public.pr_sub_periods q where q.sub_id = s.id and q.pay_status = 'pending')))
     or (s.status in ('active', 'paused') and (
          coalesce((select max(q.end_day) from public.pr_sub_periods q where q.sub_id = s.id and q.pay_status = 'verified'), (now() at time zone 'Asia/Dhaka')::date)
            >= (now() at time zone 'Asia/Dhaka')::date - coalesce(nullif(public._sub_cfg() ->> 'grace_days', '')::int, 7)
          or exists (select 1 from public.pr_sub_periods q where q.sub_id = s.id and q.pay_status = 'pending'))))
$$;

-- brief cleaning (same rules as normal PR orders)
create or replace function public._sub_brief(b jsonb, p_what boolean) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare brief jsonb := '{}'::jsonb; r record; v text; nm text; ph text; em text; br text; wh text;
begin
  b := case when jsonb_typeof(b) = 'object' then b else '{}'::jsonb end;
  for r in select * from (values ('name',80),('phone',20),('email',120),('brand',120),('website',200),('social_url',200),('what',1500),('goal',40),('audience',200),('lang',10),('date',10),
      ('key_points',1200),('assets',600),('content_by',20),('article_link',200),('keywords',200),('concept',1200),('footage',20),('duration',20),('location',120),('budget',60),
      ('event_date',10),('venue',160),('prize',200),('handles',200),('notes',1200)) as t(k, mx) loop
    v := public._txt(b ->> r.k, r.mx);
    if v is not null then brief := brief || jsonb_build_object(r.k, v); end if;
  end loop;
  nm := brief ->> 'name'; ph := regexp_replace(coalesce(brief ->> 'phone', ''), '[\s-]', '', 'g'); em := lower(coalesce(brief ->> 'email', '')); br := brief ->> 'brand'; wh := brief ->> 'what';
  if nm is null or char_length(nm) < 2 then raise exception 'Please enter your name'; end if;
  if ph !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number (01XXXXXXXXX)'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Enter a valid e-mail address'; end if;
  if br is null or char_length(br) < 2 then raise exception 'Please enter your brand or company name'; end if;
  if p_what and (wh is null or char_length(wh) < 20) then raise exception 'Please describe what you want to promote (at least 20 characters)'; end if;
  brief := brief || jsonb_build_object('phone', regexp_replace(ph, '^\+?88', ''), 'email', em);
  foreach v in array array['website','social_url','article_link'] loop
    if brief ->> v is not null and (brief ->> v) !~* '^https?://' then brief := brief || jsonb_build_object(v, 'https://' || (brief ->> v)); end if;
  end loop;
  foreach v in array array['date','event_date'] loop
    if brief ->> v is not null and (brief ->> v) !~ '^\d{4}-\d{2}-\d{2}$' then brief := brief - v; end if;
  end loop;
  return brief;
end $$;

-- seats really taken on a day: bookings + admin blackouts (NO always-booked "hold" window — that is only for normal buyers)
create or replace function public._pr_seats_real(p_group text, p_day date) returns bigint language sql stable security definer set search_path = public as $$
  select coalesce((select count(*) from public.pr_bookings b join public.pr_orders o on o.id = b.order_id
                    where b.slot_group = p_group and b.day = p_day and o.deleted_at is null and o.status not in ('cancelled','rejected')), 0)
       + coalesce((select sum(coalesce(x.seats, 100000)) from public.pr_blackouts x
                    where x.day = p_day and x.deleted_at is null and (x.slot_group is null or x.slot_group = p_group)), 0)
$$;

create or replace function public._sub_book(p_order uuid, p_group text, p_days date[]) returns void language plpgsql security definer set search_path = public as $$
declare g public.pr_slot_groups; today date := (now() at time zone 'Asia/Dhaka')::date; d date; r record; ma int := greatest(coalesce(nullif(public._sub_cfg() ->> 'min_days_ahead', '')::int, 1), 0);
begin
  select * into g from public.pr_slot_groups where key = p_group and active;
  if g.key is null then raise exception 'PR: service_unavailable'; end if;
  perform pg_advisory_xact_lock(hashtext('prslot:' || p_group));   -- the same lock as normal bookings, so the two can never double-book a day
  foreach d in array p_days loop
    if d < today + greatest(g.lead_days, ma) or d > today + g.horizon_days then raise exception 'PR: date_invalid'; end if;
  end loop;
  for r in select x as day, count(*) as n from unnest(p_days) x group by x loop
    if public._pr_seats_real(p_group, r.day) + r.n > g.daily_cap then raise exception 'PR: date_full %', to_char(r.day, 'YYYY-MM-DD'); end if;
  end loop;
  insert into public.pr_bookings (order_id, slot_group, day) select p_order, p_group, x from unnest(p_days) x;
end $$;

create or replace function public._sub_apply_payment(p_period uuid, p_method text, p_sender text, p_trx text) returns void language plpgsql security definer set search_path = public as $$
declare m jsonb; trx text := upper(regexp_replace(coalesce(p_trx, ''), '\s', '', 'g')); snd text := regexp_replace(coalesce(p_sender, ''), '[\s-]', '', 'g'); q public.pr_sub_periods; s public.pr_subscriptions;
begin
  select * into q from public.pr_sub_periods where id = p_period;
  select * into s from public.pr_subscriptions where id = q.sub_id;
  select value -> p_method into m from public.site_settings where key = 'payment_methods';
  if m is null or coalesce((m ->> 'enabled')::boolean, false) is not true then raise exception 'This payment method is not available yet'; end if;
  if trx !~ '^[A-Z0-9]{8,14}$' then raise exception 'Enter the Transaction ID exactly as shown in your payment SMS (letters and numbers)'; end if;
  if snd !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter the mobile number you sent money from (01XXXXXXXXX)'; end if;
  snd := regexp_replace(snd, '^\+?88', '');
  if exists (select 1 from public.listing_payments where trx_id = trx) or exists (select 1 from public.pr_orders where trx_id = trx) or exists (select 1 from public.pr_sub_periods where trx_id = trx and id <> p_period) then
    raise exception 'This Transaction ID has already been used';
  end if;
  begin
    update public.pr_sub_periods set pay_method = p_method, sender_msisdn = snd, trx_id = trx, pay_status = 'pending', updated_at = now() where id = p_period;
  exception when unique_violation then raise exception 'This Transaction ID has already been used';
  end;
  perform public._notify(null, true, 'pr_payment', 'Subscription payment to check: ' || s.sub_no, 'সাবস্ক্রিপশন পেমেন্ট যাচাই করুন: ' || s.sub_no,
    p_method || ' · TrxID ' || trx || ' · ৳' || coalesce(q.price, 0)::text, p_method || ' · TrxID ' || trx || ' · ৳' || coalesce(q.price, 0)::text, '/admin/#/subs', jsonb_build_object('sub', s.id));
end $$;

revoke all on function public._sub_cfg(), public._sub_items_norm(jsonb), public._sub_perks_norm(jsonb), public.trg_pr_plans_check(), public.trg_pr_orders_trx_guard(), public._sub_seats_used(uuid),
  public._sub_brief(jsonb, boolean), public._pr_seats_real(text, date), public._sub_book(uuid, text, date[]), public._sub_apply_payment(uuid, text, text, text) from public, anon, authenticated;

-- 5) public / member functions
create or replace function public.get_pr_plans() returns jsonb language plpgsql security definer set search_path = public as $$
declare cfg jsonb := public._sub_cfg(); on_ boolean := coalesce((public._sub_cfg() ->> 'enabled')::boolean, false); r jsonb := '[]'::jsonb;
begin
  if auth.uid() is null and not public.rl_hit('prplans', 600, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  if on_ then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'key', p.key, 'name_bn', p.name_bn, 'name_en', p.name_en, 'tag_bn', p.tag_bn, 'tag_en', p.tag_en, 'price', p.price, 'days', p.period_days,
        'perks', p.perks, 'badge_bn', p.badge_bn, 'badge_en', p.badge_en, 'popular', p.popular, 'seats', p.seats,
        'seats_left', case when p.seats is null then null else greatest(p.seats - public._sub_seats_used(p.id), 0) end,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('svc', i ->> 'svc', 'qty', (i ->> 'qty')::int, 'name_bn', s.name_bn, 'name_en', s.name_en, 'icon', s.icon, 'price', s.price, 'unit_bn', s.unit_bn, 'unit_en', s.unit_en) order by t.ord), '[]'::jsonb)
                    from jsonb_array_elements(p.items) with ordinality t(i, ord) left join public.pr_services s on s.key = i ->> 'svc')
      ) order by p.sort, p.created_at), '[]'::jsonb)
      into r from public.pr_plans p where p.active and p.deleted_at is null;
  end if;
  return jsonb_build_object('enabled', on_, 'settings', cfg - 'enabled', 'plans', r);
end $$;

create or replace function public.get_pr_slots_sub() returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; r jsonb; ma int := greatest(coalesce(nullif(public._sub_cfg() ->> 'min_days_ahead', '')::int, 1), 0);
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('prslotsub', 600, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  with g as (select *, greatest(lead_days, ma) as ld from public.pr_slot_groups where active),
  taken as (select b.slot_group, b.day, count(*) n from public.pr_bookings b join public.pr_orders o on o.id = b.order_id
             where b.day >= today and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1, 2),
  blk as (select g.key as slot_group, x.day, sum(coalesce(x.seats, 100000)) n from public.pr_blackouts x join g on (x.slot_group is null or x.slot_group = g.key)
           where x.deleted_at is null and x.day >= today group by 1, 2)
  select coalesce(jsonb_object_agg(g.key, jsonb_build_object('name_bn', g.name_bn, 'name_en', g.name_en, 'cap', g.daily_cap, 'lead', g.ld, 'hold', 0, 'horizon', g.horizon_days,
      'days', (select jsonb_agg(jsonb_build_object('d', to_char(today + g.ld + i, 'YYYY-MM-DD'),
                 'left', greatest(g.daily_cap - coalesce(t.n, 0) - coalesce(k.n, 0), 0)) order by i)
               from generate_series(0, g.horizon_days - g.ld) i
               left join taken t on t.slot_group = g.key and t.day = today + g.ld + i
               left join blk k on k.slot_group = g.key and k.day = today + g.ld + i))), '{}'::jsonb)
    into r from g;
  return jsonb_build_object('today', to_char(today, 'YYYY-MM-DD'), 'groups', r);
end $$;

create or replace function public.sub_subscribe(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); pl public.pr_plans; brief jsonb; sid uuid; pid uuid; sno text; amt numeric; pe boolean := (public._txt(p ->> 'trx', 40) is not null); today date := (now() at time zone 'Asia/Dhaka')::date;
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
  sno := 'SUB-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_sub_seq')::text, 4, '0');
  insert into public.pr_subscriptions (sub_no, user_id, user_email, plan_id, plan_key, plan_name_bn, plan_name_en, price, items, perks, status, brief)
  values (sno, uid, lower(auth.jwt() ->> 'email'), pl.id, pl.key, pl.name_bn, pl.name_en, pl.price, pl.items, pl.perks, case when amt = 0 then 'active' else 'pending' end, brief) returning id into sid;
  insert into public.pr_sub_periods (sub_id, cycle, days, price, items, perks, start_day, end_day, pay_status, paid_at, verified_by)
  values (sid, 1, pl.period_days, amt, pl.items, pl.perks, case when amt = 0 then today end, case when amt = 0 then today + pl.period_days - 1 end, case when amt = 0 then 'verified' else 'none' end, case when amt = 0 then now() end, case when amt = 0 then 'free' end) returning id into pid;
  if amt > 0 and pe then perform public._sub_apply_payment(pid, coalesce(p ->> 'method', ''), p ->> 'sender', p ->> 'trx'); end if;
  perform public._notify(null, true, 'pr_order', 'New subscription: ' || sno, 'নতুন সাবস্ক্রিপশন: ' || sno, pl.name_en || ' · ৳' || amt::text || ' · ' || (brief ->> 'brand'), pl.name_bn || ' · ৳' || amt::text || ' · ' || (brief ->> 'brand'), '/admin/#/subs', jsonb_build_object('sub', sid));
  return jsonb_build_object('sub_id', sid, 'sub_no', sno, 'period_id', pid, 'amount', amt, 'pay_status', (select pay_status from public.pr_sub_periods where id = pid));
end $$;

create or replace function public.sub_pay(p_period uuid, p_method text, p_sender text, p_trx text) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subpay', 10, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into q from public.pr_sub_periods where id = p_period;
  select * into s from public.pr_subscriptions where id = q.sub_id and deleted_at is null;
  if q.id is null or s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if q.status <> 'open' or s.status = 'cancelled' or coalesce(q.price, 0) <= 0 or q.pay_status not in ('none', 'rejected') then raise exception 'Payment is not needed for this order'; end if;
  perform public._sub_apply_payment(p_period, p_method, p_sender, p_trx);
  return jsonb_build_object('id', p_period, 'pay_status', 'pending');
end $$;

create or replace function public.sub_renew(p_sub uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.pr_subscriptions; pl public.pr_plans; q public.pr_sub_periods; n int; pid uuid; v_items jsonb; v_perks jsonb; pr numeric; dy int;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('subrenew', 10, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into s from public.pr_subscriptions where id = p_sub and deleted_at is null;
  if s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if s.status not in ('active', 'paused') then raise exception 'PR: sub_not_active'; end if;
  perform pg_advisory_xact_lock(hashtext('subrenew:' || s.id::text));
  select * into q from public.pr_sub_periods where sub_id = s.id and status = 'open' and pay_status in ('none', 'pending', 'rejected') order by cycle desc limit 1;
  if q.id is not null then return jsonb_build_object('period_id', q.id, 'amount', q.price, 'pay_status', q.pay_status, 'existing', true); end if;
  select * into pl from public.pr_plans where id = s.plan_id and active and deleted_at is null;
  select coalesce(max(cycle), 0) + 1 into n from public.pr_sub_periods where sub_id = s.id;
  if pl.id is not null then pr := pl.price; v_items := pl.items; v_perks := pl.perks; dy := pl.period_days;
  else pr := s.price; v_items := s.items; v_perks := s.perks; dy := 30; end if;
  insert into public.pr_sub_periods (sub_id, cycle, days, price, items, perks, pay_status) values (s.id, n, dy, pr, v_items, v_perks, 'none') returning id into pid;
  return jsonb_build_object('period_id', pid, 'amount', pr, 'pay_status', 'none', 'existing', false);
end $$;

create or replace function public.sub_cancel_period(p_period uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  select * into q from public.pr_sub_periods where id = p_period;
  select * into s from public.pr_subscriptions where id = q.sub_id and deleted_at is null;
  if q.id is null or s.id is null or s.user_id <> uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if q.pay_status not in ('none', 'rejected') or q.status <> 'open' then raise exception 'This can no longer be cancelled here — please contact VOSB'; end if;
  update public.pr_sub_periods set status = 'cancelled', updated_at = now() where id = q.id;
  if s.status = 'pending' and not exists (select 1 from public.pr_sub_periods where sub_id = s.id and status = 'open') then update public.pr_subscriptions set status = 'cancelled', updated_at = now() where id = s.id; end if;
  return jsonb_build_object('id', q.id);
end $$;

create or replace function public.sub_my() returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('submy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'sub_no', s.sub_no, 'status', s.status, 'plan_id', s.plan_id, 'plan_key', s.plan_key, 'plan_name_bn', s.plan_name_bn, 'plan_name_en', s.plan_name_en,
      'price', s.price, 'created_at', s.created_at, 'brief', s.brief, 'admin_note', s.admin_note,
      'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cycle', q.cycle, 'start', q.start_day, 'end', q.end_day, 'days', q.days, 'price', q.price, 'pay_status', q.pay_status, 'pay_method', q.pay_method,
                    'trx_id', q.trx_id, 'admin_note', q.admin_note, 'items', q.items, 'perks', q.perks, 'created_at', q.created_at,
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

create or replace function public.sub_book_item(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); q public.pr_sub_periods; s public.pr_subscriptions; sv public.pr_services; v_qty int; dts date[] := '{}'; used int; quota int; brief jsonb; oid uuid; ono text;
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
  select coalesce((i ->> 'qty')::int, 0) into quota from jsonb_array_elements(q.items) i where i ->> 'svc' = sv.key limit 1;
  if coalesce(quota, 0) <= 0 then raise exception 'PR: not_in_plan'; end if;
  perform pg_advisory_xact_lock(hashtext('subuse:' || q.id::text));
  v_qty := coalesce((p ->> 'qty')::int, 1);
  if v_qty < 1 or v_qty > 50 then raise exception 'PR: qty_invalid'; end if;
  select coalesce(sum(o.qty), 0)::int into used from public.pr_orders o where o.sub_period_id = q.id and o.service_key = sv.key and o.deleted_at is null and o.status not in ('cancelled', 'rejected');
  if used + v_qty > quota then raise exception 'PR: quota_left'; end if;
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
  return jsonb_build_object('id', oid, 'order_no', ono, 'dates', to_jsonb(dts), 'left', quota - used - v_qty);
end $$;

-- 6) owner-only functions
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
    perform public._notify(s.user_id, false, 'pr_order', 'Your subscription is active', 'আপনার সাবস্ক্রিপশন চালু হয়েছে', s.plan_name_en || ' · ' || s.sub_no, coalesce(s.plan_name_bn, s.plan_name_en) || ' · ' || s.sub_no, '/pr#subs', jsonb_build_object('sub', s.id));
  else
    update public.pr_sub_periods set pay_status = 'rejected', admin_note = nullif(left(coalesce(p_note, ''), 300), ''), updated_at = now() where id = q.id;
    perform public._notify(s.user_id, false, 'pr_order', 'Subscription payment not accepted', 'সাবস্ক্রিপশনের পেমেন্ট গৃহীত হয়নি', coalesce(nullif(p_note, ''), 'Please send the correct payment details again.') || ' · ' || s.sub_no, coalesce(nullif(p_note, ''), 'সঠিক তথ্য দিয়ে আবার পেমেন্ট করুন।') || ' · ' || s.sub_no, '/pr#subs', jsonb_build_object('sub', s.id));
  end if;
  return jsonb_build_object('id', q.id, 'ok', p_ok);
end $$;

create or replace function public.admin_sub_create(p jsonb) returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare pl public.pr_plans; u record; sid uuid; pid uuid; sno text; pr numeric; dy int; today date := (now() at time zone 'Asia/Dhaka')::date; v_st date; brief jsonb;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into pl from public.pr_plans where key = lower(coalesce(p ->> 'plan', '')) and deleted_at is null;
  if pl.id is null then raise exception 'PR: plan_unavailable'; end if;
  select id, email into u from auth.users where lower(email) = lower(btrim(coalesce(p ->> 'email', ''))) limit 1;
  if u.id is null then raise exception 'PR: user_not_found'; end if;
  pr := case when (p ->> 'price') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then (p ->> 'price')::numeric else pl.price end;
  dy := case when (p ->> 'days') ~ '^[0-9]{1,3}$' and (p ->> 'days')::int between 1 and 400 then (p ->> 'days')::int else pl.period_days end;
  v_st := case when (p ->> 'start') ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'start')::date else today end;
  brief := jsonb_build_object('name', coalesce(public._txt(p ->> 'name', 80), 'Subscriber'), 'brand', coalesce(public._txt(p ->> 'brand', 120), 'Subscriber'), 'email', lower(u.email));
  if public._txt(p ->> 'phone', 20) is not null then brief := brief || jsonb_build_object('phone', public._txt(p ->> 'phone', 20)); end if;
  sno := 'SUB-' || to_char(timezone('Asia/Dhaka', now()), 'YYMM') || '-' || lpad(nextval('public.pr_sub_seq')::text, 4, '0');
  insert into public.pr_subscriptions (sub_no, user_id, user_email, plan_id, plan_key, plan_name_bn, plan_name_en, price, items, perks, status, brief, admin_note)
  values (sno, u.id, lower(u.email), pl.id, pl.key, pl.name_bn, pl.name_en, pr, pl.items, pl.perks, 'active', brief, public._txt(p ->> 'note', 300)) returning id into sid;
  insert into public.pr_sub_periods (sub_id, cycle, days, price, items, perks, start_day, end_day, pay_method, pay_status, paid_at, verified_by, admin_note)
  values (sid, 1, dy, pr, pl.items, pl.perks, v_st, v_st + dy - 1, public._txt(p ->> 'method', 20), 'verified', now(), 'admin', public._txt(p ->> 'note', 300)) returning id into pid;
  perform public._notify(u.id, false, 'pr_order', 'Your subscription is active', 'আপনার সাবস্ক্রিপশন চালু হয়েছে', pl.name_en || ' · ' || sno, pl.name_bn || ' · ' || sno, '/pr#subs', jsonb_build_object('sub', sid));
  return jsonb_build_object('sub_id', sid, 'sub_no', sno, 'period_id', pid);
end $$;

create or replace function public.admin_sub_add_period(p_sub uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.pr_subscriptions; pl public.pr_plans; n int; pid uuid; pr numeric; dy int; paid boolean := coalesce((p ->> 'paid')::boolean, false); v_st date; today date := (now() at time zone 'Asia/Dhaka')::date; v_items jsonb; v_perks jsonb;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into s from public.pr_subscriptions where id = p_sub;
  if s.id is null then raise exception 'Not found'; end if;
  select * into pl from public.pr_plans where id = s.plan_id and deleted_at is null;
  if pl.id is not null then v_items := pl.items; v_perks := pl.perks; dy := pl.period_days; pr := pl.price; else v_items := s.items; v_perks := s.perks; dy := 30; pr := s.price; end if;
  pr := case when (p ->> 'price') ~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then (p ->> 'price')::numeric else pr end;
  dy := case when (p ->> 'days') ~ '^[0-9]{1,3}$' and (p ->> 'days')::int between 1 and 400 then (p ->> 'days')::int else dy end;
  select coalesce(max(cycle), 0) + 1 into n from public.pr_sub_periods where sub_id = s.id;
  v_st := greatest(today, coalesce((select max(z.end_day) + 1 from public.pr_sub_periods z where z.sub_id = s.id and z.pay_status = 'verified'), today));
  insert into public.pr_sub_periods (sub_id, cycle, days, price, items, perks, start_day, end_day, pay_method, pay_status, paid_at, verified_by, admin_note)
  values (s.id, n, dy, pr, v_items, v_perks, case when paid then v_st end, case when paid then v_st + dy - 1 end, case when paid then public._txt(p ->> 'method', 20) end, case when paid then 'verified' else 'none' end,
          case when paid then now() end, case when paid then 'admin' end, public._txt(p ->> 'note', 300)) returning id into pid;
  if paid then
    update public.pr_subscriptions set status = case when status in ('pending', 'cancelled') then 'active' else status end, updated_at = now() where id = s.id;
    perform public._notify(s.user_id, false, 'pr_order', 'Subscription renewed', 'সাবস্ক্রিপশন নবায়ন হয়েছে', s.plan_name_en || ' · ' || s.sub_no, coalesce(s.plan_name_bn, s.plan_name_en) || ' · ' || s.sub_no, '/pr#subs', jsonb_build_object('sub', s.id));
  end if;
  return jsonb_build_object('period_id', pid, 'cycle', n);
end $$;

create or replace function public.admin_sub_set(p_sub uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.pr_subscriptions; stt text;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into s from public.pr_subscriptions where id = p_sub for update;
  if s.id is null then raise exception 'Not found'; end if;
  if p ? 'status' then
    stt := p ->> 'status';
    if stt not in ('pending', 'active', 'paused', 'cancelled') then raise exception 'PR: status_invalid'; end if;
    update public.pr_subscriptions set status = stt, updated_at = now() where id = s.id;
  end if;
  if p ? 'note' then update public.pr_subscriptions set admin_note = public._txt(p ->> 'note', 400), updated_at = now() where id = s.id; end if;
  if p ? 'deleted' then update public.pr_subscriptions set deleted_at = case when (p ->> 'deleted')::boolean then now() end, updated_at = now() where id = s.id; end if;
  return jsonb_build_object('id', s.id);
end $$;

create or replace function public.admin_sub_period_edit(p_period uuid, p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare q public.pr_sub_periods; v_st date; v_en date; pr numeric;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into q from public.pr_sub_periods where id = p_period for update;
  if q.id is null then raise exception 'Not found'; end if;
  if p ? 'items' then update public.pr_sub_periods set items = public._sub_items_norm(p -> 'items'), updated_at = now() where id = q.id; end if;
  if p ? 'price' then
    if (p ->> 'price') !~ '^[0-9]{1,8}(\.[0-9]{1,2})?$' then raise exception 'PR: price_invalid'; end if;
    update public.pr_sub_periods set price = (p ->> 'price')::numeric, updated_at = now() where id = q.id;
  end if;
  if p ? 'start' or p ? 'end' then
    v_st := coalesce(case when (p ->> 'start') ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'start')::date end, q.start_day);
    v_en := coalesce(case when (p ->> 'end') ~ '^\d{4}-\d{2}-\d{2}$' then (p ->> 'end')::date end, q.end_day);
    if v_st is null or v_en is null or v_en < v_st or v_en > v_st + 800 then raise exception 'PR: dates_invalid'; end if;
    update public.pr_sub_periods set start_day = v_st, end_day = v_en, updated_at = now() where id = q.id;
  end if;
  if p ? 'note' then update public.pr_sub_periods set admin_note = public._txt(p ->> 'note', 300), updated_at = now() where id = q.id; end if;
  return jsonb_build_object('id', q.id);
end $$;

-- daily renewal reminder to the subscriber (once per period), in the site notification bell (+ push when the member has it on)
create or replace function public._sub_remind() returns int language plpgsql security definer set search_path = public as $$
declare q record; n int := 0; today date := (now() at time zone 'Asia/Dhaka')::date; rd int := coalesce(nullif(public._sub_cfg() ->> 'remind_days', '')::int, 5);
begin
  for q in select p.id, p.end_day, s.user_id, s.sub_no, s.plan_name_en, s.plan_name_bn from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
            where p.pay_status = 'verified' and p.status = 'open' and p.remind_sent_at is null and s.status = 'active' and s.deleted_at is null
              and p.end_day between today and today + rd
              and not exists (select 1 from public.pr_sub_periods n2 where n2.sub_id = p.sub_id and n2.cycle > p.cycle and n2.status = 'open') loop
    perform public._notify(q.user_id, false, 'pr_order', 'Your subscription ends soon', 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হচ্ছে',
      q.plan_name_en || ' ends on ' || to_char(q.end_day, 'DD Mon') || '. Renew to keep your items.', coalesce(q.plan_name_bn, q.plan_name_en) || ' — মেয়াদ শেষ ' || to_char(q.end_day, 'DD Mon') || '। আইটেম ধরে রাখতে নবায়ন করুন।', '/pr#subs', jsonb_build_object('period', q.id));
    update public.pr_sub_periods set remind_sent_at = now() where id = q.id;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._sub_remind() from public, anon, authenticated;

revoke all on function public.get_pr_plans(), public.get_pr_slots_sub(), public.sub_subscribe(jsonb), public.sub_pay(uuid, text, text, text), public.sub_renew(uuid), public.sub_cancel_period(uuid), public.sub_my(), public.sub_book_item(jsonb),
  public.admin_sub_verify(uuid, boolean, text), public.admin_sub_create(jsonb), public.admin_sub_add_period(uuid, jsonb), public.admin_sub_set(uuid, jsonb), public.admin_sub_period_edit(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.get_pr_plans() to anon, authenticated;
grant execute on function public.get_pr_slots_sub(), public.sub_subscribe(jsonb), public.sub_pay(uuid, text, text, text), public.sub_renew(uuid), public.sub_cancel_period(uuid), public.sub_my(), public.sub_book_item(jsonb),
  public.admin_sub_verify(uuid, boolean, text), public.admin_sub_create(jsonb), public.admin_sub_add_period(uuid, jsonb), public.admin_sub_set(uuid, jsonb), public.admin_sub_period_edit(uuid, jsonb) to authenticated;

-- 7) settings + starter plans (OFF until the owner switches them on in Admin → Ads & PR → Subscriptions)
insert into public.site_settings (key, value) values ('pr_subs', jsonb_build_object(
  'enabled', false, 'min_days_ahead', 1, 'remind_days', 5, 'grace_days', 7,
  'title_bn', 'মাসিক সাবস্ক্রিপশন', 'title_en', 'Monthly plans',
  'intro_bn', 'ছোট বাজেটে নিয়মিত প্রচার — প্রতি মাসে নির্দিষ্ট দামে আর্টিকেল, ফেসবুক পোস্ট ও রিলস।', 'intro_en', 'Regular promotion on a small budget — a fixed monthly price for articles, Facebook posts and reels.',
  'btn_bn', 'সাবস্ক্রিপশন', 'btn_en', 'Subscription',
  'rules_bn', jsonb_build_array('মাসের মধ্যে আইটেমগুলো বুক করুন; মেয়াদ শেষে বাকি আইটেম বাতিল হয়।', 'প্রকাশের তারিখ ক্যালেন্ডারে আসল খালি দিন দেখে নিজে বেছে নিন।', 'পেমেন্ট বিকাশে; প্রতি মাসে নবায়ন করতে হয় (অটো কাটা হয় না)।', 'সব কনটেন্টে “Sponsored” লেবেল থাকে।'),
  'rules_en', jsonb_build_array('Book your items within the month; unused items expire when the month ends.', 'Pick publish dates yourself on the calendar — it shows the real free days.', 'Pay with bKash; renew each month (nothing is charged automatically).', 'Everything is labelled “Sponsored”.')
)) on conflict (key) do nothing;

insert into public.pr_plans (key, name_bn, name_en, tag_bn, tag_en, price, period_days, items, perks, seats, popular, active, sort) values
  ('basic', 'বেসিক', 'Basic', 'নতুন উদ্যোক্তাদের জন্য', 'For new founders', 1500, 30, '[{"svc":"article","qty":7},{"svc":"post","qty":3}]', '[]', 5, false, false, 10),
  ('pro', 'প্রো', 'Pro', 'নিয়মিত উপস্থিতির জন্য', 'For a regular presence', 2500, 30, '[{"svc":"article","qty":30},{"svc":"post","qty":4},{"svc":"reel","qty":2}]', '[{"bn":"৩০ দিন সাপোর্ট","en":"30-day support"}]', 2, true, false, 20),
  ('premium', 'প্রিমিয়াম', 'Premium', 'সর্বোচ্চ রিচ ও কভারেজ', 'Maximum reach and coverage', 7000, 30, '[{"svc":"article","qty":30},{"svc":"post","qty":4},{"svc":"reel","qty":7},{"svc":"event","qty":1}]', '[{"bn":"৩০ দিন সাপোর্ট","en":"30-day support"},{"bn":"প্রো-র সব সুবিধা + ৫টি বাড়তি রিলস","en":"Everything in Pro + 5 extra reels"}]', 1, false, false, 30)
on conflict (key) do nothing;

-- daily reminder at 09:10 Dhaka time (03:10 UTC)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'vosb-sub-remind';
    perform cron.schedule('vosb-sub-remind', '10 3 * * *', 'select public._sub_remind()');
  end if;
end $$;
