-- update-183: the top story still changes after EVERY 5 auto-published articles, but the choice is wider:
-- the best cover of the last 10 stories (the new 5 + the 5 before them), never a story that was already picked or starred.
-- (owner 24 Dec 2026 15:26: "whatever you think will pick them perfect")
-- Why: a block of only 5 stories often has no good cover. Looking at the 5 before as well gives twice the choice.
-- Rules kept from update-182: three tiers (strict / decent / best available), quality = cover score - flat-background % + width bonus,
-- headline ignored, admin/editor-starred stories never touched, every block gets a pick.
-- New: a story that is already featured (an earlier auto pick or an admin star) is not picked again; if all 10 are already featured, the new 5 are used as before.
-- Ties go to the newer story.
create or replace function public.auto_pick_top_story() returns text
language plpgsql security definer set search_path = public as $$
declare
  j int; base int; total int; chosen uuid; wait boolean; bid uuid; btier int; out text := ''; loops int := 0; pass int;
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
    bid := null; btier := null;
    for pass in 1..2 loop
      -- pass 1: last 10 stories, not yet featured; pass 2 (only if nothing found): the new 5, even if featured
      select p.id, t.tier into bid, btier
        from _seq s join public.posts p on p.id = s.pid
        cross join lateral (select coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) as flat) f
        cross join lateral (select case
            when p.category = any(topics) and not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 760 and coalesce(p.cover_fit, 0) >= 60 and f.flat <= 20 then 3
            when not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 700 and coalesce(p.cover_fit, 0) >= 50 and f.flat <= 30 then 2
            else 1 end as tier) t
       where s.rn between (case when pass = 1 then base - 6 else base - 1 end) and base + 3
         and p.status = 'published' and not p.tr_hold and p.image_url is not null
         and (pass = 2 or not coalesce(p.featured, false))
       order by t.tier desc, not coalesce(p.image_standin, false) desc, (coalesce(p.cover_fit, 0) - f.flat + least(coalesce(p.cover_w, 0), 1000) / 50.0) desc, s.rn desc
       limit 1;
      exit when bid is not null;
    end loop;
    chosen := bid;
    if chosen is not null then
      update public.posts set featured = true where id = chosen;
      out := out || 'block ' || j || ' -> ' || chosen || ' (tier ' || btier || '); ';
    else
      out := out || 'block ' || j || ' -> no published story with a picture, old top story stays; ';
    end if;
    update public.news_run set auto_feat_n = j where id = 1;
  end loop;
  return nullif(out, '');
end $$;
revoke all on function public.auto_pick_top_story() from public, anon, authenticated;
grant execute on function public.auto_pick_top_story() to service_role;
