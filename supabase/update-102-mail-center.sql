-- update-102: Mail center (owner only) — see who got which e-mail, send an update to everyone or to chosen people,
-- and edit / switch off the wording of every automatic e-mail. No paid service; uses the same outbox + free sender as update-101.
-- Security: new tables have row-level security and NO browser grants; everything is reached through owner-only functions (is_admin()).

---------------------------------------------------------------- 1. outbox: link to a broadcast, remember the notification kind, allow "cancelled"
alter table public.comp_mail_outbox add column if not exists broadcast_id uuid;
alter table public.comp_mail_outbox add column if not exists notif_kind text;
alter table public.comp_mail_outbox drop constraint if exists comp_mail_outbox_status_check;
alter table public.comp_mail_outbox add constraint comp_mail_outbox_status_check
  check (status in ('queued','sending','sent','failed','skipped','waiting','expired','cancelled'));
create index if not exists comp_mail_outbox_created_idx on public.comp_mail_outbox (created_at desc);
create index if not exists comp_mail_outbox_broadcast_idx on public.comp_mail_outbox (broadcast_id) where broadcast_id is not null;

---------------------------------------------------------------- 2. tables
create table if not exists public.mail_overrides (
  kind text primary key check (kind ~ '^[a-z_]{2,40}$'),
  enabled boolean not null default true,
  subject_en text, subject_bn text, body_en text, body_bn text,
  updated_at timestamptz not null default now()
);
alter table public.mail_overrides enable row level security;
revoke all on public.mail_overrides from anon, authenticated;

create table if not exists public.mail_broadcasts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  audience text not null,
  recipients int not null default 0,
  title_en text, title_bn text, body_en text, body_bn text, link text,
  send_email boolean not null default true
);
alter table public.mail_broadcasts enable row level security;
revoke all on public.mail_broadcasts from anon, authenticated;

---------------------------------------------------------------- 3. helpers (internal)
create or replace function public._mail_kind_defs() returns table(kind text, label text, cat text)
language sql immutable set search_path = public as $$
  select * from (values
    ('welcome', 'Welcome — new member', 'welcome'),
    ('pr_received', 'PR order received', 'orders'),
    ('pr_payment_sent', 'PR payment sent (by the buyer)', 'orders'),
    ('pr_status', 'PR order status changed', 'orders'),
    ('pr_paid', 'PR payment confirmed', 'orders'),
    ('pr_pay_rejected', 'PR payment rejected', 'orders'),
    ('pr_quote', 'PR price quote ready', 'orders'),
    ('sub_notice', 'Monthly subscription notice', 'subscription'),
    ('application_submitted', 'Company application received', 'company'),
    ('company_in_review', 'Company is in review', 'company'),
    ('company_changes_requested', 'Company needs changes', 'company'),
    ('company_published', 'Company published', 'company'),
    ('company_rejected', 'Company not approved', 'company'),
    ('company_removed', 'Company removed', 'company'),
    ('company_restored', 'Company restored', 'company'),
    ('company_transferred', 'Company transferred to you', 'company'),
    ('payment_received', 'Listing payment received', 'company'),
    ('payment_verified', 'Listing payment confirmed', 'company'),
    ('payment_rejected', 'Listing payment rejected', 'company'),
    ('valuation_approved', 'Valuation approved', 'company'),
    ('valuation_rejected', 'Valuation not approved', 'company'),
    ('delete_request_sent', 'Delete request received', 'company'),
    ('delete_approved', 'Delete request approved', 'company'),
    ('delete_rejected', 'Delete request declined', 'company'),
    ('investor_interest', 'An investor is interested', 'company'),
    ('investment_proposed', 'Investment proposed', 'company'),
    ('investment_confirmed', 'Investment confirmed', 'company'),
    ('investment_verified', 'Investment verified', 'company'),
    ('investment_cancelled', 'Investment cancelled', 'company'),
    ('invest_toggle', 'Investment status changed', 'company')
  ) v(kind, label, cat) $$;

-- {name} {title} {body} are replaced; plain text only (the e-mail page escapes it)
create or replace function public._mail_fill(t text, nm text, ti text, bo text) returns text
language sql immutable set search_path = public as $$
  select replace(replace(replace(t, '{name}', coalesce(nm, '')), '{title}', coalesce(ti, '')), '{body}', coalesce(bo, '')) $$;

-- who can receive an update: members that are not disabled and have a confirmed address
create or replace function public._mail_audience(p_aud text, p_ids uuid[]) returns table(id uuid, full_name text)
language sql stable security definer set search_path = public, auth as $$
  select p.id, p.full_name
  from public.profiles p join auth.users u on u.id = p.id
  where p.disabled_at is null and u.email_confirmed_at is not null
    and case p_aud
      when 'all' then true
      when 'marketing' then coalesce(p.marketing_ok, false)
      when 'founder' then p.user_type = 'founder'
      when 'investor' then p.user_type = 'investor'
      when 'reader' then p.user_type = 'reader'
      when 'other' then coalesce(p.user_type, '') <> all (array['founder','investor','reader'])
      when 'company_owners' then exists (select 1 from public.company_private c where c.owner_id = p.id)
      when 'competition' then exists (select 1 from public.comp_applications a where a.user_id = p.id)
      when 'buyers' then exists (select 1 from public.pr_orders o where o.user_id = p.id)
      when 'selected' then p.id = any (coalesce(p_ids, '{}'::uuid[]))
      else false end $$;

revoke all on function public._mail_kind_defs() from public, anon, authenticated;
revoke all on function public._mail_fill(text, text, text, text) from public, anon, authenticated;
revoke all on function public._mail_audience(text, uuid[]) from public, anon, authenticated;

---------------------------------------------------------------- 4. the notification -> e-mail trigger now honours the owner's edits and switches, and knows "site_update"
create or replace function public.trg_comp_mail_enqueue() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; confirmed timestamptz; cat text; k text; st text := 'queued';
  o public.mail_overrides; nm text; se text; sb text; be text; bb text; bid uuid;
begin
  begin
    if new.for_admin or new.user_id is null then return null; end if;
    if new.kind in ('comp_stage', 'comp_update') then k := 'comp';
    elsif new.kind = 'sub_notice' then k := 'sub';
    elsif new.kind = 'site_update' then k := 'update';
    else
      cat := public._user_mail_cat(new.kind);
      if cat is null then return null; end if;
      k := case cat when 'welcome' then 'welcome' when 'orders' then 'order' else 'company' end;
    end if;
    if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
    if k = 'sub' then if not public._sub_mail_on() then return null; end if;
    elsif k = 'comp' then if not public._comp_mail_on() then return null; end if;
    elsif k <> 'update' then if not public._user_mail_on(cat) then return null; end if; end if;
    select lower(email), email_confirmed_at into em, confirmed from auth.users where id = new.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
    if exists (select 1 from public.profiles where id = new.user_id and disabled_at is not null) then return null; end if;
    if k = 'update' and confirmed is null then return null; end if;
    -- the owner's own wording / switch for this kind of e-mail (Admin → Mail center → Edit e-mails)
    se := new.title_en; sb := new.title_bn; be := new.body_en; bb := new.body_bn;
    if k not in ('comp', 'update') then
      select * into o from public.mail_overrides where kind = new.kind;
      if found then
        if not o.enabled then return null; end if;
        select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = new.user_id;
        se := coalesce(nullif(o.subject_en, ''), new.title_en); sb := coalesce(nullif(o.subject_bn, ''), new.title_bn);
        be := coalesce(nullif(o.body_en, ''), new.body_en);     bb := coalesce(nullif(o.body_bn, ''), new.body_bn);
        se := public._mail_fill(se, coalesce(nm, 'there'), new.title_en, new.body_en); sb := public._mail_fill(sb, coalesce(nm, 'বন্ধু'), new.title_bn, new.body_bn);
        be := public._mail_fill(be, coalesce(nm, 'there'), new.title_en, new.body_en); bb := public._mail_fill(bb, coalesce(nm, 'বন্ধু'), new.title_bn, new.body_bn);
      end if;
    end if;
    if k = 'welcome' then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = 'welcome') then return null; end if;
      if confirmed is null then st := 'waiting'; end if;
    elsif k in ('order', 'company', 'update') then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = k and subject_en is not distinct from se and created_at > now() - interval '10 minutes') then return null; end if;
    end if;
    begin bid := nullif(new.data ->> 'broadcast', '')::uuid; exception when others then bid := null; end;
    insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, broadcast_id)
    values (new.id, new.user_id, em, se, sb, be, bb, new.link, k, st, new.kind, bid);
  exception when others then
    null;   -- e-mail is a copy; it must never stop the real action
  end;
  return null;
end $$;
revoke all on function public.trg_comp_mail_enqueue() from public, anon, authenticated;

create or replace function public.comp_mail_tick() returns void language plpgsql security definer set search_path = public, vault, auth as $$
declare sec text;
begin
  update public.comp_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  update public.comp_mail_outbox o set status = 'queued' where o.status = 'waiting' and exists (select 1 from auth.users u where u.id = o.user_id and u.email_confirmed_at is not null);
  update public.comp_mail_outbox set status = 'expired', error = 'Address was not confirmed within 7 days' where status = 'waiting' and created_at < now() - interval '7 days';
  update public.comp_mail_outbox set status = 'expired', error = 'Too old to send (more than 14 days waiting)' where status = 'queued' and kind in ('welcome', 'order', 'company', 'update') and created_at < now() - interval '14 days';
  if exists (select 1 from public.comp_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $$;
revoke all on function public.comp_mail_tick() from public, anon, authenticated;

---------------------------------------------------------------- 5. owner functions: the log
create or replace function public.admin_mail_log(p_q text default null, p_status text default null, p_src text default 'all', p_limit int default 50, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text; lim int := least(greatest(coalesce(p_limit, 50), 1), 100); off int := greatest(coalesce(p_offset, 0), 0); tot int; rows jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  q := nullif(btrim(coalesce(p_q, '')), '');
  if q is not null then q := '%' || replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  if p_status is not null and p_status not in ('queued','sending','sent','failed','skipped','waiting','expired','cancelled') then raise exception 'Bad status'; end if;
  if p_src not in ('all', 'member', 'help') then raise exception 'Bad source'; end if;
  with m as (
    select o.id, 'member'::text src, o.to_email, p.full_name, o.kind, o.notif_kind, coalesce(o.subject_en, o.subject_bn, '') subject, o.status, o.error, o.attempts, o.created_at, o.sent_at, o.broadcast_id
    from public.comp_mail_outbox o left join public.profiles p on p.id = o.user_id
    where p_src in ('all', 'member')
    union all
    select h.id, 'help', h.to_email, null, 'help', null, left(coalesce(h.question, 'Help-desk reply'), 120), h.status, h.error, h.attempts, h.created_at, h.sent_at, null
    from public.help_mail_outbox h where p_src in ('all', 'help')
  ), f as (
    select * from m where (p_status is null or status = p_status)
      and (q is null or to_email ilike q or coalesce(full_name, '') ilike q or subject ilike q or kind ilike q)
  )
  select (select count(*) from f), coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into tot, rows from (select * from f order by created_at desc limit lim offset off) x;
  return jsonb_build_object('total', tot, 'rows', rows);
end $$;

create or replace function public.admin_mail_get(p_src text, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_src = 'help' then
    select to_jsonb(x) into r from (select h.id, 'help' src, h.to_email, h.question subject_en, h.body body_en, h.status, h.error, h.attempts, h.created_at, h.sent_at from public.help_mail_outbox h where h.id = p_id) x;
  else
    select to_jsonb(x) into r from (select o.id, 'member' src, o.to_email, p.full_name, o.kind, o.notif_kind, o.subject_en, o.subject_bn, o.body_en, o.body_bn, o.link, o.status, o.error, o.attempts, o.created_at, o.sent_at, o.broadcast_id
      from public.comp_mail_outbox o left join public.profiles p on p.id = o.user_id where o.id = p_id) x;
  end if;
  if r is null then raise exception 'Mail not found'; end if;
  return r;
end $$;

-- fix a mail that has not gone out yet (or failed): the wording only
create or replace function public.admin_mail_edit(p_id uuid, p_se text, p_sb text, p_be text, p_bb text) returns void
language plpgsql security definer set search_path = public as $$
declare se text := public._txt(p_se, 200); sb text := public._txt(p_sb, 200);
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if se is null and sb is null then raise exception 'Write a subject'; end if;
  update public.comp_mail_outbox set subject_en = se, subject_bn = sb, body_en = public._txt(p_be, 3000), body_bn = public._txt(p_bb, 3000)
   where id = p_id and status in ('queued', 'waiting', 'failed', 'cancelled', 'expired');
  if not found then raise exception 'This e-mail has already been sent or is being sent, so it cannot be edited'; end if;
end $$;

create or replace function public.admin_mail_retry(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.comp_mail_outbox set status = 'queued', attempts = 0, error = null, created_at = now() where id = p_id and status in ('failed', 'expired', 'cancelled');
  if not found then raise exception 'Only failed, expired or cancelled e-mails can be sent again'; end if;
end $$;

create or replace function public.admin_mail_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.comp_mail_outbox set status = 'cancelled', error = 'Cancelled by the owner' where id = p_id and status in ('queued', 'waiting');
  if not found then raise exception 'Only e-mails that are still waiting can be cancelled'; end if;
end $$;

---------------------------------------------------------------- 6. owner functions: edit / switch off each automatic e-mail
create or replace function public.admin_mail_kinds() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.ord) from (
    select row_number() over () ord, d.kind, d.label, d.cat,
      coalesce(o.enabled, true) enabled, o.subject_en, o.subject_bn, o.body_en, o.body_bn, (o.kind is not null) has_override,
      n.title_en ex_title_en, n.title_bn ex_title_bn, n.body_en ex_body_en, n.body_bn ex_body_bn,
      (select count(*) from public.comp_mail_outbox m where m.notif_kind = d.kind and m.created_at > now() - interval '30 days') mails_30d
    from public._mail_kind_defs() d
    left join public.mail_overrides o on o.kind = d.kind
    left join lateral (select title_en, title_bn, body_en, body_bn from public.notifications where kind = d.kind and not for_admin order by created_at desc limit 1) n on true
  ) x), '[]'::jsonb);
end $$;

create or replace function public.admin_mail_kind_set(p_kind text, p_enabled boolean, p_se text, p_sb text, p_be text, p_bb text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public._mail_kind_defs() where kind = p_kind) then raise exception 'Unknown e-mail type'; end if;
  insert into public.mail_overrides (kind, enabled, subject_en, subject_bn, body_en, body_bn, updated_at)
  values (p_kind, coalesce(p_enabled, true), public._txt(p_se, 200), public._txt(p_sb, 200), public._txt(p_be, 3000), public._txt(p_bb, 3000), now())
  on conflict (kind) do update set enabled = excluded.enabled, subject_en = excluded.subject_en, subject_bn = excluded.subject_bn,
    body_en = excluded.body_en, body_bn = excluded.body_bn, updated_at = now();
end $$;

create or replace function public.admin_mail_kind_reset(p_kind text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.mail_overrides where kind = p_kind;
end $$;

-- a preview of one kind, e-mailed to the owner only
create or replace function public.admin_mail_test(p_kind text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare d record; n record; o public.mail_overrides; ov boolean; em text; nm text; se text; sb text; be text; bb text; k text; lk text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into d from public._mail_kind_defs() where kind = p_kind;
  if not found then raise exception 'Unknown e-mail type'; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then raise exception 'No e-mail address on your account'; end if;
  select * into n from public.notifications where kind = p_kind and not for_admin order by created_at desc limit 1;
  se := coalesce(n.title_en, d.label); sb := coalesce(n.title_bn, d.label); be := coalesce(n.body_en, 'This is a preview.'); bb := coalesce(n.body_bn, 'এটি একটি প্রিভিউ।'); lk := coalesce(n.link, '/account');
  select * into o from public.mail_overrides where kind = p_kind;
  ov := found;
  select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = auth.uid();
  if ov then
    se := public._mail_fill(coalesce(nullif(o.subject_en, ''), se), coalesce(nm, 'there'), coalesce(n.title_en, d.label), coalesce(n.body_en, be));
    sb := public._mail_fill(coalesce(nullif(o.subject_bn, ''), sb), coalesce(nm, 'বন্ধু'), coalesce(n.title_bn, d.label), coalesce(n.body_bn, bb));
    be := public._mail_fill(coalesce(nullif(o.body_en, ''), be), coalesce(nm, 'there'), coalesce(n.title_en, d.label), coalesce(n.body_en, be));
    bb := public._mail_fill(coalesce(nullif(o.body_bn, ''), bb), coalesce(nm, 'বন্ধু'), coalesce(n.title_bn, d.label), coalesce(n.body_bn, bb));
  end if;
  k := case d.cat when 'welcome' then 'welcome' when 'orders' then 'order' when 'subscription' then 'sub' else 'company' end;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
  values (auth.uid(), em, '[PREVIEW] ' || left(se, 180), '[প্রিভিউ] ' || left(sb, 180), be, bb, lk, k, 'queued', p_kind);
end $$;

---------------------------------------------------------------- 7. owner functions: send an update to everyone or chosen people
create or replace function public.admin_mail_audiences() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb; a text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach a in array array['all','marketing','founder','investor','reader','other','company_owners','competition','buyers'] loop
    r := r || jsonb_build_object(a, (select count(*) from public._mail_audience(a, null)));
  end loop;
  return r;
end $$;

create or replace function public.admin_mail_find_members(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if q is null or char_length(q) < 2 then return '[]'::jsonb; end if;
  q := '%' || replace(replace(replace(left(q, 60), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select p.id, p.full_name, p.email, p.user_type from public.profiles p
    where p.disabled_at is null and (p.email ilike q or coalesce(p.full_name, '') ilike q) order by p.full_name nulls last limit 15) x), '[]'::jsonb);
end $$;

create or replace function public.admin_mail_send(p_aud text, p_ids uuid[], p_title_en text, p_title_bn text, p_body_en text default null, p_body_bn text default null,
  p_link text default null, p_email boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 2000); bb text := public._txt(p_body_bn, 2000);
  r record; n int; bid uuid; lk text := '/account'; fn text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_aud not in ('all','marketing','founder','investor','reader','other','company_owners','competition','buyers','selected') then raise exception 'Choose who gets this update'; end if;
  if te is null and tb is null then raise exception 'Write a title'; end if;
  if p_link is not null and btrim(p_link) <> '' then
    if btrim(p_link) ~ '^/[A-Za-z0-9/_#?=&.-]{0,150}$' then lk := btrim(p_link); else raise exception 'The link must be a page of this site, like /news or /pr'; end if;
  end if;
  if p_aud = 'selected' and (p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0) then raise exception 'Pick at least one person'; end if;
  if p_aud = 'selected' and array_length(p_ids, 1) > 200 then raise exception 'Pick at most 200 people'; end if;
  select count(*) into n from public._mail_audience(p_aud, p_ids);
  if n = 0 then raise exception 'Nobody matches this group (members need a confirmed address and an enabled account)'; end if;
  if n > 500 then raise exception 'That is % people — more than 500 in one send. Choose a smaller group.', n; end if;
  insert into public.mail_broadcasts (audience, recipients, title_en, title_bn, body_en, body_bn, link, send_email)
  values (p_aud, n, te, tb, be, bb, lk, coalesce(p_email, true)) returning id into bid;
  for r in select * from public._mail_audience(p_aud, p_ids) loop
    fn := nullif(split_part(btrim(coalesce(r.full_name, '')), ' ', 1), '');
    perform public._notify(r.id, false, 'site_update',
      public._mail_fill(coalesce(te, tb), coalesce(fn, 'there'), '', ''), public._mail_fill(coalesce(tb, te), coalesce(fn, 'বন্ধু'), '', ''),
      coalesce(public._mail_fill(coalesce(be, bb), coalesce(fn, 'there'), '', ''), ''), coalesce(public._mail_fill(coalesce(bb, be), coalesce(fn, 'বন্ধু'), '', ''), ''),
      lk, jsonb_build_object('broadcast', bid, 'email', coalesce(p_email, true)));
  end loop;
  return jsonb_build_object('id', bid, 'recipients', n, 'email', coalesce(p_email, true));
end $$;

create or replace function public.admin_mail_broadcasts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select b.id, b.created_at, b.audience, b.recipients, b.title_en, b.title_bn, b.send_email,
      (select count(*) from public.comp_mail_outbox o where o.broadcast_id = b.id and o.status = 'sent') mails_sent,
      (select count(*) from public.comp_mail_outbox o where o.broadcast_id = b.id and o.status in ('queued', 'sending', 'waiting')) mails_waiting,
      (select count(*) from public.comp_mail_outbox o where o.broadcast_id = b.id and o.status in ('failed', 'expired', 'cancelled')) mails_problem
    from public.mail_broadcasts b order by b.created_at desc limit 30) x), '[]'::jsonb);
end $$;

---------------------------------------------------------------- 8. permissions: owner functions are callable by signed-in users but check is_admin() inside
do $$
declare f text;
begin
  foreach f in array array[
    'admin_mail_log(text,text,text,int,int)', 'admin_mail_get(text,uuid)', 'admin_mail_edit(uuid,text,text,text,text)', 'admin_mail_retry(uuid)', 'admin_mail_cancel(uuid)',
    'admin_mail_kinds()', 'admin_mail_kind_set(text,boolean,text,text,text,text)', 'admin_mail_kind_reset(text)', 'admin_mail_test(text)',
    'admin_mail_audiences()', 'admin_mail_find_members(text)', 'admin_mail_send(text,uuid[],text,text,text,text,text,boolean)', 'admin_mail_broadcasts()']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
