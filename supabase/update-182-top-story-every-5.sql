-- update-182: the top story ALWAYS changes after every 5 auto-published articles, and it is always the best cover available
-- (owner 24 Dec 2026 15:21: "and must update every 5 articles").
-- update-181 left the old top story when no cover in a block of 5 was good enough. Now every block gets a pick, in three tiers (best tier wins, then the best cover inside the tier):
--   tier 3 (strict, as before): topic story, real photo, 760 px+, cover score >= 60, flat background <= 20%
--   tier 2 (decent):            real photo, 700 px+, cover score >= 50, flat background <= 30%
--   tier 1 (best available):    any published story of the block with a picture (stand-in covers last)
-- Inside a tier the best cover quality wins: quality = cover score - flat-background % + picture width bonus (width up to 1000 px, 1 point per 50 px); then the earlier story. A portrait with blank sides can no longer win just because its score is high. Headline does not matter.
-- The block is judged when all 5 stories have arrived and none younger than 15 minutes is still waiting for its cover score/translation.
-- Stories starred by an admin/editor are never touched.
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
    select p.id, t.tier into best
      from _seq s join public.posts p on p.id = s.pid
      cross join lateral (select coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) as flat) f
      cross join lateral (select case
          when p.category = any(topics) and not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 760 and coalesce(p.cover_fit, 0) >= 60 and f.flat <= 20 then 3
          when not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 700 and coalesce(p.cover_fit, 0) >= 50 and f.flat <= 30 then 2
          else 1 end as tier) t
     where s.rn between base - 1 and base + 3 and p.status = 'published' and not p.tr_hold and p.image_url is not null
     order by t.tier desc, not coalesce(p.image_standin, false) desc, (coalesce(p.cover_fit, 0) - f.flat + least(coalesce(p.cover_w, 0), 1000) / 50.0) desc, s.rn
     limit 1;
    chosen := best.id;
    if chosen is not null then
      update public.posts set featured = true where id = chosen;
      out := out || 'block ' || j || ' -> ' || chosen || ' (tier ' || best.tier || '); ';
    else
      out := out || 'block ' || j || ' -> no published story with a picture, old top story stays; ';
    end if;
    update public.news_run set auto_feat_n = j where id = 1;
  end loop;
  return nullif(out, '');
end $$;
revoke all on function public.auto_pick_top_story() from public, anon, authenticated;
grant execute on function public.auto_pick_top_story() to service_role;
