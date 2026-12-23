-- update-148: top story picker no longer takes weak covers.
-- Owner (23 Dec 23:06): the big top-story card showed a small (600 px wide) picture with someone else's text printed on it.
-- The fallback "best acceptable" floor was cover_fit >= 40; it is now 60 (same as the normal rule), so a weak cover can never become the top story.
-- If no article in a block has a good cover, the old top story simply stays.
-- Also: the two newest top stories (both fit 50, 600 px wide) lose the top-story star, so the previous good one (fit 78) shows again.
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
      select p.id, p.category, p.image_url, p.cover_fit, p.tr_hold, p.status, p.created_at into c
        from _seq s join public.posts p on p.id = s.pid where s.rn = r;
      if c.id is null then continue; end if;
      if c.status = 'published' and c.image_url is not null and c.category = any(topics) then
        if c.cover_fit is not null and c.cover_fit >= 60 and not c.tr_hold then chosen := c.id; exit;
        elsif (c.cover_fit is null or c.tr_hold) and c.created_at > now() - interval '15 minutes' then wait := true; exit;   -- score / translation still coming
        end if;
      end if;
    end loop;
    if chosen is null and wait then exit; end if;
    if chosen is null then   -- window is complete and nothing was good: best acceptable one
      select p.id, p.cover_fit into best from _seq s join public.posts p on p.id = s.pid
       where s.rn between base - 1 and base + 3 and p.status = 'published' and not p.tr_hold and p.image_url is not null
         and p.category = any(topics) and coalesce(p.cover_fit, 0) >= 60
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

update public.posts set featured = false
 where featured and status = 'published' and coalesce(cover_fit, 0) < 60
   and slug in ('bangladesh-bank-offers-7-loans-to-rmg-factories-for-two-months-wages', 'bb-sets-up-120m-refinancing-fund-for-cmsme-sector');
