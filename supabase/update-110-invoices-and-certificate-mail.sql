-- update-110: invoices by e-mail after every verified payment + certificate-ready e-mail
-- (16 Dec 2026). No paid service. Same outbox + comp-mail sender as all other member mail.
--
-- 1) public.invoices: one row per verified payment (PR order, monthly-plan period, company listing fee,
--    competition entry fee). Number INV-YYMM-00001. One invoice per payment (unique ref_table + ref_id).
-- 2) Triggers on the four payment tables create the invoice and queue the e-mail the moment the payment becomes 'verified'
--    (admin check, coupon, ...). A problem in this code can never block a payment (errors are swallowed with a warning).
-- 3) comp_mail_outbox.invoice_id: the edge function comp-mail draws the invoice table from the invoice row.
-- 4) _comp_issue(): after certificates are made, the holder gets one e-mail with the certificate numbers.

------------------------------------------------------------------ 1. table
create sequence if not exists public.invoice_seq;

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  user_id uuid references auth.users (id) on delete set null,
  bill_name text, bill_email text, bill_org text,
  kind text not null check (kind in ('pr', 'subscription', 'listing', 'competition')),
  ref_table text not null, ref_id uuid not null, ref_no text,
  title text not null,
  intro text,
  lines jsonb not null default '[]'::jsonb,
  subtotal numeric not null default 0,
  discount numeric not null default 0,
  discount_note text,
  total numeric not null default 0,
  method text, trx_id text,
  paid_at timestamptz not null default now(),
  link text,
  created_at timestamptz not null default now(),
  unique (ref_table, ref_id)
);
create index if not exists invoices_user_idx on public.invoices (user_id, created_at desc);
alter table public.invoices enable row level security;
drop policy if exists invoices_select on public.invoices;
create policy invoices_select on public.invoices for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke all on public.invoices from public, anon, authenticated;
grant select on public.invoices to authenticated;
revoke all on sequence public.invoice_seq from public, anon, authenticated;

alter table public.comp_mail_outbox add column if not exists invoice_id uuid references public.invoices (id) on delete set null;

------------------------------------------------------------------ 2. helpers (closed to browser roles)
create or replace function public._inv_money(n numeric) returns text language sql immutable set search_path = public as $$
  select 'BDT ' || case when n = trunc(n) then to_char(n, 'FM999,999,999,990') else to_char(n, 'FM999,999,999,990.00') end $$;

create or replace function public._invoice_issue(p_kind text, p_ref_table text, p_ref_id uuid, p_user uuid, p_ref_no text, p_title text, p_intro text,
  p_lines jsonb, p_subtotal numeric, p_discount numeric, p_note text, p_total numeric, p_method text, p_trx text, p_paid timestamptz, p_org text, p_link text)
returns uuid language plpgsql security definer set search_path = public, auth as $$
declare v_id uuid; em text; nm text; no text; pd timestamptz := coalesce(p_paid, now());
begin
  if exists (select 1 from public.invoices where ref_table = p_ref_table and ref_id = p_ref_id) then return null; end if;
  select email into em from auth.users where id = p_user;
  select nullif(btrim(full_name), '') into nm from public.profiles where id = p_user;
  no := 'INV-' || to_char(pd at time zone 'Asia/Dhaka', 'YYMM') || '-' || lpad(nextval('public.invoice_seq')::text, 5, '0');
  insert into public.invoices (invoice_no, user_id, bill_name, bill_email, bill_org, kind, ref_table, ref_id, ref_no, title, intro, lines, subtotal, discount, discount_note, total, method, trx_id, paid_at, link)
  values (no, p_user, coalesce(nm, nullif(split_part(coalesce(em, ''), '@', 1), '')), em, left(p_org, 160), p_kind, p_ref_table, p_ref_id, left(p_ref_no, 60), left(p_title, 200), left(p_intro, 600), coalesce(p_lines, '[]'::jsonb),
          greatest(coalesce(p_subtotal, 0), 0), greatest(coalesce(p_discount, 0), 0), left(p_note, 120), greatest(coalesce(p_total, 0), 0), left(p_method, 40), left(p_trx, 60), pd, left(p_link, 200))
  on conflict (ref_table, ref_id) do nothing returning id into v_id;
  return v_id;
end $$;

create or replace function public._invoice_enqueue(p_id uuid) returns boolean language plpgsql security definer set search_path = public, auth as $$
declare i public.invoices; em text; fn text; body text;
begin
  begin
    select * into i from public.invoices where id = p_id;
    if not found or i.user_id is null then return false; end if;
    select lower(email) into em from auth.users where id = i.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return false; end if;
    if exists (select 1 from public.profiles where id = i.user_id and disabled_at is not null) then return false; end if;
    if not public._user_mail_on('orders') then return false; end if;
    if exists (select 1 from public.comp_mail_outbox where invoice_id = p_id) then return false; end if;
    fn := coalesce(nullif(split_part(btrim(coalesce(i.bill_name, '')), ' ', 1), ''), 'there');
    body := 'Hello ' || fn || E',\n\nThank you for your payment. ' || coalesce(i.intro, '') || E'\n\nYour invoice is below. Please keep this e-mail as your record.';
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, invoice_id)
    values (i.user_id, em, 'Invoice ' || i.invoice_no || ' — payment received', 'ইনভয়েস ' || i.invoice_no || ' — পেমেন্ট পাওয়া গেছে', body, body, i.link, 'invoice', 'queued', 'invoice', p_id);
    return true;
  exception when others then
    raise warning 'invoice mail %: %', p_id, sqlerrm; return false;
  end;
end $$;

-- one builder per payment type ------------------------------------------------
create or replace function public._inv_from_pr(p_id uuid) returns uuid language plpgsql security definer set search_path = public, auth as $$
declare o public.pr_orders;
begin
  select * into o from public.pr_orders where id = p_id;
  if not found or o.pay_status <> 'verified' or o.deleted_at is not null or o.user_id is null or coalesce(o.subtotal, 0) <= 0
     or o.sub_period_id is not null or o.kind in ('subscription', 'free') then return null; end if;
  return public._invoice_issue('pr', 'pr_orders', o.id, o.user_id, o.order_no, 'PR order ' || o.order_no,
    'It covers your PR order ' || o.order_no || ' (' || coalesce(o.service_name_en, 'PR service') || ').' || case when coalesce(o.amount, 0) = 0 then ' A coupon covered the full amount, so nothing was charged.' else '' end,
    jsonb_build_array(jsonb_build_object('d', coalesce(o.service_name_en, 'PR service'), 'q', greatest(coalesce(o.qty, 1), 1), 'u', coalesce(o.unit_price, o.subtotal), 'a', o.subtotal)),
    o.subtotal, coalesce(o.discount, 0), case when o.coupon_code is not null then 'Coupon ' || o.coupon_code end, coalesce(o.amount, 0), o.pay_method, o.trx_id, coalesce(o.paid_at, now()), null, '/pr#orders');
end $$;

create or replace function public._inv_from_period(p_id uuid) returns uuid language plpgsql security definer set search_path = public, auth as $$
declare p public.pr_sub_periods; s public.pr_subscriptions; lst numeric; pre numeric; cpn numeric; itm text; note text; per text; m int;
begin
  select * into p from public.pr_sub_periods where id = p_id;
  if not found or p.pay_status <> 'verified' then return null; end if;
  select * into s from public.pr_subscriptions where id = p.sub_id;
  if not found or s.user_id is null then return null; end if;
  m := greatest(coalesce(p.months, 1), 1);
  lst := coalesce(p.list_price, p.base_price, coalesce(p.price, 0) + coalesce(p.discount, 0));
  if coalesce(lst, 0) <= 0 then return null; end if;
  cpn := greatest(coalesce(p.discount, 0), 0);
  pre := greatest(lst - coalesce(p.base_price, coalesce(p.price, 0) + cpn), 0);
  note := nullif(concat_ws(' + ', case when pre > 0 then m || '-month prepay discount' end, case when cpn > 0 then 'Coupon' || coalesce(' ' || p.coupon_code, '') end), '');
  select string_agg((e ->> 'qty') || ' × ' || case e ->> 'svc' when 'article' then 'PR article' when 'post' then 'Facebook post' when 'reel' then 'reel' else initcap(replace(coalesce(e ->> 'svc', 'service'), '_', ' ')) end, ', ' order by ord)
    into itm from jsonb_array_elements(case when jsonb_typeof(p.items) = 'array' then p.items else '[]'::jsonb end) with ordinality t(e, ord);
  per := case when p.start_day is not null and p.end_day is not null then to_char(p.start_day, 'DD Mon YYYY') || ' – ' || to_char(p.end_day, 'DD Mon YYYY') end;
  return public._invoice_issue('subscription', 'pr_sub_periods', p.id, s.user_id, s.sub_no, 'Monthly plan ' || coalesce(s.plan_name_en, '') || ' (' || s.sub_no || ')',
    'It covers your monthly plan ' || coalesce(s.plan_name_en, '') || case when per is not null then ' for ' || per else '' end || '.' || case when coalesce(p.price, 0) = 0 then ' A coupon covered the full amount, so nothing was charged.' else '' end,
    jsonb_build_array(jsonb_build_object('d', 'Monthly plan — ' || coalesce(s.plan_name_en, 'PR plan') || case when m > 1 then ' (' || m || ' months)' else '' end,
      's', nullif(concat_ws(' · ', case when itm is not null then 'Includes ' || itm end, per), ''), 'q', 1, 'u', lst, 'a', lst)),
    lst, greatest(lst - coalesce(p.price, 0), 0), note, coalesce(p.price, 0), p.pay_method, p.trx_id, coalesce(p.paid_at, now()), null, '/pr#subs');
end $$;

create or replace function public._inv_from_listing(p_id uuid) returns uuid language plpgsql security definer set search_path = public, auth as $$
declare lp public.listing_payments; nm text; base numeric;
begin
  select * into lp from public.listing_payments where id = p_id;
  if not found or lp.status <> 'verified' or lp.user_id is null then return null; end if;
  select name into nm from public.companies where id = lp.company_id;
  base := coalesce(lp.base_amount, coalesce(lp.amount, 0) + coalesce(lp.discount, 0));
  if coalesce(base, 0) <= 0 then return null; end if;
  return public._invoice_issue('listing', 'listing_payments', lp.id, lp.user_id, lp.invoice_no, 'Company listing fee' || coalesce(' — ' || nm, ''),
    'It covers the listing of ' || coalesce(nm, 'your company') || ' in our startup directory. This is a one-time fee.' || case when coalesce(lp.amount, 0) = 0 then ' A coupon covered the full amount, so nothing was charged.' else '' end,
    jsonb_build_array(jsonb_build_object('d', 'Company listing fee' || coalesce(' — ' || nm, ''), 's', 'One-time fee · Startup directory listing', 'q', 1, 'u', base, 'a', base)),
    base, coalesce(lp.discount, 0), case when lp.coupon_code is not null then 'Coupon ' || lp.coupon_code end, coalesce(lp.amount, 0), lp.method, lp.trx_id, coalesce(lp.verified_at, now()), nm, '/account');
end $$;

create or replace function public._inv_from_comp(p_id uuid) returns uuid language plpgsql security definer set search_path = public, auth as $$
declare a public.comp_applications; b public.comp_batches; base numeric;
begin
  select * into a from public.comp_applications where id = p_id;
  if not found or a.pay_status <> 'verified' or a.user_id is null then return null; end if;
  select * into b from public.comp_batches where id = a.batch_id;
  base := coalesce(a.pay_base, coalesce(a.pay_amount, 0) + coalesce(a.pay_discount, 0));
  if coalesce(base, 0) <= 0 then return null; end if;
  return public._invoice_issue('competition', 'comp_applications', a.id, a.user_id, b.code, 'National Startup Competition entry fee',
    'It covers the entry fee for ' || coalesce(a.startup_name, 'your startup') || ' in ' || coalesce(b.name_en, 'the National Startup Competition') || '.' || case when coalesce(a.pay_amount, 0) = 0 then ' A coupon covered the full amount, so nothing was charged.' else '' end,
    jsonb_build_array(jsonb_build_object('d', 'Competition entry fee — ' || coalesce(b.name_en, 'National Startup Competition'), 's', 'Startup: ' || coalesce(a.startup_name, ''), 'q', 1, 'u', base, 'a', base)),
    base, coalesce(a.pay_discount, 0), case when a.coupon_code is not null then 'Coupon ' || a.coupon_code end, coalesce(a.pay_amount, 0), a.pay_method, a.pay_trx, coalesce(a.pay_at, now()), a.startup_name, '/competition#/my');
end $$;

-- triggers -----------------------------------------------------------------------
create or replace function public.trg_inv_pay() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  begin
    v := case tg_table_name when 'pr_orders' then public._inv_from_pr(new.id) when 'pr_sub_periods' then public._inv_from_period(new.id)
              when 'listing_payments' then public._inv_from_listing(new.id) when 'comp_applications' then public._inv_from_comp(new.id) end;
    if v is not null then perform public._invoice_enqueue(v); end if;
  exception when others then raise warning 'invoice (% %): %', tg_table_name, new.id, sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists inv_pay on public.pr_orders;
create trigger inv_pay after insert or update of pay_status on public.pr_orders for each row when (new.pay_status = 'verified') execute function public.trg_inv_pay();
drop trigger if exists inv_pay on public.pr_sub_periods;
create trigger inv_pay after insert or update of pay_status on public.pr_sub_periods for each row when (new.pay_status = 'verified') execute function public.trg_inv_pay();
drop trigger if exists inv_pay on public.listing_payments;
create trigger inv_pay after insert or update of status on public.listing_payments for each row when (new.status = 'verified') execute function public.trg_inv_pay();
drop trigger if exists inv_pay on public.comp_applications;
create trigger inv_pay after insert or update of pay_status on public.comp_applications for each row when (new.pay_status = 'verified') execute function public.trg_inv_pay();

revoke all on function public._inv_money(numeric), public._invoice_issue(text, text, uuid, uuid, text, text, text, jsonb, numeric, numeric, text, numeric, text, text, timestamptz, text, text),
  public._invoice_enqueue(uuid), public._inv_from_pr(uuid), public._inv_from_period(uuid), public._inv_from_listing(uuid), public._inv_from_comp(uuid), public.trg_inv_pay()
  from public, anon, authenticated;

------------------------------------------------------------------ 3. invoice records for payments that were already verified (NO e-mail is sent for these)
do $$
declare r record;
begin
  for r in select t, id from (
      select 'pr' t, id, coalesce(paid_at, created_at) at from public.pr_orders where pay_status = 'verified'
      union all select 'period', id, coalesce(paid_at, created_at) from public.pr_sub_periods where pay_status = 'verified'
      union all select 'listing', id, coalesce(verified_at, created_at) from public.listing_payments where status = 'verified'
      union all select 'comp', id, coalesce(pay_at, created_at) from public.comp_applications where pay_status = 'verified') q order by at, id loop
    perform case r.t when 'pr' then public._inv_from_pr(r.id) when 'period' then public._inv_from_period(r.id) when 'listing' then public._inv_from_listing(r.id) else public._inv_from_comp(r.id) end;
  end loop;
end $$;

------------------------------------------------------------------ 4. certificate-ready e-mail (inside _comp_issue)
create or replace function public._comp_issue(p_batch uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; a record; h record; k text; made int := 0; sup int := 0; seq int; existing public.comp_certificates;
  lock_k bigint := hashtextextended('comp_issue:' || p_batch::text, 0); code_n text; codes text[]; kl text;
begin
  perform pg_advisory_xact_lock(lock_k);
  select * into b from public.comp_batches where id = p_batch;
  if not found then return jsonb_build_object('issued', 0, 'replaced', 0); end if;
  for a in select * from public.comp_applications where batch_id = p_batch and status = 'approved' and not hidden loop
    k := case a.result when 'winner' then 'winner' when 'finalist' then 'finalist' else 'participant' end;
    kl := case k when 'winner' then 'Winner' when 'finalist' then 'Finalist' else 'Participation' end;
    codes := '{}';
    for h in
      select distinct on (lower(nm)) nm, rl from (
        select coalesce(public._txt(a.founder_name, 100), 'Founder') nm, 'Founder' rl, 0 o
        union all
        select public._txt(e ->> 'name', 100), coalesce(public._txt(e ->> 'role', 60), 'Co-founder'), 1 from jsonb_array_elements(a.team_members) e
      ) q where nm is not null and char_length(nm) >= 2 order by lower(nm), o
    loop
      select * into existing from public.comp_certificates where application_id = a.id and lower(holder_name) = lower(h.nm) and status = 'valid';
      if found then
        if existing.kind = k and existing.rank is not distinct from (case when k = 'winner' then a.rank end)
           and existing.award_en is not distinct from (case when k <> 'participant' then a.award_en end) then continue; end if;
        update public.comp_certificates set status = 'superseded' where id = existing.id; sup := sup + 1;
      end if;
      seq := coalesce((select max(c.seq) from public.comp_certificates c where c.batch_id = p_batch), 0) + 1;
      code_n := 'VOSB-' || b.code || '-' || lpad(seq::text, 5, '0') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      insert into public.comp_certificates (code, batch_id, application_id, seq, holder_name, holder_role, startup_name, kind, rank, award_en, award_bn)
      values (code_n, p_batch, a.id, seq, h.nm, h.rl, a.startup_name, k, case when k = 'winner' then a.rank end, case when k <> 'participant' then a.award_en end, case when k <> 'participant' then a.award_bn end);
      made := made + 1; codes := codes || (h.nm || ' — ' || code_n);
    end loop;
    -- one e-mail per startup: the certificate numbers (never blocks issuing)
    if coalesce(array_length(codes, 1), 0) > 0 and a.user_id is not null then
      begin
        perform public._notify(a.user_id, false, 'comp_update', 'Certificate ready: ' || coalesce(a.startup_name, 'your startup'), 'সনদ প্রস্তুত: ' || coalesce(a.startup_name, 'আপনার স্টার্টআপ'),
          kl || ' certificate' || case when array_length(codes, 1) > 1 then 's' else '' end || E':\n' || array_to_string(codes[1:4], E'\n') || case when array_length(codes, 1) > 4 then E'\nand ' || (array_length(codes, 1) - 4) || ' more' else '' end
            || E'\n\nOpen My certificate to view and download. Anyone can check a certificate number at voiceofstartup.bd/competition (Verify a certificate).',
          kl || ' সনদ: ' || array_to_string(codes[1:4], ', '), '/competition#/certs');
      exception when others then raise warning 'certificate mail %: %', a.id, sqlerrm; end;
    end if;
  end loop;
  return jsonb_build_object('issued', made, 'replaced', sup);
end $$;
revoke all on function public._comp_issue(uuid) from public, anon, authenticated;
