-- update-37: News inbox AUTO-PUBLISH switch (29 Nov 2026)
-- The owner can switch "Auto-publish" on in Admin -> News inbox. While it is on, the edge function `news-autopublish` (pg_cron, every minute,
-- ONE story per run) publishes ready drafts as normal articles: pictures copied into our storage, other language translated, topic from the draft,
-- source link kept. Only stories FOUND AFTER the switch was turned on are published (the waiting backlog is never touched), duplicates and
-- "similar" stories are skipped (left in New for a person), and a daily limit applies. Nothing is ever deleted. Switching it off stops it at once.
-- The setting lives in the existing single-row table news_run (already in the weekly backup).

alter table public.news_run
  add column if not exists auto_publish boolean not null default false,
  add column if not exists auto_since timestamptz,
  add column if not exists auto_max_per_day int not null default 40,
  add column if not exists auto_changed_by text,
  add column if not exists auto_changed_at timestamptz,
  add column if not exists auto_last_at timestamptz,
  add column if not exists auto_last_note text;
alter table public.news_run drop constraint if exists news_run_auto_max_check;
alter table public.news_run add constraint news_run_auto_max_check check (auto_max_per_day between 1 and 300);

alter table public.news_inbox
  add column if not exists auto_tries int not null default 0,
  add column if not exists auto_note text,
  add column if not exists auto_post_id uuid,
  add column if not exists auto_at timestamptz;
create index if not exists news_inbox_auto_at on public.news_inbox (auto_at) where auto_at is not null;

-- owner only: switch on / off, optional daily limit
create or replace function public.news_auto_set(p_on boolean, p_max int default null) returns jsonb
language plpgsql security definer set search_path to 'public', 'auth' as $$
declare r public.news_run;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_max is not null and (p_max < 1 or p_max > 300) then raise exception 'daily limit must be between 1 and 300'; end if;
  update public.news_run set
    auto_since = case when p_on and not auto_publish then now() else auto_since end,
    auto_publish = p_on,
    auto_max_per_day = coalesce(p_max, auto_max_per_day),
    auto_changed_by = (select email from auth.users where id = auth.uid()),
    auto_changed_at = now()
  where id = 1 returning * into r;
  return jsonb_build_object('auto_publish', r.auto_publish, 'auto_since', r.auto_since, 'auto_max_per_day', r.auto_max_per_day);
end $$;
revoke all on function public.news_auto_set(boolean, int) from public, anon;
grant execute on function public.news_auto_set(boolean, int) to authenticated;

-- every minute: wake the publisher only when the switch is on AND a story is waiting (same secret as the collector)
do $$
begin
  perform cron.unschedule('vosb-news-autopublish') where exists (select 1 from cron.job where jobname = 'vosb-news-autopublish');
  perform cron.schedule('vosb-news-autopublish', '* * * * *', $job$
    select net.http_post(
      url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/news-autopublish',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'news_cron_secret')),
      body := '{}'::jsonb, timeout_milliseconds := 120000)
    where exists (select 1 from public.news_run r where r.id = 1 and r.auto_publish and r.auto_since is not null
                    and exists (select 1 from public.news_inbox i where i.status = 'new' and i.draft is not null and i.dup_kind is null
                                  and i.auto_tries < 3 and i.found_at >= r.auto_since));
  $job$);
end $$;
