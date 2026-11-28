-- =====================================================================
-- update-30: Social publisher (Facebook Page + Instagram), run from the admin page.
-- Admin writes a post once; a queue + a per-minute job posts it to every ticked account.
--   * Everything is admin-only (RLS + is_admin() inside every function). Nothing is ever deleted (soft delete / skipped).
--   * Access tokens live ONLY in the Supabase vault (never in a table the browser can read, never in the repo).
--   * The edge function `social-publish` is called by pg_cron with a vault secret; `social-connect` is called by the admin.
--   * Starts in TEST MODE (dry_run): the publisher builds the post and records it, but sends nothing to Facebook/Instagram.
-- =====================================================================

-- ---------- tables ----------
create table if not exists public.social_accounts (
  id           uuid primary key default gen_random_uuid(),
  platform     text not null check (platform in ('facebook', 'instagram')),
  label        text not null check (char_length(label) between 1 and 200),
  external_id  text not null check (external_id ~ '^[0-9A-Za-z_.-]{1,64}$'),
  secret_name  text,                                   -- name of the vault secret that holds the token (the token itself is never stored here)
  status       text not null default 'connected' check (status in ('connected', 'error', 'off')),
  last_error   text,
  connected_at timestamptz not null default now(),
  checked_at   timestamptz,
  unique (platform, external_id)
);

create table if not exists public.social_posts (
  id           uuid primary key default gen_random_uuid(),
  title        text not null default '' check (char_length(title) <= 300),
  body         text not null default '' check (char_length(body) <= 5000),
  tags         text[] not null default '{}',
  link_url     text check (link_url is null or (link_url ~ '^https://[^[:space:]]+$' and char_length(link_url) <= 500)),
  media        jsonb not null default '[]'::jsonb,     -- [{url, path, kind: image|video, mime, bytes}]
  kind         text not null default 'text' check (kind in ('text', 'image', 'video')),
  status       text not null default 'draft' check (status in ('draft', 'scheduled', 'posting', 'done', 'partial', 'failed', 'cancelled')),
  scheduled_at timestamptz,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index if not exists social_posts_due_idx on public.social_posts (scheduled_at) where deleted_at is null and status in ('scheduled', 'posting');
create index if not exists social_posts_created_idx on public.social_posts (created_at desc);

create table if not exists public.social_targets (
  id           uuid primary key default gen_random_uuid(),
  post_id      uuid not null references public.social_posts (id),
  account_id   uuid not null references public.social_accounts (id),
  platform     text not null check (platform in ('facebook', 'instagram')),
  text_final   text not null default '' check (char_length(text_final) <= 5000),   -- exactly what will be posted (the admin saw and may have edited it)
  status       text not null default 'queued' check (status in ('queued', 'posting', 'posted', 'failed', 'skipped')),
  stage        text not null default 'start' check (stage in ('start', 'uploading', 'publishing')),   -- 'publishing' = the final call was sent: never auto-retry (could double post)
  attempts     integer not null default 0,
  next_try_at  timestamptz,
  container_id text,                                   -- Instagram container id / Facebook reel video id while processing
  external_id  text,
  permalink    text,
  error        text,
  posted_at    timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (post_id, account_id)
);
create index if not exists social_targets_due_idx on public.social_targets (status, next_try_at);
create index if not exists social_targets_account_idx on public.social_targets (account_id, posted_at desc) where status = 'posted';

create table if not exists public.social_log (
  id     bigserial primary key,
  at     timestamptz not null default now(),
  actor  uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);

-- ---------- row level security: admin can READ; nobody writes directly (all writes go through the functions below) ----------
alter table public.social_accounts enable row level security;
alter table public.social_posts    enable row level security;
alter table public.social_targets  enable row level security;
alter table public.social_log      enable row level security;
revoke all on public.social_accounts, public.social_posts, public.social_targets, public.social_log from anon, authenticated;
revoke all on sequence public.social_log_id_seq from anon, authenticated;
grant select (id, platform, label, external_id, status, last_error, connected_at, checked_at) on public.social_accounts to authenticated;   -- not secret_name
grant select on public.social_posts, public.social_targets, public.social_log to authenticated;
drop policy if exists social_accounts_admin_read on public.social_accounts;
create policy social_accounts_admin_read on public.social_accounts for select to authenticated using (public.is_admin());
drop policy if exists social_posts_admin_read on public.social_posts;
create policy social_posts_admin_read on public.social_posts for select to authenticated using (public.is_admin());
drop policy if exists social_targets_admin_read on public.social_targets;
create policy social_targets_admin_read on public.social_targets for select to authenticated using (public.is_admin());
drop policy if exists social_log_admin_read on public.social_log;
create policy social_log_admin_read on public.social_log for select to authenticated using (public.is_admin());

-- ---------- media bucket: public read of a file (platforms must fetch it), no listing, admin-only upload; JPEG + MP4 only ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('social-media', 'social-media', true, 104857600, array['image/jpeg', 'video/mp4'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "Admin uploads social media" on storage.objects;
create policy "Admin uploads social media" on storage.objects for insert to authenticated
  with check (bucket_id = 'social-media' and public.is_admin());

-- ---------- settings (no secrets here) ----------
create or replace function public._social_cfg() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('dry_run', true, 'graph_version', 'v26.0', 'default_tags', '[]'::jsonb, 'app_id', '')
         || coalesce((select value from public.site_settings where key = 'social_cfg'), '{}'::jsonb) $$;

create or replace function public._social_log(p_action text, p_detail jsonb default '{}'::jsonb) returns void language sql security definer set search_path = public as $$
  insert into public.social_log (actor, action, detail) values (auth.uid(), left(p_action, 80), coalesce(p_detail, '{}'::jsonb)) $$;

-- admin: settings + accounts overview
create or replace function public.admin_social_get() returns jsonb language plpgsql stable security definer set search_path = public, vault as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('cfg', public._social_cfg(),
    'has_secret', exists (select 1 from vault.secrets where name = 'social_app_secret'),
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'platform', platform, 'label', label, 'external_id', external_id, 'status', status, 'last_error', last_error, 'connected_at', connected_at) order by platform, label) from public.social_accounts), '[]'::jsonb));
end $$;

-- admin: save settings. App secret is write-only (stored in the vault, never returned).
create or replace function public.admin_social_set_cfg(p jsonb) returns jsonb language plpgsql security definer set search_path = public, vault as $$
declare c jsonb := public._social_cfg(); v_sec text := nullif(btrim(coalesce(p ->> 'app_secret', '')), ''); v_id uuid; tags text[]; t text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p ? 'dry_run' then
    c := c || jsonb_build_object('dry_run', coalesce((p ->> 'dry_run')::boolean, true));
    if (c ->> 'dry_run')::boolean = false and not exists (select 1 from public.social_accounts where status = 'connected') then
      raise exception 'Connect a Facebook Page first, then switch test mode off.' using errcode = '22023';
    end if;
  end if;
  if p ? 'app_id' then
    if coalesce(p ->> 'app_id', '') !~ '^([0-9]{5,25})?$' then raise exception 'App ID must be only digits.' using errcode = '22023'; end if;
    c := c || jsonb_build_object('app_id', coalesce(p ->> 'app_id', ''));
  end if;
  if p ? 'graph_version' then
    if coalesce(p ->> 'graph_version', '') !~ '^v[0-9]{2}\.[0-9]$' then raise exception 'Graph version looks like v26.0' using errcode = '22023'; end if;
    c := c || jsonb_build_object('graph_version', p ->> 'graph_version');
  end if;
  if p ? 'default_tags' then
    if jsonb_typeof(p -> 'default_tags') <> 'array' or jsonb_array_length(p -> 'default_tags') > 10 then raise exception 'Up to 10 default tags.' using errcode = '22023'; end if;
    tags := '{}';
    for t in select jsonb_array_elements_text(p -> 'default_tags') loop
      if t !~ '^[^[:space:]#<>"''\\]{1,60}$' then raise exception 'A default tag has characters that are not allowed.' using errcode = '22023'; end if;
      tags := tags || t;
    end loop;
    c := c || jsonb_build_object('default_tags', to_jsonb(tags));
  end if;
  if v_sec is not null then
    if v_sec !~ '^[0-9A-Za-z]{20,80}$' then raise exception 'That does not look like an App Secret (letters and numbers only).' using errcode = '22023'; end if;
    select id into v_id from vault.secrets where name = 'social_app_secret';
    if v_id is null then perform vault.create_secret(v_sec, 'social_app_secret', 'Meta app secret for the social publisher');
    else perform vault.update_secret(v_id, v_sec); end if;
  end if;
  insert into public.site_settings (key, value) values ('social_cfg', c) on conflict (key) do update set value = excluded.value;
  perform public._social_log('settings', jsonb_build_object('dry_run', c -> 'dry_run', 'secret_changed', v_sec is not null));
  return jsonb_build_object('cfg', c, 'has_secret', exists (select 1 from vault.secrets where name = 'social_app_secret'));
end $$;

-- admin: switch an account off / on (never deletes it)
create or replace function public.admin_social_account_set(p_id uuid, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.social_accounts set status = case when p_on then 'connected' else 'off' end, last_error = case when p_on then null else last_error end where id = p_id;
  perform public._social_log('account_' || case when p_on then 'on' else 'off' end, jsonb_build_object('id', p_id));
end $$;

-- admin: create / update a post and its per-platform targets.
-- p = {id?, action: draft|schedule|now, title, body, tags[], link_url, media[], scheduled_at, targets:[{account_id, text}]}
create or replace function public.admin_social_save(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_act text := coalesce(p ->> 'action', 'draft');
  v_title text := btrim(coalesce(p ->> 'title', ''));
  v_body text := btrim(coalesce(p ->> 'body', ''));
  v_link text := nullif(btrim(coalesce(p ->> 'link_url', '')), '');
  v_media jsonb := coalesce(p -> 'media', '[]'::jsonb);
  v_tags text[] := '{}'; t text; m jsonb; v_kind text := 'text'; v_at timestamptz; v_status text;
  tg jsonb; acc public.social_accounts; v_txt text; v_n integer := 0; v_ids uuid[] := '{}'; cur public.social_posts;
  pfx constant text := 'https://hpanuojuazdqolgkafqg.supabase.co/storage/v1/object/public/social-media/';
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_act not in ('draft', 'schedule', 'now') then raise exception 'Unknown action.' using errcode = '22023'; end if;
  if char_length(v_title) > 300 or char_length(v_body) > 5000 then raise exception 'Heading max 300 and text max 5000 characters.' using errcode = '22023'; end if;
  if v_link is not null and (v_link !~ '^https://[^[:space:]]+$' or char_length(v_link) > 500) then raise exception 'The link must start with https://' using errcode = '22023'; end if;
  -- media: at most one file (image or video), only from our own bucket
  if jsonb_typeof(v_media) <> 'array' or jsonb_array_length(v_media) > 1 then raise exception 'One picture or one video per post.' using errcode = '22023'; end if;
  for m in select * from jsonb_array_elements(v_media) loop
    if coalesce(m ->> 'url', '') not like pfx || '%' or m ->> 'url' ~ '[[:space:]"''<>]' or char_length(m ->> 'url') > 400 then raise exception 'Media must be uploaded from the admin page.' using errcode = '22023'; end if;
    if coalesce(m ->> 'kind', '') not in ('image', 'video') then raise exception 'Media kind must be image or video.' using errcode = '22023'; end if;
    v_kind := m ->> 'kind';
    v_media := jsonb_build_array(jsonb_build_object('url', m ->> 'url', 'kind', m ->> 'kind', 'mime', left(coalesce(m ->> 'mime', ''), 40), 'bytes', coalesce((m ->> 'bytes')::bigint, 0),
                                                    'w', coalesce((m ->> 'w')::int, 0), 'h', coalesce((m ->> 'h')::int, 0), 'dur', coalesce((m ->> 'dur')::numeric, 0)));
  end loop;
  -- tags
  if jsonb_typeof(coalesce(p -> 'tags', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p -> 'tags', '[]'::jsonb)) > 30 then raise exception 'Up to 30 tags.' using errcode = '22023'; end if;
  for t in select jsonb_array_elements_text(coalesce(p -> 'tags', '[]'::jsonb)) loop
    if t !~ '^[^[:space:]#<>"''\\]{1,60}$' then raise exception 'A tag has characters that are not allowed: %', left(t, 30) using errcode = '22023'; end if;
    v_tags := v_tags || t;
  end loop;
  -- when
  if v_act = 'now' then v_at := now();
  elsif v_act = 'schedule' then
    v_at := nullif(p ->> 'scheduled_at', '')::timestamptz;
    if v_at is null then raise exception 'Choose the date and time.' using errcode = '22023'; end if;
    if v_at < now() - interval '2 minutes' then raise exception 'That time has already passed.' using errcode = '22023'; end if;
    if v_at > now() + interval '1 year' then raise exception 'Choose a date within one year.' using errcode = '22023'; end if;
  else v_at := nullif(p ->> 'scheduled_at', '')::timestamptz; end if;
  if v_act <> 'draft' and v_title = '' and v_body = '' and jsonb_array_length(v_media) = 0 then raise exception 'Write something or add a picture/video first.' using errcode = '22023'; end if;
  if jsonb_typeof(coalesce(p -> 'targets', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p -> 'targets', '[]'::jsonb)) > 6 then raise exception 'Too many accounts selected.' using errcode = '22023'; end if;
  if v_act <> 'draft' and jsonb_array_length(coalesce(p -> 'targets', '[]'::jsonb)) = 0 then raise exception 'Tick at least one account to post to.' using errcode = '22023'; end if;
  v_status := case when v_act = 'draft' then 'draft' else 'scheduled' end;

  -- validate every target before we touch anything
  for tg in select * from jsonb_array_elements(coalesce(p -> 'targets', '[]'::jsonb)) loop
    select * into acc from public.social_accounts where id = nullif(tg ->> 'account_id', '')::uuid;
    if acc.id is null then raise exception 'Unknown account.' using errcode = '22023'; end if;
    if acc.status = 'off' and v_act <> 'draft' then raise exception '% is switched off.', acc.label using errcode = '22023'; end if;
    v_txt := btrim(coalesce(tg ->> 'text', ''));
    if char_length(v_txt) > 5000 then raise exception 'The text for % is too long.', acc.label using errcode = '22023'; end if;
    if acc.platform = 'instagram' then
      if char_length(v_txt) > 2200 then raise exception 'Instagram text can be at most 2,200 characters.' using errcode = '22023'; end if;
      if (select count(*) from regexp_matches(v_txt, '#[^[:space:]#]+', 'g')) > 5 then raise exception 'Instagram allows at most 5 hashtags per post.' using errcode = '22023'; end if;
      if v_act <> 'draft' and v_kind = 'text' then raise exception 'Instagram needs a picture or a video.' using errcode = '22023'; end if;
    end if;
    if v_act <> 'draft' and v_txt = '' and v_kind = 'text' then raise exception 'The text for % is empty.', acc.label using errcode = '22023'; end if;
    if acc.id = any (v_ids) then raise exception 'The same account was chosen twice.' using errcode = '22023'; end if;
    v_ids := v_ids || acc.id;
  end loop;

  if v_id is null then
    insert into public.social_posts (title, body, tags, link_url, media, kind, status, scheduled_at)
    values (v_title, v_body, v_tags, v_link, v_media, v_kind, v_status, v_at) returning id into v_id;
  else
    select * into cur from public.social_posts where id = v_id for update;
    if cur.id is null or cur.deleted_at is not null then raise exception 'Post not found.' using errcode = '22023'; end if;
    if cur.status in ('posting', 'done', 'partial') then raise exception 'This post is already being posted or was posted. Duplicate it to post again.' using errcode = '22023'; end if;
    update public.social_posts set title = v_title, body = v_body, tags = v_tags, link_url = v_link, media = v_media, kind = v_kind, status = v_status, scheduled_at = v_at, updated_at = now() where id = v_id;
    update public.social_targets set status = 'skipped', updated_at = now() where post_id = v_id and status in ('queued', 'failed') and account_id <> all (v_ids);
  end if;

  for tg in select * from jsonb_array_elements(coalesce(p -> 'targets', '[]'::jsonb)) loop
    select * into acc from public.social_accounts where id = (tg ->> 'account_id')::uuid;
    insert into public.social_targets (post_id, account_id, platform, text_final)
    values (v_id, acc.id, acc.platform, btrim(coalesce(tg ->> 'text', '')))
    on conflict (post_id, account_id) do update set text_final = excluded.text_final, status = 'queued', stage = 'start', attempts = 0, next_try_at = null, error = null, container_id = null, updated_at = now();
    v_n := v_n + 1;
  end loop;
  perform public._social_log('save_' || v_act, jsonb_build_object('post', v_id, 'targets', v_n));
  return jsonb_build_object('id', v_id, 'status', v_status);
end $$;

-- admin: cancel a post that has not gone out yet
create or replace function public.admin_social_cancel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.social_posts set status = 'cancelled', updated_at = now() where id = p_id and deleted_at is null and status in ('draft', 'scheduled', 'failed');
  if not found then raise exception 'Only a draft, scheduled or failed post can be cancelled.' using errcode = '22023'; end if;
  update public.social_targets set status = 'skipped', updated_at = now() where post_id = p_id and status in ('queued', 'failed');
  perform public._social_log('cancel', jsonb_build_object('post', p_id));
end $$;

-- admin: try a failed account again
create or replace function public.admin_social_retry(p_target uuid) returns void language plpgsql security definer set search_path = public as $$
declare tt public.social_targets;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into tt from public.social_targets where id = p_target for update;
  if tt.id is null or tt.status <> 'failed' then raise exception 'Only a failed post can be retried.' using errcode = '22023'; end if;
  update public.social_targets set status = 'queued', stage = 'start', attempts = 0, next_try_at = null, error = null, container_id = null, updated_at = now() where id = p_target;
  update public.social_posts set status = 'scheduled', scheduled_at = least(coalesce(scheduled_at, now()), now()), updated_at = now() where id = tt.post_id and deleted_at is null;
  perform public._social_log('retry', jsonb_build_object('target', p_target));
end $$;

-- admin: hide a post from the list (soft delete; it stays in the database and on the platforms)
create or replace function public.admin_social_trash(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.social_posts set deleted_at = now() where id = p_id and deleted_at is null and status <> 'posting';
  if not found then raise exception 'This post cannot be removed right now.' using errcode = '22023'; end if;
  perform public._social_log('trash', jsonb_build_object('post', p_id));
end $$;

revoke all on function public.admin_social_get(), public.admin_social_set_cfg(jsonb), public.admin_social_account_set(uuid, boolean), public.admin_social_save(jsonb),
  public.admin_social_cancel(uuid), public.admin_social_retry(uuid), public.admin_social_trash(uuid) from public, anon;
grant execute on function public.admin_social_get(), public.admin_social_set_cfg(jsonb), public.admin_social_account_set(uuid, boolean), public.admin_social_save(jsonb),
  public.admin_social_cancel(uuid), public.admin_social_retry(uuid), public.admin_social_trash(uuid) to authenticated;
revoke all on function public._social_cfg(), public._social_log(text, jsonb) from public, anon, authenticated;

-- ---------- service-role only: used by the two edge functions ----------
create or replace function public._social_secret_ok(p text) returns boolean language sql stable security definer set search_path = public, vault as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'social_cron_secret' and decrypted_secret = p) $$;

create or replace function public._social_app() returns jsonb language sql stable security definer set search_path = public, vault as $$
  select jsonb_build_object('app_id', public._social_cfg() ->> 'app_id', 'app_secret', (select decrypted_secret from vault.decrypted_secrets where name = 'social_app_secret')) $$;

create or replace function public._social_store_account(p_platform text, p_label text, p_ext text, p_token text) returns uuid language plpgsql security definer set search_path = public, vault as $$
declare v_name text := 'social_tok_' || p_platform || '_' || p_ext; v_sid uuid; v_id uuid;
begin
  if p_platform not in ('facebook', 'instagram') or p_ext !~ '^[0-9A-Za-z_.-]{1,64}$' or coalesce(p_token, '') = '' then raise exception 'bad input'; end if;
  select id into v_sid from vault.secrets where name = v_name;
  if v_sid is null then perform vault.create_secret(p_token, v_name, 'Meta access token for ' || p_platform || ' ' || p_ext);
  else perform vault.update_secret(v_sid, p_token); end if;
  insert into public.social_accounts (platform, label, external_id, secret_name, status, last_error, connected_at, checked_at)
  values (p_platform, left(p_label, 200), p_ext, v_name, 'connected', null, now(), now())
  on conflict (platform, external_id) do update set label = excluded.label, secret_name = excluded.secret_name, status = 'connected', last_error = null, connected_at = now(), checked_at = now()
  returning id into v_id;
  insert into public.social_log (actor, action, detail) values (null, 'connect', jsonb_build_object('platform', p_platform, 'external_id', p_ext));
  return v_id;
end $$;

create or replace function public._social_token(p_account uuid) returns text language sql stable security definer set search_path = public, vault as $$
  select s.decrypted_secret from public.social_accounts a join vault.decrypted_secrets s on s.name = a.secret_name where a.id = p_account and a.status = 'connected' $$;

create or replace function public._social_account_error(p_account uuid, p_msg text) returns void language sql security definer set search_path = public as $$
  update public.social_accounts set status = 'error', last_error = left(p_msg, 300), checked_at = now() where id = p_account $$;

create or replace function public._social_refresh_post(p_post uuid) returns void language plpgsql security definer set search_path = public as $$
declare n_all int; n_posted int; n_failed int; n_open int; s text;
begin
  select count(*) filter (where status <> 'skipped'), count(*) filter (where status = 'posted'), count(*) filter (where status = 'failed'), count(*) filter (where status in ('queued', 'posting'))
    into n_all, n_posted, n_failed, n_open from public.social_targets where post_id = p_post;
  s := case when n_all = 0 then 'cancelled' when n_open > 0 then 'posting' when n_posted = n_all then 'done' when n_posted > 0 then 'partial' else 'failed' end;
  update public.social_posts set status = s, updated_at = now() where id = p_post and status in ('scheduled', 'posting', 'failed', 'partial');
end $$;

-- take up to p_limit targets that are due (a row whose lease ran out is picked up again)
create or replace function public._social_claim_due(p_limit integer default 6) returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  with due as (
    select t.id from public.social_targets t
      join public.social_posts p on p.id = t.post_id
      join public.social_accounts a on a.id = t.account_id
     where p.deleted_at is null and p.status in ('scheduled', 'posting') and p.scheduled_at <= now() and a.status = 'connected'
       and ((t.status = 'queued' and (t.next_try_at is null or t.next_try_at <= now())) or (t.status = 'posting' and t.next_try_at <= now()))
       and (select count(*) from public.social_targets x where x.account_id = t.account_id and x.status = 'posted' and x.posted_at > now() - interval '24 hours') < case a.platform when 'facebook' then 28 else 48 end
     order by p.scheduled_at, t.created_at
     limit greatest(1, least(p_limit, 20)) for update of t skip locked),
  upd as (
    update public.social_targets t set attempts = case when t.status = 'queued' then t.attempts + 1 else t.attempts end, status = 'posting', next_try_at = now() + interval '10 minutes', updated_at = now()
      from due where t.id = due.id
    returning t.id, t.post_id, t.account_id, t.platform, t.text_final, t.stage, t.attempts, t.container_id, t.external_id)
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'post_id', u.post_id, 'account_id', u.account_id, 'platform', u.platform, 'text', u.text_final, 'stage', u.stage, 'attempts', u.attempts,
           'container_id', u.container_id, 'external_id', u.external_id, 'account_ext', a.external_id, 'kind', p.kind, 'media', p.media, 'link_url', p.link_url)), '[]'::jsonb) into r
    from upd u join public.social_posts p on p.id = u.post_id join public.social_accounts a on a.id = u.account_id;
  update public.social_posts set status = 'posting', updated_at = now() where status = 'scheduled' and id in (select (e ->> 'post_id')::uuid from jsonb_array_elements(r) e);
  return r;
end $$;

-- the publisher reports back through this (one function so every state change is validated)
create or replace function public._social_target_update(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare tt public.social_targets; v_state text := p ->> 'state';   -- posted | wait | retry | failed
begin
  select * into tt from public.social_targets where id = p_id for update;
  if tt.id is null then return; end if;
  if v_state = 'posted' then
    update public.social_targets set status = 'posted', external_id = left(p ->> 'external_id', 120), permalink = left(p ->> 'permalink', 400), error = null, posted_at = now(), next_try_at = null, updated_at = now() where id = p_id;
  elsif v_state = 'wait' then   -- still processing on the platform: come back soon
    update public.social_targets set status = 'posting', stage = coalesce(nullif(p ->> 'stage', ''), stage), container_id = coalesce(p ->> 'container_id', container_id),
      next_try_at = now() + make_interval(secs => greatest(20, least(coalesce((p ->> 'after')::int, 60), 600))), updated_at = now() where id = p_id;
  elsif v_state = 'retry' then
    update public.social_targets set status = 'queued', stage = coalesce(nullif(p ->> 'stage', ''), stage), container_id = coalesce(p ->> 'container_id', container_id), error = left(p ->> 'error', 300),
      next_try_at = now() + make_interval(mins => least(60, (tt.attempts * tt.attempts) * 2)), updated_at = now() where id = p_id;
  else
    update public.social_targets set status = 'failed', error = left(coalesce(p ->> 'error', 'Failed'), 300), next_try_at = null, updated_at = now() where id = p_id;
  end if;
  perform public._social_refresh_post(tt.post_id);
end $$;

revoke all on function public._social_secret_ok(text), public._social_app(), public._social_store_account(text, text, text, text), public._social_token(uuid),
  public._social_account_error(uuid, text), public._social_refresh_post(uuid), public._social_claim_due(integer), public._social_target_update(uuid, jsonb) from public, anon, authenticated;
grant execute on function public._social_secret_ok(text), public._social_app(), public._social_store_account(text, text, text, text), public._social_token(uuid),
  public._social_account_error(uuid, text), public._social_refresh_post(uuid), public._social_claim_due(integer), public._social_target_update(uuid, jsonb) to service_role;
grant execute on function public._social_cfg() to service_role;

-- ---------- the per-minute job ----------
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'social_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'social_cron_secret', 'shared secret between pg_cron and the social-publish edge function');
  end if;
end $$;

create or replace function public.social_tick() returns void language plpgsql security definer set search_path = public as $$
declare sec text;
begin
  if not exists (select 1 from public.social_targets t join public.social_posts p on p.id = t.post_id
                  where p.deleted_at is null and p.status in ('scheduled', 'posting') and p.scheduled_at <= now()
                    and ((t.status = 'queued' and (t.next_try_at is null or t.next_try_at <= now())) or (t.status = 'posting' and t.next_try_at <= now()))) then return; end if;
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'social_cron_secret';
  if sec is null then return; end if;
  perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/social-publish',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
end $$;
revoke all on function public.social_tick() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'vosb-social') then perform cron.schedule('vosb-social', '* * * * *', 'select public.social_tick()'); end if;
end $$;
