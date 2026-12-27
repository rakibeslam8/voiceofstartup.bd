-- update-219: page 1 of the e-paper is picked slot by slot, so business / startup / funding stories lead
-- and founder, tech and market stories are mixed in (before: one score, so tech stories could take over).
-- Slot order: 1 lead (pinned story, else business/startup/funding), 2 founder or interview,
-- 3 business/startup/funding, 4 tech, 5 business, 6 market or international. Empty slots are filled by score.
create or replace function public._epaper_front_cands()
 returns table (id uuid, cat text, score numeric, pinned boolean, fund boolean, st boolean)
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select p.id, p.category::text,
         public._epaper_bonus(p)
           + (case p.category when 'funding' then 30 when 'founder' then 26 when 'interview' then 24 when 'tech' then 18 when 'business' then 15 when 'market' then 10 when 'international' then 6 else 0 end)
           - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.6,
         coalesce(p.top_pin_until > now(), false),
         p.title_bn ~* 'বিনিয়োগ|তহবিল|ফান্ড|ভিসি|ইনভেস্ট|অর্থায়ন|ঋণ|ইউনিকর্ন|funding|invest|raise|venture',
         p.title_bn ~* 'স্টার্টআপ|startup|উদ্যোক্তা|এসএমই|ফিনটেক|ই-কমার্স|প্ল্যাটফর্ম|এআই|অ্যাপ'
    from public.posts p
   where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '3 days'
     and p.similar_of is null and coalesce(p.tr_hold, false) = false
     and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
     and p.category in ('business', 'funding', 'tech', 'founder', 'interview', 'market', 'international')
     and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re());
$function$;
revoke all on function public._epaper_front_cands() from public, anon, authenticated;

create or replace function public._epaper_front(p_n integer)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  slots constant text[] := array['lead','founder','bizstart','tech','biz','world'];
  used uuid[] := '{}';
  res jsonb := '[]'::jsonb;
  s text;
  pid uuid;
  k int := 0;
  rec public.posts;
begin
  if p_n is null or p_n <= 0 then return '[]'::jsonb; end if;
  foreach s in array slots loop
    exit when k >= p_n;
    pid := null;
    if s = 'lead' then
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and (c.pinned or (c.cat in ('business','funding') and (c.fund or c.st or c.cat = 'funding')))
        order by c.pinned desc, (c.cat = 'funding' or c.fund) desc, c.score desc limit 1;
    elsif s = 'founder' then
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and c.cat in ('founder','interview') order by c.score desc limit 1;
    elsif s = 'bizstart' then
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and c.cat in ('business','funding') and (c.fund or c.st or c.cat = 'funding') order by c.score desc limit 1;
    elsif s = 'tech' then
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and c.cat = 'tech' order by c.score desc limit 1;
    elsif s = 'biz' then
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and c.cat = 'business' order by c.score desc limit 1;
    else
      select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) and c.cat in ('market','international') order by c.score desc limit 1;
    end if;
    if pid is not null then
      used := used || pid; k := k + 1;
      select * into rec from public.posts where id = pid;
      res := res || jsonb_build_array(case when k between 2 and 4 then public._epaper_item(rec) || '{"q":true}'::jsonb else public._epaper_item(rec) end);
    end if;
  end loop;
  while k < p_n loop
    select c.id into pid from public._epaper_front_cands() c where c.id <> all(used) order by c.score desc limit 1;
    exit when pid is null;
    used := used || pid; k := k + 1;
    select * into rec from public.posts where id = pid;
    res := res || jsonb_build_array(case when k between 2 and 4 then public._epaper_item(rec) || '{"q":true}'::jsonb else public._epaper_item(rec) end);
  end loop;
  return res;
end;
$function$;
revoke all on function public._epaper_front(integer) from public, anon, authenticated;
