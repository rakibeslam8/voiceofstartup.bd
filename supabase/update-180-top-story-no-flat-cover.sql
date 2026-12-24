-- update-180: the automatic top story also skips covers that are mostly flat background (owner 24 Dec 2026 13:51: the big card showed a studio portrait with blank white-grey sides and "looks odd").
-- cover_fit_note holds "flat=NN%" = share of the picture that is plain background; the story the owner liked has 4%, the odd portrait 38%.
-- New rule on top of update-177: flat <= 20% (a missing value counts as 100% = not allowed). All other rules unchanged:
-- real photo, 760 px+ wide, cover score >= 60, headline 25-80 characters, translation finished. Stories starred by an admin/editor are never touched.
create or replace function public.auto_pick_top_story() returns text
language plpgsql security definer set search_path = public as $$
declare
  j int; base int; total int; r int; chosen uuid; wait boolean; c record; best record; out text := ''; loops int := 0;
  ord int[]; topics text[] := array['founder','business','tech','market','international'];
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
    exit when total < base - 1;
    ord := array[base, base + 1, base + 2, base - 1, base + 3];
    chosen := null; wait := false;
    foreach r in array ord loop
      if r > total then wait := true; exit; end if;
      select p.id, p.category, p.image_url, p.cover_fit, p.tr_hold, p.status, p.created_at, p.image_standin, p.cover_w, p.title_bn, p.title_en, p.cover_fit_note into c
        from _seq s join public.posts p on p.id = s.pid where s.rn = r;
      if c.id is null then continue; end if;
      if c.status = 'published' and c.image_url is not null and c.category = any(topics) then
        if c.cover_fit is not null and c.cover_fit >= 60 and not c.tr_hold
           and not coalesce(c.image_standin, false) and coalesce(c.cover_w, 0) >= 760
           and length(coalesce(c.title_bn, c.title_en, '')) between 25 and 80
           and coalesce(nullif(substring(c.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) <= 20 then chosen := c.id; exit;
        elsif (c.cover_fit is null or c.tr_hold) and c.created_at > now() - interval '15 minutes' then wait := true; exit;   -- score / translation still coming
        end if;
      end if;
    end loop;
    if chosen is null and wait then exit; end if;
    if chosen is null then   -- window is complete and nothing was good: best acceptable one
      select p.id, p.cover_fit into best from _seq s join public.posts p on p.id = s.pid
       where s.rn between base - 1 and base + 3 and p.status = 'published' and not p.tr_hold and p.image_url is not null
         and p.category = any(topics) and coalesce(p.cover_fit, 0) >= 60
         and not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 760
         and length(coalesce(p.title_bn, p.title_en, '')) between 25 and 80
         and coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) <= 20
       order by p.cover_fit desc, s.rn limit 1;
      chosen := best.id;
    end if;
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

-- the odd portrait was an automatic pick (no admin hold): take it off the big card so the previous good top story shows again
update public.posts set featured = false where id = '57e0c0ba-0298-4b4d-a564-d4e76b81bfbd' and top_pin_until is null;
