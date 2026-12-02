-- 2 Dec 2026 (continues update 53): keep repeats out for ever.
--  1) news_similar_sweep(n): every minute (pg_cron vosb-news-similar) checks up to n ready stories waiting in News inbox "New".
--     A story that is the same event as an article published in the last 4 days (score >= 0.29, >= 3 shared rare words) moves to "Duplicates"
--     (the owner can still move it back). A story is re-checked whenever a new article was published after its last check.
--  2) trigger trg_similar_guard on posts: a safety net for the automatic publisher (service role only): if a story that is the same event
--     slips through (e.g. two outlets in the same minute), it is saved HIDDEN (status draft + similar_of) instead of going live.
--     Articles written / published by the owner or editors in the admin editor are never touched.
alter table public.news_inbox add column if not exists sim_checked_at timestamptz;

create or replace function public.news_similar_sweep(p_limit int default 6) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; f record; n int := 0; lastp timestamptz;
begin
  select coalesce(max(created_at), '-infinity') into lastp from public.posts;
  for r in
    select id, title, draft from public.news_inbox
    where status = 'new' and draft_ready is true and dup_kind is null and draft is not null
      and (sim_checked_at is null or sim_checked_at < lastp)
    order by found_at desc limit p_limit
  loop
    select * into f from public.similar_find(coalesce(r.draft->>'title', r.title, '') || ' ' || coalesce(r.draft->>'excerpt', ''), 4, 0.29, 3);
    if f.post_id is not null then
      update public.news_inbox set status = 'duplicate', dup_kind = 'similar', dup_title = left(coalesce(f.title, ''), 300), dup_post_id = f.post_id, dup_score = f.score,
        prepared_at = coalesce(prepared_at, now()), prep_note = 'Same story as an article you already have (different wording).', sim_checked_at = now() where id = r.id;
      n := n + 1;
    else
      update public.news_inbox set sim_checked_at = now() where id = r.id;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.news_similar_sweep(int) from public, anon, authenticated;
grant execute on function public.news_similar_sweep(int) to service_role;

create or replace function public.trg_similar_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare role_ text; f record; txt text;
begin
  if new.status is distinct from 'published' or coalesce(new.source_url, '') = '' then return new; end if;
  role_ := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb) ->> 'role');
  if role_ is distinct from 'service_role' then return new; end if;
  txt := case when coalesce(new.title_bn, '') <> '' then coalesce(new.title_bn, '') || ' ' || coalesce(new.excerpt_bn, '') else coalesce(new.title_en, '') || ' ' || coalesce(new.excerpt_en, '') end;
  select * into f from public.similar_find(txt, 4, 0.29, 3);
  if f.post_id is not null then
    new.status := 'draft'; new.featured := false; new.similar_of := f.post_id; new.similar_score := f.score; new.similar_at := now();
  end if;
  return new;
end $$;
revoke all on function public.trg_similar_guard() from public, anon, authenticated;
drop trigger if exists trg_similar_guard on public.posts;
create trigger trg_similar_guard before insert on public.posts for each row execute function public.trg_similar_guard();

select cron.schedule('vosb-news-similar', '* * * * *', 'select public.news_similar_sweep(6)');
