-- update-181: the automatic top story is chosen by COVER IMAGE quality only (owner 24 Dec 2026 15:18: "always choose top story specially better cover image, not focus on title/heading").
-- 1) The headline-length rule of update-177 is removed (the headline no longer decides anything).
-- 2) In every block of 5 auto-published stories the BEST cover wins (before: the first acceptable one in a fixed order):
--    highest cover score, then least flat background, then widest picture, then the earlier story.
-- Cover requirements stay: published, topic story, real photo (no stand-in), 760 px+ wide, cover score >= 60, flat background <= 20%, translation finished.
-- The block is judged when all 5 stories have arrived and none is still waiting for its cover score/translation (a story younger than 15 minutes can hold it back, as before).
-- If no cover in the block is good enough, the old top story stays. Stories starred by an admin/editor are never touched.
create or replace function public.auto_pick_top_story() returns text
language plpgsql security definer set search_path = public as $$
declare
  j int; base int; total int; chosen uuid; wait boolean; best record; out text := ''; loops int := 0;
  topics text[] := array['founder','business','tech','market','international'];
begin
  if not pg_try_advisory_xact_lock(4242140) then return 'busy'; end if;
  create temp table if not exists _seq (rn int, pid uuid) on commit drop;
  truncate _seq;
  insert into _seq select row_number() over (order by i.auto_at, i.id)::int, i.auto_post_id from public.news_inbox i where i.auto_post_id is not null;
  select count(*) into total from _seq;
  loop
    loops := loops + 1; exit when loops > 20;
    select auto_feat_n + 1 into j from public.news_run where id = 1;
    base := 5 * j;
    exit when total < base + 3;                      -- the block (base-1 .. base+3) is not complete yet
    select exists (select 1 from _seq s join public.posts p on p.id = s.pid
                    where s.rn between base - 1 and base + 3 and (p.cover_fit is null or p.tr_hold) and p.created_at > now() - interval '15 minutes')
      into wait;                                     -- a story is still waiting for its cover score / translation
    exit when wait;
    select p.id into best from _seq s join public.posts p on p.id = s.pid
     where s.rn between base - 1 and base + 3 and p.status = 'published' and not p.tr_hold and p.image_url is not null
       and p.category = any(topics) and coalesce(p.cover_fit, 0) >= 60
       and not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 760
       and coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) <= 20
     order by p.cover_fit desc, coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100), p.cover_w desc, s.rn
     limit 1;
    chosen := best.id;
    if chosen is not null then
      update public.posts set featured = true where id = chosen;
      out := out || 'block ' || j || ' -> ' || chosen || '; ';
    else
      out := out || 'block ' || j || ' -> no good cover, old top story stays; ';
    end if;
    update public.news_run set auto_feat_n = j where id = 1;
  end loop;
  return nullif(out, '');
end $$;
revoke all on function public.auto_pick_top_story() from public, anon, authenticated;
grant execute on function public.auto_pick_top_story() to service_role;
