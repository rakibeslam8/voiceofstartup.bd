-- 32: Admin tools — follow-up notes (CRM), change log, editor role, global search, "Today" counts, weekly summary data.
-- Everything here is admin-only (is_admin) except the editor role, which can only write articles and upload article pictures.
-- Nothing is hard-deleted; the change log is append-only.

-- ---------- 1. follow-up status + notes (customers, unsubmitted forms, any person) ----------
create table if not exists public.admin_crm (
  subject_key text primary key check (char_length(subject_key) between 3 and 120),   -- auth user id, or "e:<email>" when there is no account
  name text,
  status text not null default 'new' check (status in ('new','contacted','follow_up','won','lost')),
  next_follow_up date,
  last_reminded_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.admin_crm_notes (
  id uuid primary key default gen_random_uuid(),
  subject_key text not null check (char_length(subject_key) between 3 and 120),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  created_by text,
  deleted_at timestamptz
);
create index if not exists admin_crm_notes_key on public.admin_crm_notes (subject_key, created_at desc);
create index if not exists admin_crm_follow on public.admin_crm (next_follow_up) where next_follow_up is not null;
alter table public.admin_crm enable row level security;
alter table public.admin_crm_notes enable row level security;
drop policy if exists "Admin reads crm" on public.admin_crm;
create policy "Admin reads crm" on public.admin_crm for select to authenticated using (public.is_admin());
drop policy if exists "Admin reads crm notes" on public.admin_crm_notes;
create policy "Admin reads crm notes" on public.admin_crm_notes for select to authenticated using (public.is_admin());
revoke all on public.admin_crm, public.admin_crm_notes from anon;
revoke insert, update, delete on public.admin_crm, public.admin_crm_notes from authenticated;

create or replace function public.admin_crm_set(p_key text, p jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare st text := nullif(p ->> 'status', ''); nf date; hasnf boolean := p ? 'next_follow_up'; rem boolean := coalesce((p ->> 'reminded')::boolean, false);
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_key is null or char_length(p_key) not between 3 and 120 then raise exception 'bad key'; end if;
  if st is not null and st not in ('new','contacted','follow_up','won','lost') then raise exception 'bad status'; end if;
  if hasnf then nf := nullif(p ->> 'next_follow_up', '')::date; end if;
  insert into public.admin_crm as c (subject_key, name, status, next_follow_up, last_reminded_at)
  values (p_key, left(nullif(p ->> 'name', ''), 120), coalesce(st, 'new'), nf, case when rem then now() end)
  on conflict (subject_key) do update set
    status = coalesce(st, c.status),
    next_follow_up = case when hasnf then nf else c.next_follow_up end,
    name = coalesce(left(nullif(p ->> 'name', ''), 120), c.name),
    last_reminded_at = case when rem then now() else c.last_reminded_at end,
    updated_at = now();
end $$;
create or replace function public.admin_crm_note_add(p_key text, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_key is null or char_length(p_key) not between 3 and 120 or char_length(btrim(coalesce(p_body, ''))) < 1 then raise exception 'bad note'; end if;
  insert into public.admin_crm_notes (subject_key, body, created_by) values (p_key, left(btrim(p_body), 1000), auth.jwt() ->> 'email') returning id into nid;
  insert into public.admin_crm (subject_key) values (p_key) on conflict (subject_key) do update set updated_at = now();
  return nid;
end $$;
create or replace function public.admin_crm_note_del(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.admin_crm_notes set deleted_at = now() where id = p_id;
end $$;

-- ---------- 2. editor role (can write articles + article pictures only) ----------
create table if not exists public.admin_team (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  role text not null default 'editor' check (role = 'editor'),
  active boolean not null default true,
  added_at timestamptz not null default now(),
  added_by text
);
alter table public.admin_team enable row level security;
drop policy if exists "Admin reads team" on public.admin_team;
create policy "Admin reads team" on public.admin_team for select to authenticated using (public.is_admin());
revoke all on public.admin_team from anon;
revoke insert, update, delete on public.admin_team from authenticated;

create or replace function public.is_editor()
returns boolean language sql stable security definer set search_path = public, auth as $$
  select public.is_admin() or exists (select 1 from public.admin_team t where t.user_id = auth.uid() and t.active and t.role = 'editor');
$$;
create or replace function public.my_admin_role()
returns text language sql stable security definer set search_path = public, auth as $$
  select case when public.is_admin() then 'owner' when exists (select 1 from public.admin_team t where t.user_id = auth.uid() and t.active) then 'editor' end;
$$;
create or replace function public.admin_team_add(p_email text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare u auth.users;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into u from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if not found then raise exception 'No account with that e-mail. Ask them to sign up on the website first.'; end if;
  if lower(u.email) = 'rakib@voiceofstartup.bd' then raise exception 'That is the owner account.'; end if;
  insert into public.admin_team (user_id, email, added_by) values (u.id, u.email, auth.jwt() ->> 'email')
  on conflict (user_id) do update set active = true, email = excluded.email;
end $$;
create or replace function public.admin_team_remove(p_uid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.admin_team set active = false where user_id = p_uid;
end $$;

-- editors may read / create / edit articles and upload article pictures; deleting stays owner-only
alter policy "Admin reads all posts" on public.posts using (public.is_editor());
alter policy "Admin inserts posts" on public.posts with check (public.is_editor());
alter policy "Admin updates posts" on public.posts using (public.is_editor()) with check (public.is_editor());
alter policy "Admin uploads post images" on storage.objects with check (bucket_id = 'post-images' and public.is_editor());
alter policy "Admin updates post images" on storage.objects using (bucket_id = 'post-images' and public.is_editor()) with check (bucket_id = 'post-images' and public.is_editor());

-- ---------- 3. change log (append-only) ----------
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  table_name text not null,
  row_id text,
  label text,
  action text not null check (action in ('insert','update','delete')),
  changes jsonb
);
create index if not exists admin_audit_at on public.admin_audit_log (at desc);
create index if not exists admin_audit_table on public.admin_audit_log (table_name, at desc);
alter table public.admin_audit_log enable row level security;
drop policy if exists "Admin reads audit" on public.admin_audit_log;
create policy "Admin reads audit" on public.admin_audit_log for select to authenticated using (public.is_admin());
revoke all on public.admin_audit_log from anon;
revoke insert, update, delete on public.admin_audit_log from authenticated;

create or replace function public._audit() returns trigger language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; k text; ch jsonb := '{}'::jsonb; rid text; lab text;
  skip text[] := array['updated_at','views','shares','i18n_stale','i18n_extra','push_sent_at','last_seen_at','auto_translated_bn','auto_translated_en','interest_count','rating_avg','rating_count'];
  big text[] := array['body_bn','body_en','excerpt_bn','excerpt_en','description','description_bn','description_en','brief','content','team','social','highlights','highlights_bn','highlights_en','business_model','business_model_bn','business_model_en','use_of_funds','use_of_funds_bn','use_of_funds_en','sources','value'];
begin
  if not public.is_editor() then return null; end if;
  if tg_op = 'DELETE' then o := to_jsonb(old); elsif tg_op = 'INSERT' then n := to_jsonb(new); else o := to_jsonb(old); n := to_jsonb(new); end if;
  rid := coalesce(n ->> 'id', o ->> 'id', n ->> 'key', o ->> 'key', n ->> 'subject_key', o ->> 'subject_key', n ->> 'user_id', o ->> 'user_id');
  lab := left(coalesce(n ->> 'title_en', o ->> 'title_en', n ->> 'order_no', o ->> 'order_no', n ->> 'invoice_no', o ->> 'invoice_no', n ->> 'name', o ->> 'name', n ->> 'code', o ->> 'code', n ->> 'email', o ->> 'email', n ->> 'key', o ->> 'key', n ->> 'title', o ->> 'title', rid), 120);
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      continue when k = any (skip);
      if n -> k is distinct from o -> k then
        if k = any (big) then ch := ch || jsonb_build_object(k, 'changed');
        else ch := ch || jsonb_build_object(k, jsonb_build_array(left(coalesce(o ->> k, ''), 120), left(coalesce(n ->> k, ''), 120))); end if;
      end if;
    end loop;
    if ch = '{}'::jsonb then return null; end if;
  end if;
  insert into public.admin_audit_log (actor_id, actor_email, table_name, row_id, label, action, changes)
  values (auth.uid(), auth.jwt() ->> 'email', tg_table_name, rid, lab, lower(tg_op), nullif(ch, '{}'::jsonb));
  return null;
end $$;
revoke all on function public._audit() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['posts','pr_orders','pr_services','pr_coupons','pr_campaigns','pr_slot_groups','pr_blackouts','companies','listing_payments','company_valuations','company_investments','company_interests','valuation_requests','company_delete_requests','ads','admin_charges','site_settings','post_comments','company_reviews','company_comments','admin_crm','admin_crm_notes','admin_team','pr_order_drafts'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists audit_%I on public.%I', t, t);
      execute format('create trigger audit_%I after insert or update or delete on public.%I for each row execute function public._audit()', t, t);
    end if;
  end loop;
end $$;

-- ---------- 4. global search ----------
create or replace function public.admin_search(p_q text)
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare q text := btrim(coalesce(p_q, '')); l text; r jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if char_length(q) < 2 then return '{}'::jsonb; end if;
  l := '%' || replace(replace(replace(left(q, 60), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  r := jsonb_build_object(
    'posts', coalesce((select jsonb_agg(x) from (select id, coalesce(nullif(title_en, ''), title_bn) as title, status, publish_at from public.posts where title_en ilike l or title_bn ilike l or slug ilike l or source ilike l order by publish_at desc limit 8) x), '[]'),
    'companies', coalesce((select jsonb_agg(x) from (select id, name, status, category from public.companies where deleted_at is null and (name ilike l or slug ilike l or tagline ilike l) order by name limit 8) x), '[]'),
    'people', coalesce((select jsonb_agg(x) from (select id, full_name, email, phone from public.profiles where full_name ilike l or email ilike l or phone ilike l or organization ilike l order by created_at desc limit 8) x), '[]'),
    'orders', coalesce((select jsonb_agg(x) from (select id, order_no, service_name_en as service, status, pay_status, amount, brief ->> 'brand' as brand, brief ->> 'name' as name from public.pr_orders where deleted_at is null and (order_no ilike l or user_email ilike l or trx_id ilike l or sender_msisdn ilike l or brief::text ilike l) order by created_at desc limit 8) x), '[]'),
    'payments', coalesce((select jsonb_agg(x) from (select id, invoice_no, amount, status, trx_id, user_email from public.listing_payments where invoice_no ilike l or trx_id ilike l or user_email ilike l or sender_msisdn ilike l order by created_at desc limit 8) x), '[]'),
    'drafts', coalesce((select jsonb_agg(x) from (select id, service_name_en as service, brief ->> 'brand' as brand, brief ->> 'name' as name from public.pr_order_drafts where submitted_at is null and deleted_at is null and (user_email ilike l or brief::text ilike l) order by updated_at desc limit 8) x), '[]'),
    'subscribers', coalesce((select jsonb_agg(x) from (select id, email, status from public.subscribers where email ilike l order by created_at desc limit 8) x), '[]'));
  return r;
end $$;

-- ---------- 5. Today: everything waiting for the admin ----------
create or replace function public.admin_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  r := jsonb_build_object(
    'pr_payments', (select count(*) from public.pr_orders where deleted_at is null and pay_status = 'pending'),
    'listing_payments', (select count(*) from public.listing_payments where status = 'pending'),
    'quotes', (select count(*) from public.pr_orders where deleted_at is null and kind = 'quote' and amount is null and status = 'new'),
    'new_orders', (select count(*) from public.pr_orders where deleted_at is null and status = 'new' and not (kind = 'quote' and amount is null) and pay_status <> 'pending'),
    'unpaid_orders', (select count(*) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected') and created_at < now() - interval '1 day'),
    'unpaid_amount', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected')), 0),
    'drafts', (select count(*) from public.pr_order_drafts where submitted_at is null and deleted_at is null and updated_at > now() - interval '30 days'),
    'applications', (select count(*) from public.companies where deleted_at is null and status in ('submitted','in_review')),
    'company_drafts', (select count(*) from public.companies where deleted_at is null and status = 'draft' and updated_at > now() - interval '30 days'),
    'valuations', (select count(*) from public.valuation_requests where status = 'pending'),
    'delete_requests', (select count(*) from public.company_delete_requests where status = 'pending'),
    'investor_new', (select count(*) from public.company_interests where status = 'new'),
    'deals', (select count(*) from public.company_investments where status in ('proposed','confirmed')),
    'followups_due', (select count(*) from public.admin_crm where next_follow_up is not null and next_follow_up <= d and status not in ('won','lost')),
    'today', d);
  r := r || jsonb_build_object('followups', coalesce((select jsonb_agg(x) from (select c.subject_key, coalesce(c.name, p.full_name, p.email, c.subject_key) as name, c.status, c.next_follow_up from public.admin_crm c left join public.profiles p on p.id::text = c.subject_key where c.next_follow_up is not null and c.next_follow_up <= d and c.status not in ('won','lost') order by c.next_follow_up limit 12) x), '[]'));
  return r;
end $$;

-- ---------- 6. weekly summary data (used by the admin page and the weekly e-mail) ----------
create or replace function public._digest_data(p_days int default 7)
returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare n int := greatest(1, least(90, coalesce(p_days, 7))); since timestamptz := now() - make_interval(days => greatest(1, least(90, coalesce(p_days, 7)))); d0 date := (now() at time zone 'Asia/Dhaka')::date - greatest(1, least(90, coalesce(p_days, 7)));
begin
  return jsonb_build_object(
    'days', n,
    'new_members', (select count(*) from auth.users where created_at >= since),
    'new_subscribers', (select count(*) from public.subscribers where created_at >= since and status = 'active'),
    'page_views', coalesce((select sum(views) from public.stats_daily where day > d0), 0),
    'visitors', coalesce((select sum(visitors) from public.stats_daily where day > d0), 0),
    'articles_published', (select count(*) from public.posts where status = 'published' and publish_at >= since and publish_at <= now()),
    'pr_orders', (select count(*) from public.pr_orders where deleted_at is null and created_at >= since),
    'pr_revenue', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind <> 'free' and pay_status = 'verified' and paid_at >= since), 0),
    'listing_revenue', coalesce((select sum(amount) from public.listing_payments where status = 'verified' and verified_at >= since), 0),
    'company_applications', (select count(*) from public.companies where deleted_at is null and status in ('submitted','in_review','published') and created_at >= since),
    'investor_interests', (select count(*) from public.company_interests where created_at >= since),
    'waiting_payments', (select count(*) from public.pr_orders where deleted_at is null and pay_status = 'pending') + (select count(*) from public.listing_payments where status = 'pending'),
    'unpaid_amount', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected')), 0),
    'drafts', (select count(*) from public.pr_order_drafts where submitted_at is null and deleted_at is null),
    'followups_due', (select count(*) from public.admin_crm where next_follow_up is not null and next_follow_up <= (now() at time zone 'Asia/Dhaka')::date and status not in ('won','lost')));
end $$;
create or replace function public.admin_digest(p_days int default 7)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return public._digest_data(p_days);
end $$;

-- ---------- who can call what ----------
revoke all on function public.admin_crm_set(text, jsonb), public.admin_crm_note_add(text, text), public.admin_crm_note_del(uuid), public.admin_team_add(text), public.admin_team_remove(uuid),
  public.admin_search(text), public.admin_today(), public.admin_digest(int), public._digest_data(int), public.is_editor(), public.my_admin_role() from public, anon;
grant execute on function public.admin_crm_set(text, jsonb), public.admin_crm_note_add(text, text), public.admin_crm_note_del(uuid), public.admin_team_add(text), public.admin_team_remove(uuid),
  public.admin_search(text), public.admin_today(), public.admin_digest(int), public.is_editor(), public.my_admin_role() to authenticated;
revoke all on function public._digest_data(int) from authenticated;

-- ---------- 7. weekly summary e-mail schedule (Sunday 08:00 Dhaka) — calls the admin-digest edge function ----------
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'digest_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'digest_cron_secret', 'shared secret between the weekly pg_cron schedule and the admin-digest edge function');
  end if;
end $$;
create or replace function public.digest_secret_ok(p text) returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'digest_cron_secret' and decrypted_secret = p) $$;
revoke all on function public.digest_secret_ok(text) from public, anon, authenticated;
do $$
begin
  perform cron.unschedule('vosb-weekly-digest') where exists (select 1 from cron.job where jobname = 'vosb-weekly-digest');
  perform cron.schedule('vosb-weekly-digest', '0 2 * * 0', $job$
    select net.http_post(
      url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/admin-digest',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'digest_cron_secret')),
      body := '{}'::jsonb);
  $job$);
end $$;
