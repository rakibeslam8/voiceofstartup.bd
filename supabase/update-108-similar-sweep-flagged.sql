-- update-108: stories that the OLD headline check flagged "similar" (headline score 0.50-0.79, dup_kind = 'similar') stayed in New forever:
-- the auto-publisher never publishes a flagged story, and the 30% sweep only looked at stories with NO flag.
-- Owner rule (16 Dec 2026): move to Duplicates only when the story matches an article at 30% (score >= 0.29 and >= 3 shared rare words); otherwise publish.
-- Now the sweep also re-checks flagged stories (found in the last 72 hours): match -> Duplicates; no match -> the old flag is cleared so auto-publish takes it.
-- Older flagged stories are left alone for a person to decide (they would be stale news if published now).
create or replace function public.news_similar_sweep(p_limit integer default 6)
returns integer
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare r record; f record; n int := 0; lastp timestamptz;
begin
  select coalesce(max(created_at), '-infinity') into lastp from public.posts;
  for r in
    select id, title, draft, dup_kind from public.news_inbox
    where status = 'new' and draft_ready is true and draft is not null
      and (dup_kind is null or (dup_kind = 'similar' and found_at > now() - interval '72 hours'))
      and (sim_checked_at is null or sim_checked_at < lastp)
    order by found_at desc limit p_limit
  loop
    select * into f from public.similar_find(coalesce(r.draft->>'title', r.title, '') || ' ' || coalesce(r.draft->>'excerpt', ''), 4, 0.29, 3);
    if f.post_id is not null then
      update public.news_inbox set status = 'duplicate', dup_kind = 'similar', dup_title = left(coalesce(f.title, ''), 300), dup_post_id = f.post_id, dup_score = f.score,
        prepared_at = coalesce(prepared_at, now()), prep_note = 'Same story as an article you already have (different wording).', sim_checked_at = now() where id = r.id;
      n := n + 1;
    elsif r.dup_kind = 'similar' then
      -- below 30%: not a duplicate, release it for auto-publish
      update public.news_inbox set dup_kind = null, dup_title = null, dup_post_id = null, dup_score = null, sim_checked_at = now() where id = r.id;
    else
      update public.news_inbox set sim_checked_at = now() where id = r.id;
    end if;
  end loop;
  return n;
end $function$;
