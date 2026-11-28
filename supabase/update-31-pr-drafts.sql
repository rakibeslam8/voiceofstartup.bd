-- 31: PR order drafts — the order form is saved while the buyer types, so admin can see (and contact) people who started
-- an order but never pressed submit. Same idea as company drafts. Nothing is hard-deleted (dismiss = deleted_at).

create table if not exists public.pr_order_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  user_email text,
  service_id uuid not null references public.pr_services(id),
  service_key text not null,
  service_name_en text not null,
  qty int not null default 1 check (qty between 1 and 50),
  coupon text check (coupon is null or char_length(coupon) <= 40),
  brief jsonb not null default '{}'::jsonb,
  extra jsonb not null default '{}'::jsonb,
  dates jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  deleted_at timestamptz,
  unique (user_id, service_id)
);
create index if not exists pr_order_drafts_open on public.pr_order_drafts (updated_at desc) where submitted_at is null and deleted_at is null;
create index if not exists pr_order_drafts_service on public.pr_order_drafts (service_id);

alter table public.pr_order_drafts enable row level security;
drop policy if exists "Read own pr drafts" on public.pr_order_drafts;
create policy "Read own pr drafts" on public.pr_order_drafts for select to authenticated using (user_id = (select auth.uid()) or public.is_admin());
revoke all on public.pr_order_drafts from anon;
revoke insert, update, delete on public.pr_order_drafts from authenticated;   -- written only through pr_save_draft

-- buyer: save (upsert) my draft for one service
create or replace function public.pr_save_draft(p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s public.pr_services; b jsonb := '{}'::jsonb; x jsonb := '{}'::jsonb; d jsonb := '[]'::jsonb; k text; v jsonb; n int := 0; q int;
begin
  if uid is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if not public.rl_hit('prd', 120, 60) then raise exception 'PR: slow_down'; end if;
  select * into s from public.pr_services where id = nullif(p ->> 'service', '')::uuid and deleted_at is null;
  if not found then raise exception 'PR: service_not_found'; end if;
  if jsonb_typeof(p -> 'brief') = 'object' then
    for k, v in select * from jsonb_each(p -> 'brief') loop
      n := n + 1; exit when n > 30;
      if k ~ '^[a-z][a-z0-9_]{0,29}$' and jsonb_typeof(v) = 'string' and btrim(v #>> '{}') <> '' then b := b || jsonb_build_object(k, left(v #>> '{}', 3000)); end if;
    end loop;
  end if;
  n := 0;
  if jsonb_typeof(p -> 'extra') = 'object' then
    for k, v in select * from jsonb_each(p -> 'extra') loop
      n := n + 1; exit when n > 30;
      if char_length(k) between 1 and 40 and jsonb_typeof(v) = 'string' and btrim(v #>> '{}') <> '' then x := x || jsonb_build_object(k, left(v #>> '{}', 3000)); end if;
    end loop;
  end if;
  if jsonb_typeof(p -> 'dates') = 'array' then
    select coalesce(jsonb_agg(z), '[]'::jsonb) into d from (select left(e #>> '{}', 10) as z from jsonb_array_elements(p -> 'dates') e where jsonb_typeof(e) = 'string' limit 60) t;
  end if;
  -- only worth keeping once the person has written something of their own
  if coalesce(b ->> 'brand', '') = '' and coalesce(b ->> 'what', '') = '' then return; end if;
  q := greatest(1, least(50, coalesce(nullif(p ->> 'qty', '')::int, 1)));
  insert into public.pr_order_drafts as t (user_id, user_email, service_id, service_key, service_name_en, qty, coupon, brief, extra, dates)
  values (uid, (select email from auth.users where id = uid), s.id, s.key, s.name_en, q, nullif(left(upper(coalesce(p ->> 'coupon', '')), 40), ''), b, x, d)
  on conflict (user_id, service_id) do update set qty = excluded.qty, coupon = excluded.coupon, brief = excluded.brief, extra = excluded.extra, dates = excluded.dates,
    user_email = excluded.user_email, updated_at = now(), deleted_at = null,
    submitted_at = case when t.submitted_at is not null and t.submitted_at < now() - interval '1 minute' then null else t.submitted_at end;   -- a save that lands right after submit must not bring the draft back
end $$;

-- when a real order is placed the draft for that service is marked as submitted
create or replace function public._pr_draft_done() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.pr_order_drafts set submitted_at = now() where user_id = new.user_id and service_id = new.service_id and submitted_at is null;
  return new;
end $$;
drop trigger if exists pr_orders_draft_done on public.pr_orders;
create trigger pr_orders_draft_done after insert on public.pr_orders for each row execute function public._pr_draft_done();

-- admin: dismiss a draft from the list (kept in the table)
create or replace function public.admin_pr_dismiss_draft(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.pr_order_drafts set deleted_at = now() where id = p_id;
end $$;

revoke all on function public.pr_save_draft(jsonb), public.admin_pr_dismiss_draft(uuid), public._pr_draft_done() from public, anon;
grant execute on function public.pr_save_draft(jsonb), public.admin_pr_dismiss_draft(uuid) to authenticated;
revoke all on function public._pr_draft_done() from authenticated;

-- CSV export: add the 'pr_drafts' list (e-mails & phones of people who did not submit)
create or replace function public.admin_export_contacts(p_kind text, p_active_only boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'members' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.joined desc) from (
      select u.email, p.full_name as name, p.phone, p.user_type as role, p.organization, p.division, p.district, p.heard_from, p.marketing_ok,
        (u.email_confirmed_at is not null) as email_confirmed, u.created_at as joined, coalesce(greatest(p.last_seen_at, u.last_sign_in_at), u.last_sign_in_at) as last_active
      from auth.users u left join public.profiles p on p.id = u.id
      where (not p_active_only) or (u.email_confirmed_at is not null and p.disabled_at is null and coalesce(greatest(p.last_seen_at, u.last_sign_in_at), u.last_sign_in_at, u.created_at) > now() - interval '30 days')) x), '[]'::jsonb);
  elsif p_kind = 'subscribers' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.joined desc) from (
      select email, lang, source, status, created_at as joined from public.subscribers where (not p_active_only) or status = 'active') x), '[]'::jsonb);
  elsif p_kind = 'company_contacts' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.company) from (
      select c.name as company, c.status, cp.owner_name, cp.owner_email, cp.owner_phone, cp.contact_email, cp.contact_phone, cp.address
      from public.companies c join public.company_private cp on cp.company_id = c.id
      where c.deleted_at is null and ((not p_active_only) or c.status in ('published','submitted','in_review','changes_requested'))) x), '[]'::jsonb);
  elsif p_kind = 'investors' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select i.investor_name as name, i.investor_email as email, i.investor_phone as phone, i.investor_type, i.ticket_min, i.ticket_max, c.name as company, i.status, i.share_contact, i.created_at as at
      from public.company_interests i left join public.companies c on c.id = i.company_id where (not p_active_only) or i.status <> 'closed') x), '[]'::jsonb);
  elsif p_kind = 'payers' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select p.user_email as email, p.sender_msisdn as phone, p.method, p.amount, p.trx_id, p.status, c.name as company, p.created_at as at
      from public.listing_payments p left join public.companies c on c.id = p.company_id where (not p_active_only) or p.status = 'verified') x), '[]'::jsonb);
  elsif p_kind = 'pr_clients' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select o.user_email as account_email, o.brief ->> 'name' as name, o.brief ->> 'email' as email, o.brief ->> 'phone' as phone, o.brief ->> 'brand' as brand, o.service_name_en as service, o.qty, o.amount, o.pay_status, o.status, o.order_no, o.created_at as at
      from public.pr_orders o where o.deleted_at is null and ((not p_active_only) or o.status not in ('cancelled','rejected'))) x), '[]'::jsonb);
  elsif p_kind = 'pr_drafts' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select d.user_email as account_email, d.brief ->> 'name' as name, d.brief ->> 'email' as email, d.brief ->> 'phone' as phone, d.brief ->> 'brand' as brand, d.service_name_en as service, d.qty, left(d.brief ->> 'what', 300) as what, d.updated_at as at
      from public.pr_order_drafts d where d.submitted_at is null and d.deleted_at is null) x), '[]'::jsonb);
  end if;
  raise exception 'Unknown list';
end $$;
