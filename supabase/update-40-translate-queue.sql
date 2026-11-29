-- Update 40 — translation worker for auto-published articles (29 Nov 2026)
-- Auto-published articles are saved at once in their own language. A small worker (GitHub Actions, tools/translate_worker.mjs) asks the edge
-- function `translate-queue` for articles that still lack a language, translates them with the SAME translator code as the editor
-- (js/translate.js: Google web translator, MyMemory as second choice) from a clean address, checks the result and saves it.
-- No paid API and no API key. The worker proves itself with the shared token `translate_token` (vault; shown to the owner in Admin → News inbox).
-- NEW TABLE translate_runs -> already on the backup list (see end of file).

alter table public.posts add column if not exists tr_tries integer not null default 0;     -- failed translation attempts for this article
alter table public.posts add column if not exists tr_note text;                              -- why the last attempt failed
alter table public.posts add column if not exists tr_at timestamptz;                         -- when the worker last touched it

create table if not exists public.translate_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz not null default now(),
  worker text,
  engine text,
  done integer not null default 0,
  failed integer not null default 0,
  note text
);
alter table public.translate_runs enable row level security;
revoke all on public.translate_runs from public, anon, authenticated;

-- the shared token (random, created once)
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'translate_token', 'Shared token of the GitHub translation worker')
 where not exists (select 1 from vault.secrets where name = 'translate_token');

create or replace function public.translate_token_ok(p text) returns boolean language sql stable security definer set search_path = public, vault as $$
  select coalesce(p, '') <> '' and exists (select 1 from vault.decrypted_secrets where name = 'translate_token' and decrypted_secret = p) $$;
revoke all on function public.translate_token_ok(text) from public, anon, authenticated;

-- is this text in the wrong language for the field? (English field with Bangla letters, Bangla field without)
create or replace function public._tr_wrong(tgt text, t text) returns boolean language sql immutable as $$
  select case when btrim(coalesce(t, '')) = '' then true
              when tgt = 'en' then length(regexp_replace(t, '[^ঀ-৿]', '', 'g')) >= 12
              else length(regexp_replace(t, '[^A-Za-z]', '', 'g')) >= 12 and length(regexp_replace(t, '[^ঀ-৿]', '', 'g')) < 0.2 * length(regexp_replace(t, '[^A-Za-zঀ-৿]', '', 'g')) end $$;
revoke all on function public._tr_wrong(text, text) from public, anon, authenticated;

-- auto-published articles that still miss a language (newest first)
create or replace function public.translate_pending(n integer default 3, include_failed boolean default false) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select p.id, p.slug, p.status, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en, p.image_alt_bn, p.image_alt_en, p.image_alt, p.tr_tries
      from public.posts p
     where p.status = 'published' and exists (select 1 from public.news_inbox i where i.auto_post_id = p.id)
       and (include_failed or p.tr_tries < 6)
       and ((btrim(coalesce(p.title_bn, '')) <> '' and public._tr_wrong('en', p.title_en))
         or (btrim(coalesce(p.body_bn, '')) <> '' and public._tr_wrong('en', p.body_en))
         or (btrim(coalesce(p.excerpt_bn, '')) <> '' and public._tr_wrong('en', p.excerpt_en))
         or (btrim(coalesce(p.title_en, '')) <> '' and public._tr_wrong('bn', p.title_bn))
         or (btrim(coalesce(p.body_en, '')) <> '' and public._tr_wrong('bn', p.body_bn)))
     order by p.publish_at desc limit greatest(1, least(coalesce(n, 3), 50))) x), '[]'::jsonb);
end $$;
revoke all on function public.translate_pending(integer, boolean) from public, anon, authenticated;

-- admin: how the translation is doing
create or replace function public.admin_translate_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare pend integer; bad integer; last_run record; tot integer;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_array_length(public.translate_pending(50, true)) into tot;
  select jsonb_array_length(public.translate_pending(50, false)) into pend;
  bad := greatest(0, tot - pend);
  select * into last_run from public.translate_runs order by id desc limit 1;
  return jsonb_build_object('waiting', pend, 'failed', bad, 'capped', tot >= 50,
    'last_run_at', last_run.finished_at, 'last_done', last_run.done, 'last_failed', last_run.failed, 'last_engine', last_run.engine, 'last_note', last_run.note,
    'last_work_at', (select max(finished_at) from public.translate_runs where done > 0 or failed > 0),
    'auto_total', (select count(*) from public.news_inbox where auto_post_id is not null),
    'token_set', exists (select 1 from vault.secrets where name = 'translate_token'));
end $$;

-- admin (owner only): the token to paste into GitHub (Settings → Secrets → Actions → TRANSLATE_TOKEN)
create or replace function public.admin_translate_token() returns text language plpgsql security definer set search_path = public, vault as $$
declare t text;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) <> 'rakib@voiceofstartup.bd' or not public.is_admin() then raise exception 'owner only' using errcode = '42501'; end if;
  select decrypted_secret into t from vault.decrypted_secrets where name = 'translate_token';
  return t;
end $$;

-- admin: let the worker try the failed ones again
create or replace function public.admin_translate_retry() returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.posts set tr_tries = 0, tr_note = null where tr_tries > 0;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.admin_translate_status(), public.admin_translate_token(), public.admin_translate_retry() from public, anon;
grant execute on function public.admin_translate_status(), public.admin_translate_token(), public.admin_translate_retry() to authenticated;

-- backup: translate_runs added to the whitelist (also in supabase/functions/backup-export/index.ts TABLES)
create or replace function public._backup_table(t text, off integer, lim integer) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ok text[] := array['posts','post_comments','post_likes','companies','company_private','company_financials','company_valuations','company_investments','company_interests','company_reviews','company_comments','company_documents','company_admin_notes','company_delete_requests','valuation_requests','listing_payments','pr_services','pr_campaigns','pr_coupons','pr_slot_groups','pr_blackouts','pr_bookings','pr_orders','pr_order_private','pr_order_drafts','profiles','subscribers','campaigns','campaign_sends','ads','admin_charges','site_settings','admin_crm','admin_crm_notes','admin_team','admin_audit_log','account_deletions','stats_daily','user_activity_daily','social_accounts','social_posts','social_targets','social_log',
    'site_visits','site_visitors','post_views','stats_daily_dim','company_view_days','company_view_stats','app_events','notifications','notif_state','push_subscriptions','push_outbox','admin_meta','admin_field_defs',
    'news_sources','news_inbox','news_run','push_slot_state','translate_runs'];
  r jsonb;
begin
  if not (t = any (ok)) or to_regclass('public.' || t) is null then raise exception 'table not allowed'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I order by 1 offset %s limit %s) x', t, greatest(off, 0), least(greatest(lim, 1), 2000)) into r;
  return r;
end $$;
