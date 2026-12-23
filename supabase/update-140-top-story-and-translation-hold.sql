-- update-140: (1) auto top story picked by topic + cover fit; (2) auto-published articles stay hidden until BOTH languages are ready.
-- Applied live as migrations "update_140a_..." to "update_140d_...". No secrets here.

-- ---------- columns ----------
alter table public.posts add column if not exists tr_hold boolean not null default false;      -- true = waiting for its translation, not shown to visitors
alter table public.posts add column if not exists cover_fit smallint;                           -- 0-100: how well the cover fits the big top-story box (set by img-crop)
alter table public.posts add column if not exists cover_w int;
alter table public.posts add column if not exists cover_h int;
alter table public.posts add column if not exists cover_fit_note text;

-- visitors never see an article that still waits for its translation
alter policy "Visitors read live posts" on public.posts
  using (status = 'published' and publish_at <= now() and not tr_hold);

-- ---------- release held articles ----------
-- as soon as the text is OK in both languages (or after 3 hours, so a translator outage can never keep news off the site)
create or replace function public.tr_release() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.posts p set tr_hold = false, publish_at = now()
   where p.tr_hold
     and (p.publish_at < now() - interval '3 hours'
          or (btrim(coalesce(p.title_bn, '')) <> '' and btrim(coalesce(p.title_en, '')) <> ''
              and btrim(coalesce(p.body_bn, '')) <> '' and btrim(coalesce(p.body_en, '')) <> ''
              and not public._tr_post_bad(p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en)));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.tr_release() from public, anon, authenticated;
grant execute on function public.tr_release() to service_role;
select cron.schedule('vosb-tr-release', '* * * * *', $$ select public.tr_release(); $$);

-- ---------- img-crop work lists ----------
-- crop list: the three sources that put a banner strip on their pictures (all time) + every other source for the last 2 days (only the fit score is needed)
create or replace function public.img_crop_todo(p_limit int default 3)
returns table (post_id uuid, site text, image_url text)
language sql security definer set search_path = public as $$
  select p.id, n.site, p.image_url
  from public.news_inbox n
  join public.posts p on p.id = n.auto_post_id
  where p.image_url like '%/storage/v1/object/public/post-images/%'
    and (n.site in ('bdnews24.com','thedailystar.net','tbsnews.net') or p.created_at > now() - interval '2 days')
    and not exists (select 1 from public.cover_crop_log l where l.post_id = p.id)
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 3), 10));
$$;
revoke all on function public.img_crop_todo(int) from public, anon, authenticated;
grant execute on function public.img_crop_todo(int) to service_role;

-- fit list: recent auto articles that were already checked for a banner but have no fit score yet
create or replace function public.img_fit_todo(p_limit int default 3)
returns table (post_id uuid, site text, image_url text)
language sql security definer set search_path = public as $$
  select p.id, n.site, p.image_url
  from public.news_inbox n
  join public.posts p on p.id = n.auto_post_id
  where p.cover_fit is null
    and p.image_url like '%/storage/v1/object/public/post-images/%'
    and p.created_at > now() - interval '3 days'
    and exists (select 1 from public.cover_crop_log l where l.post_id = p.id)
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 3), 10));
$$;
revoke all on function public.img_fit_todo(int) from public, anon, authenticated;
grant execute on function public.img_fit_todo(int) to service_role;

-- ---------- top story picker ----------
-- Blocks of 5 auto articles. Block j looks at articles 5j-1 .. 5j+3 (by publish order) and takes the first that is good, in this order:
-- 5j, 5j+1, 5j+2, 5j-1, 5j+3. "Good" = topic is one of: founder, business, tech, market, international; it has a cover; cover_fit >= 60.
-- If none is good, the best one with cover_fit >= 40 (same topics) is taken; if there is none, the old top story stays.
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
         and p.category = any(topics) and coalesce(p.cover_fit, 0) >= 40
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
select cron.schedule('vosb-top-story', '* * * * *', $$ select public.auto_pick_top_story(); $$);
