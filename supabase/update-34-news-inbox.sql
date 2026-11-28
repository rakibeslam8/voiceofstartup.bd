-- update-34: News inbox (29 Nov 2026)
-- A scheduled job (edge function `news-collect`, every 30 minutes) reads the news publisher's public sitemaps and saves
-- headline + link + section + time + picture link for every new story in the chosen sections. Nothing is published
-- automatically: the owner / editors review the list in Admin -> News inbox and write their own article from a story.
-- Soft state only (new / used / skipped) - rows are never deleted.

create table if not exists public.news_sources (
  id uuid primary key default gen_random_uuid(),
  site text not null default 'prothomalo.com',
  section text not null,                       -- first part of the story address: business / chakri / lifestyle
  label_bn text, label_en text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (site, section)
);
insert into public.news_sources (site, section, label_bn, label_en) values
  ('prothomalo.com', 'business',  'বাণিজ্য',    'Business'),
  ('prothomalo.com', 'chakri',    'চাকরি',     'Jobs'),
  ('prothomalo.com', 'lifestyle', 'জীবনযাপন', 'Lifestyle')
on conflict (site, section) do nothing;

create table if not exists public.news_inbox (
  id uuid primary key default gen_random_uuid(),
  site text not null default 'prothomalo.com',
  section text not null,
  subsection text,                              -- e.g. economics / bank / industry / recipe
  url text not null unique,
  title text,
  keywords text,
  image_url text,
  image_caption text,
  published_at timestamptz,
  found_at timestamptz not null default now(),
  title_tries int not null default 0,
  status text not null default 'new' check (status in ('new', 'used', 'skipped')),
  handled_by text,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists news_inbox_status_pub on public.news_inbox (status, published_at desc);
create index if not exists news_inbox_section on public.news_inbox (section, published_at desc);
create index if not exists news_inbox_found on public.news_inbox (found_at desc);

create table if not exists public.news_run (
  id int primary key default 1 check (id = 1),
  last_run_at timestamptz,
  last_ok boolean,
  last_note text,
  last_scanned int,
  last_added int
);
insert into public.news_run (id) values (1) on conflict do nothing;

alter table public.news_sources enable row level security;
alter table public.news_inbox enable row level security;
alter table public.news_run enable row level security;
drop policy if exists "Team reads news sources" on public.news_sources;
drop policy if exists "Team reads news inbox" on public.news_inbox;
drop policy if exists "Team reads news run" on public.news_run;
create policy "Team reads news sources" on public.news_sources for select using ((select public.is_editor()));
create policy "Team reads news inbox" on public.news_inbox for select using ((select public.is_editor()));
create policy "Team reads news run" on public.news_run for select using ((select public.is_editor()));
revoke all on public.news_sources, public.news_inbox, public.news_run from anon, authenticated;
grant select on public.news_sources, public.news_inbox, public.news_run to authenticated;

-- owner + editors: mark stories new / used / skipped (never deletes)
create or replace function public.news_inbox_set(p_ids uuid[], p_status text) returns int
language plpgsql security definer set search_path to 'public', 'auth' as $$
declare n int;
begin
  if not public.is_editor() then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'used', 'skipped') then raise exception 'bad status'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 1000 then raise exception 'bad list'; end if;
  update public.news_inbox set status = p_status,
    handled_by = case when p_status = 'new' then null else (select email from auth.users where id = auth.uid()) end,
    handled_at = case when p_status = 'new' then null else now() end
  where id = any (p_ids) and status is distinct from p_status;
  get diagnostics n = row_count;
  return n;
end $$;

-- owner only: switch a section on / off
create or replace function public.news_source_set(p_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.news_sources set active = coalesce(p_active, false) where id = p_id;
end $$;

revoke all on function public.news_inbox_set(uuid[], text), public.news_source_set(uuid, boolean) from public, anon;
grant execute on function public.news_inbox_set(uuid[], text), public.news_source_set(uuid, boolean) to authenticated;

-- shared secret between the schedule and the edge function (same pattern as the weekly digest)
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'news_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'news_cron_secret', 'shared secret between the pg_cron schedule and the news-collect edge function');
  end if;
end $$;
create or replace function public.news_secret_ok(p text) returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'news_cron_secret' and decrypted_secret = p) $$;
revoke all on function public.news_secret_ok(text) from public, anon, authenticated;

-- every 30 minutes
do $$
begin
  perform cron.unschedule('vosb-news-collect') where exists (select 1 from cron.job where jobname = 'vosb-news-collect');
  perform cron.schedule('vosb-news-collect', '*/30 * * * *', $job$
    select net.http_post(
      url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/news-collect',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'news_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 60000);
  $job$);
end $$;

-- the weekly encrypted backup must include the new tables
create or replace function public._backup_table(t text, off integer, lim integer) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare ok text[] := array['posts','post_comments','post_likes','companies','company_private','company_financials','company_valuations','company_investments','company_interests','company_reviews','company_comments','company_documents','company_admin_notes','company_delete_requests','valuation_requests','listing_payments','pr_services','pr_campaigns','pr_coupons','pr_slot_groups','pr_blackouts','pr_bookings','pr_orders','pr_order_private','pr_order_drafts','profiles','subscribers','campaigns','campaign_sends','ads','admin_charges','site_settings','admin_crm','admin_crm_notes','admin_team','admin_audit_log','account_deletions','stats_daily','user_activity_daily','social_accounts','social_posts','social_targets','social_log',
    -- visitors / page views / dashboard numbers and notification data
    'site_visits','site_visitors','post_views','stats_daily_dim','company_view_days','company_view_stats','app_events','notifications','notif_state','push_subscriptions','push_outbox','admin_meta','admin_field_defs',
    -- news inbox
    'news_sources','news_inbox','news_run'];
  r jsonb;
begin
  if not (t = any (ok)) or to_regclass('public.' || t) is null then raise exception 'table not allowed'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I order by 1 offset %s limit %s) x', t, greatest(off, 0), least(greatest(lim, 1), 2000)) into r;
  return r;
end $function$;
