-- update-197: the automatic top story never picks an Opportunities or Lifestyle story
-- (owner 25 Dec: these two topics stay out of the home page top grid and "Latest news"; the home page hides them there).
-- Same rules as update-183 otherwise (new pick after every 5 auto-published articles, best cover of the last 10).
create or replace function public.auto_pick_top_story() returns text
language plpgsql security definer set search_path to 'public' as $function$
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
    exit when total < base + 3;
    select exists (select 1 from _seq s join public.posts p on p.id = s.pid
                    where s.rn between base - 1 and base + 3 and (p.cover_fit is null or p.tr_hold) and p.created_at > now() - interval '15 minutes')
      into wait;
    exit when wait;
    bid := null; btier := null;
    for pass in 1..2 loop
      select p.id, t.tier into bid, btier
        from _seq s join public.posts p on p.id = s.pid
        cross join lateral (select coalesce(nullif(substring(p.cover_fit_note from 'flat=(\d+)%'), '')::int, 100) as flat) f
        cross join lateral (select case
            when p.category = any(topics) and not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 760 and coalesce(p.cover_fit, 0) >= 60 and f.flat <= 20 then 3
            when not coalesce(p.image_standin, false) and coalesce(p.cover_w, 0) >= 700 and coalesce(p.cover_fit, 0) >= 50 and f.flat <= 30 then 2
            else 1 end as tier) t
       where s.rn between (case when pass = 1 then base - 6 else base - 1 end) and base + 3
         and p.status = 'published' and not p.tr_hold and p.image_url is not null
         and p.category not in ('opportunity','lifestyle')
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
end $function$;
revoke all on function public.auto_pick_top_story() from public, anon, authenticated;
