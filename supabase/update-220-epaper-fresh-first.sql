-- update-220: every e-paper issue uses stories that were NOT printed in an earlier issue first; stories from earlier issues are used only when there is not enough new news.
-- Order of preference for every slot: tier 0 = not printed before and published in the last 3 days, tier 1 = not printed before but older (up to 60 days), tier 2 = printed in one of the last 14 issues.
-- All helpers are closed to the browser roles (same as before); epaper_build keeps its signature.

create or replace function public._epaper_prev_ids(p_date date)
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct (i ->> 'id')::uuid), '{}'::uuid[])
    from public.epaper_editions e, jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) i
   where e.edition_date < p_date and e.edition_date >= p_date - 14 and i ->> 'id' ~ '^[0-9a-f-]{36}$';
$$;

drop function if exists public._epaper_front(integer);
drop function if exists public._epaper_front_cands();

create or replace function public._epaper_front_cands(p_prev uuid[])
returns table(id uuid, cat text, score numeric, pinned boolean, fund boolean, st boolean, tier int)
language sql stable security definer set search_path = public as $$
  select p.id, p.category::text,
         public._epaper_bonus(p)
           + (case p.category when 'funding' then 30 when 'founder' then 26 when 'interview' then 24 when 'tech' then 18 when 'business' then 15 when 'market' then 10 when 'international' then 6 else 0 end)
           - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.6,
         coalesce(p.top_pin_until > now(), false),
         p.title_bn ~* 'বিনিয়োগ|তহবিল|ফান্ড|ভিসি|ইনভেস্ট|অর্থায়ন|ঋণ|ইউনিকর্ন|funding|invest|raise|venture',
         p.title_bn ~* 'স্টার্টআপ|startup|উদ্যোক্তা|এসএমই|ফিনটেক|ই-কমার্স|প্ল্যাটফর্ম|এআই|অ্যাপ',
         (case when p.id = any (coalesce(p_prev, '{}'::uuid[])) then 2 when p.publish_at < now() - interval '3 days' then 1 else 0 end)
    from public.posts p
   where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '60 days'
     and p.similar_of is null and coalesce(p.tr_hold, false) = false
     and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
     and p.category in ('business', 'funding', 'tech', 'founder', 'interview', 'market', 'international')
     and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re());
$$;

create or replace function public._epaper_front(p_n integer, p_prev uuid[] default '{}')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  slots constant text[] := array['lead','founder','bizstart','tech','biz','world'];
  used uuid[] := '{}'; res jsonb := '[]'::jsonb; s text; pid uuid; k int := 0; rec public.posts;
begin
  if p_n is null or p_n <= 0 then return '[]'::jsonb; end if;
  foreach s in array slots loop
    exit when k >= p_n;
    pid := null;
    if s = 'lead' then
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and (c.pinned or (c.cat in ('business','funding') and (c.fund or c.st or c.cat = 'funding')))
        order by c.tier, c.pinned desc, (c.cat = 'funding' or c.fund) desc, c.score desc limit 1;
    elsif s = 'founder' then
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and c.cat in ('founder','interview') order by c.tier, c.score desc limit 1;
    elsif s = 'bizstart' then
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and c.cat in ('business','funding') and (c.fund or c.st or c.cat = 'funding') order by c.tier, c.score desc limit 1;
    elsif s = 'tech' then
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and c.cat = 'tech' order by c.tier, c.score desc limit 1;
    elsif s = 'biz' then
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and c.cat = 'business' order by c.tier, c.score desc limit 1;
    else
      select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) and c.cat in ('market','international') order by c.tier, c.score desc limit 1;
    end if;
    if pid is not null then
      used := used || pid; k := k + 1;
      select * into rec from public.posts where id = pid;
      res := res || jsonb_build_array(case when k between 2 and 4 then public._epaper_item(rec) || '{"q":true}'::jsonb else public._epaper_item(rec) end);
    end if;
  end loop;
  while k < p_n loop
    select c.id into pid from public._epaper_front_cands(p_prev) c where c.id <> all(used) order by c.tier, c.score desc limit 1;
    exit when pid is null;
    used := used || pid; k := k + 1;
    select * into rec from public.posts where id = pid;
    res := res || jsonb_build_array(case when k between 2 and 4 then public._epaper_item(rec) || '{"q":true}'::jsonb else public._epaper_item(rec) end);
  end loop;
  return res;
end $$;

drop function if exists public._epaper_pick(text[], text, integer, uuid[]);
create or replace function public._epaper_pick(p_cats text[], p_re text, p_n integer, p_used uuid[], p_prev uuid[] default '{}')
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(public._epaper_item(q.p) order by q.rk), '[]'::jsonb)
    from (
      select p, row_number() over (order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))),
                                              (case when p.id = any (coalesce(p_prev, '{}'::uuid[])) then 2 when p.publish_at < now() - interval '36 hours' and public._epaper_bonus(p) = 0 then 1 else 0 end),
                                              (public._epaper_bonus(p) - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.5) desc) rk
        from public.posts p
       where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '60 days'
         and p.similar_of is null and coalesce(p.tr_hold, false) = false
         and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
         and p.category <> 'lifestyle'
         and not (p.id = any (coalesce(p_used, '{}'::uuid[])))
         and ((p_cats is not null and p.category = any (p_cats) and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re()))
              or (p_re is not null and p.category = 'business' and p.title_bn ~* p_re))
       order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))),
                (case when p.id = any (coalesce(p_prev, '{}'::uuid[])) then 2 when p.publish_at < now() - interval '36 hours' and public._epaper_bonus(p) = 0 then 1 else 0 end),
                (public._epaper_bonus(p) - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.5) desc
       limit greatest(p_n, 0)
    ) q;
$$;

-- the page picking itself (used by the daily build and by a one-off rebuild of a live issue)
create or replace function public._epaper_make_pages(p_date date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare used uuid[] := '{}'; prev uuid[] := public._epaper_prev_ids(p_date); pg jsonb := '[]'::jsonb; a jsonb; i int;
  names text[] := array['প্রথম পাতা','ব্যবসা ও অর্থনীতি','স্টার্টআপ ও প্রযুক্তি','ফাউন্ডার স্টোরি ও সাক্ষাৎকার','বাজার ও আন্তর্জাতিক বাণিজ্য','ফান্ডিং ও বিনিয়োগ','সুযোগ, নীতি ও চাকরি','শেষের পাতা · পুঁজিবাজার'];
  pages_arr jsonb[] := array[null,null,null,null,null,null,null,null]::jsonb[];
  re_fund text := 'বিনিয়োগ|তহবিল|ফান্ড|ভিসি|ইনভেস্ট|funding|invest';
  re_start text := 'স্টার্টআপ|startup|এআই|ফিনটেক|অ্যাপ|ই-কমার্স|প্ল্যাটফর্ম';
  re_stock text := 'শেয়ার|পুঁজিবাজার|ডিএসই|সিএসই|বিএসইসি|স্টক|স্ক্রিপ';
begin
  a := public._epaper_front(6, prev);                                                       pages_arr[1] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['funding'], re_fund, 6, used, prev);                       pages_arr[6] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(null, re_stock, 5, used, prev);                                  pages_arr[8] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['tech'], re_start, 6, used, prev);                         pages_arr[3] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['founder','interview'], null, 5, used, prev);              pages_arr[4] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['market','international'], null, 6, used, prev);           pages_arr[5] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['opportunity','events'], null, 6, used, prev);             pages_arr[7] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['business'], null, 6, used, prev);                         pages_arr[2] := a;
  for i in 1..8 loop
    pg := pg || jsonb_build_array(jsonb_build_object('n', i, 'name', names[i], 'items', coalesce(pages_arr[i], '[]'::jsonb)));
  end loop;
  return pg;
end $$;

create or replace function public.epaper_build(p_date date, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare ex record; had boolean; new_id uuid; pg jsonb;
begin
  select * into ex from public.epaper_editions where edition_date = p_date;
  had := found;
  if had and ex.status = 'live' then return jsonb_build_object('skipped', 'live'); end if;
  if had and not p_force then return jsonb_build_object('skipped', 'draft'); end if;
  pg := public._epaper_make_pages(p_date);
  if had then
    update public.epaper_editions set pages = pg, built_at = now(), edited_at = null where id = ex.id;
    return jsonb_build_object('rebuilt', true, 'id', ex.id);
  end if;
  insert into public.epaper_editions (edition_date, pages) values (p_date, pg) returning id into new_id;
  return jsonb_build_object('built', true, 'id', new_id);
end $$;

revoke all on function public._epaper_prev_ids(date), public._epaper_front_cands(uuid[]), public._epaper_front(integer, uuid[]), public._epaper_pick(text[], text, integer, uuid[], uuid[]), public._epaper_make_pages(date), public.epaper_build(date, boolean) from public, anon, authenticated;
