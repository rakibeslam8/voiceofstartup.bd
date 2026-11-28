-- update-35: News inbox -> ready-to-publish drafts + duplicate check (29 Nov 2026)
-- A background function (`news-prepare`, every minute, one story at a time) reads each new story page with the SAME extractor as
-- "Import from a link" and stores the prepared draft (title, summary, cover, text, picture links, source link) in news_inbox.draft.
-- "Review & publish" in Admin opens the article editor already filled in. Nothing is saved to `posts` or published until a person does it.
-- It also compares every story with the articles already on the site: same source link -> moved to "Duplicates" automatically;
-- (almost) same headline -> "Duplicates"; similar headline -> stays in New with a warning that links to the existing article.

alter table public.news_inbox
  add column if not exists draft jsonb,
  add column if not exists prepared_at timestamptz,
  add column if not exists prep_tries int not null default 0,
  add column if not exists prep_note text,
  add column if not exists dup_kind text,
  add column if not exists dup_title text,
  add column if not exists dup_post_id uuid,
  add column if not exists dup_score numeric;

alter table public.news_inbox drop constraint if exists news_inbox_status_check;
alter table public.news_inbox add constraint news_inbox_status_check check (status in ('new', 'used', 'skipped', 'duplicate'));
alter table public.news_inbox drop constraint if exists news_inbox_dup_kind_check;
alter table public.news_inbox add constraint news_inbox_dup_kind_check check (dup_kind is null or dup_kind in ('same_link', 'similar'));

-- cheap flag for the list (the draft itself is big and is only read when a story is opened)
alter table public.news_inbox add column if not exists draft_ready boolean generated always as (draft is not null) stored;
create index if not exists news_inbox_prep on public.news_inbox (found_at desc) where prepared_at is null;

-- move a story to any of the four states
create or replace function public.news_inbox_set(p_ids uuid[], p_status text) returns int
language plpgsql security definer set search_path to 'public', 'auth' as $$
declare n int;
begin
  if not public.is_editor() then raise exception 'not allowed'; end if;
  if p_status not in ('new', 'used', 'skipped', 'duplicate') then raise exception 'bad status'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 1000 then raise exception 'bad list'; end if;
  update public.news_inbox set status = p_status,
    handled_by = case when p_status = 'new' then null else (select email from auth.users where id = auth.uid()) end,
    handled_at = case when p_status = 'new' then null else now() end
  where id = any (p_ids) and status is distinct from p_status;
  get diagnostics n = row_count;
  return n;
end $$;

-- every minute: prepare one draft (same secret as the collector)
do $$
begin
  perform cron.unschedule('vosb-news-prepare') where exists (select 1 from cron.job where jobname = 'vosb-news-prepare');
  perform cron.schedule('vosb-news-prepare', '* * * * *', $job$
    select net.http_post(
      url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/news-prepare',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'news_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 60000);
  $job$);
end $$;

-- daily tidy-up (03:10 Dhaka): the stored draft text of stories nobody used is dropped after 4 days (the story row stays; it can be prepared again on demand);
-- drafts of used stories after 30 days. Keeps the database and the weekly backup small. Nothing is deleted.
do $$
begin
  perform cron.unschedule('vosb-news-tidy') where exists (select 1 from cron.job where jobname = 'vosb-news-tidy');
  perform cron.schedule('vosb-news-tidy', '10 21 * * *', $job$
    update public.news_inbox set draft = null
     where draft is not null and ((status <> 'used' and found_at < now() - interval '4 days') or found_at < now() - interval '30 days');
  $job$);
end $$;
