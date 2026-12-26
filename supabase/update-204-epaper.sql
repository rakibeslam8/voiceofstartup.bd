-- update-204: ই-পেপার (daily digital edition). Owner decisions 26 Dec 2026: one morning issue, 8 topic pages, 30 days free archive (older: signed-in members),
--             both our own stories and short credited summaries, built from the stories already on the site. Free: only tables + SQL functions + one cron job.
--
-- Tables
--   epaper_editions  one row per day: status draft/live, the 8 pages as JSON (a frozen snapshot of title / short text / source / time / cover link), optional editorial written by a person.
--                    RLS on, NO policies, NO grants: nothing reads or writes it from the browser directly. Everything goes through the functions below.
-- Public functions (anon + signed-in):   epaper_get(date) · epaper_list()      (rate limited; issues older than 30 days need a signed-in member)
-- Admin functions (owner only, is_admin()): admin_epaper_overview · admin_epaper_get · admin_epaper_save · admin_epaper_build · admin_epaper_live · admin_epaper_unlive · admin_epaper_search
-- Closed helpers:                          _epaper_item · _epaper_tech_re · _epaper_pick · _epaper_front · _epaper_clean · _epaper_go_live · epaper_build · epaper_tick
-- Cron: epaper_tick() every 5 minutes. From 06:00 Dhaka it builds today's draft (once); from 06:30 it puts an untouched draft live (unless the owner pressed "hold").

create table if not exists public.epaper_editions (
  id           uuid primary key default gen_random_uuid(),
  edition_date date not null unique,
  issue_no     integer,
  status       text not null default 'draft' check (status in ('draft', 'live')),
  hold         boolean not null default false,
  pages        jsonb not null default '[]'::jsonb,
  editorial    jsonb,
  built_at     timestamptz not null default now(),
  edited_at    timestamptz,
  live_at      timestamptz
);
alter table public.epaper_editions enable row level security;
revoke all on public.epaper_editions from public, anon, authenticated;
create index if not exists epaper_editions_live_idx on public.epaper_editions (edition_date desc) where status = 'live';

-- (Final state as applied: update_204, 204b = business-tech filter for the tech page, 204c = page order + guides left out of the founder page.)

-- ---------------------------------------------------------------- helpers (closed)
CREATE OR REPLACE FUNCTION public._epaper_item(p posts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select jsonb_strip_nulls(jsonb_build_object(
    'id',   p.id,
    'slug', p.slug,
    'cat',  p.category,
    't',    left(btrim(regexp_replace(p.title_bn, '[\r\n]+', ' ', 'g')), 220),
    'x',    left(btrim(regexp_replace(regexp_replace(coalesce(p.excerpt_bn, ''), '[\r\n]+', ' ', 'g'), '[*_`#>]+', '', 'g')), 420),
    's',    left(coalesce(nullif(btrim(p.source), ''), 'VOSB'), 60),
    'at',   p.publish_at,
    'img',  case when p.image_url ~ '^https://' and length(p.image_url) <= 600 and not coalesce(p.image_standin, false) then p.image_url end
  ));
$function$;

CREATE OR REPLACE FUNCTION public._epaper_tech_re()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select 'এআই|কৃত্রিম বুদ্ধি|সাইবার|হ্যাক|ডিজিটাল|অ্যাপ|ফিনটেক|স্টার্টআপ|প্রযুক্তি|সফটওয়্যার|ডেটা|তথ্য ফাঁস|গুগল|মেটা|ওপেনএআই|অ্যাপল|মাইক্রোসফট|টেসলা|হোয়াটসঅ্যাপ|ফেসবুক|ইন্টারনেট|ব্রডব্যান্ড|মোবাইল|ই-কমার্স|ডেলিভারি|প্ল্যাটফর্ম|পেমেন্ট|বিকাশ|নগদ|ক্রিপ্টো|ব্লকচেইন|চিপ|সেমিকন্ডাক্টর|ব্যাটারি|রোবট|এনক্রিপশন|ড্রোন|ক্লাউড|অনলাইন|startup|AI'::text
$function$;

CREATE OR REPLACE FUNCTION public._epaper_pick(p_cats text[], p_re text, p_n integer, p_used uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(public._epaper_item(q.p) order by q.rk), '[]'::jsonb)
    from (
      select p, row_number() over (order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))), (p.publish_at < now() - interval '36 hours'), p.publish_at desc) rk
        from public.posts p
       where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '60 days'
         and p.similar_of is null and coalesce(p.tr_hold, false) = false
         and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
         and p.category <> 'lifestyle'
         and not (p.id = any (coalesce(p_used, '{}'::uuid[])))
         and ((p_cats is not null and p.category = any (p_cats) and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re()))
              or (p_re is not null and p.category = 'business' and p.title_bn ~* p_re))
       order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))), (p.publish_at < now() - interval '36 hours'), p.publish_at desc
       limit greatest(p_n, 0)
    ) q;
$function$;

CREATE OR REPLACE FUNCTION public._epaper_front(p_n integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with c as (
    select p,
      (case when p.top_pin_until > now() then 100 else 0 end) + (case when p.featured then 40 else 0 end)
      + (case p.category when 'funding' then 30 when 'founder' then 26 when 'interview' then 24 when 'tech' then 18 when 'business' then 15 when 'market' then 10 when 'international' then 6 else 0 end)
      - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.6 as score
      from public.posts p
     where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '3 days'
       and p.similar_of is null and coalesce(p.tr_hold, false) = false
       and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
       and p.category in ('business', 'funding', 'tech', 'founder', 'interview', 'market', 'international')
       and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re())
  ), r as (
    select p, score, row_number() over (partition by (p).category order by score desc) as cr from c
  ), t as (
    select p, row_number() over (order by score desc) as rk from r where cr <= 2 or (p).category = 'funding' order by score desc limit greatest(p_n, 0)
  )
  select coalesce(jsonb_agg(
           case when t.rk between 2 and 4 then public._epaper_item(t.p) || '{"q":true}'::jsonb else public._epaper_item(t.p) end
           order by t.rk), '[]'::jsonb)
    from t;
$function$;

CREATE OR REPLACE FUNCTION public._epaper_ids(p_items jsonb)
 RETURNS uuid[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg((e ->> 'id')::uuid), '{}'::uuid[]) from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) e where e ->> 'id' ~ '^[0-9a-f-]{36}$'
$function$;

CREATE OR REPLACE FUNCTION public._epaper_clean(p_pages jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare out jsonb := '[]'::jsonb; pg jsonb; it jsonb; items jsonb; n int := 0; m int; at_t timestamptz;
begin
  if p_pages is null or jsonb_typeof(p_pages) <> 'array' then raise exception 'pages must be a list' using errcode = '22023'; end if;
  if jsonb_array_length(p_pages) > 8 then raise exception 'at most 8 pages' using errcode = '22023'; end if;
  for pg in select * from jsonb_array_elements(p_pages) loop
    if jsonb_typeof(pg) <> 'object' then raise exception 'bad page' using errcode = '22023'; end if;
    n := n + 1; items := '[]'::jsonb; m := 0;
    if jsonb_typeof(coalesce(pg -> 'items', '[]'::jsonb)) <> 'array' then raise exception 'bad items' using errcode = '22023'; end if;
    if jsonb_array_length(coalesce(pg -> 'items', '[]'::jsonb)) > 30 then raise exception 'at most 30 stories on a page' using errcode = '22023'; end if;
    for it in select * from jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) loop
      if jsonb_typeof(it) <> 'object' then raise exception 'bad story' using errcode = '22023'; end if;
      if coalesce(btrim(it ->> 't'), '') = '' then raise exception 'a story needs a headline' using errcode = '22023'; end if;
      begin at_t := (it ->> 'at')::timestamptz; exception when others then at_t := null; end;
      items := items || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
        'id',   case when it ->> 'id' ~ '^[0-9a-f-]{36}$' then it ->> 'id' end,
        'slug', case when it ->> 'slug' ~ '^[A-Za-z0-9_-]{1,200}$' then it ->> 'slug' end,
        'cat',  case when it ->> 'cat' in ('business','tech','market','international','founder','opportunity','events','funding','guide','interview','editorial') then it ->> 'cat' end,
        't',    left(btrim(it ->> 't'), 220),
        'x',    left(btrim(coalesce(it ->> 'x', '')), 420),
        's',    left(btrim(coalesce(it ->> 's', 'VOSB')), 60),
        'at',   at_t,
        'img',  case when it ->> 'img' ~ '^https://' and length(it ->> 'img') <= 600 and it ->> 'img' !~ '[\s"<>]' then it ->> 'img' end,
        'q',    case when it ->> 'q' = 'true' then true end,
        'sz',   case when it ->> 'sz' in ('L','M','S','B') then it ->> 'sz' end
      )));
      m := m + 1;
    end loop;
    out := out || jsonb_build_array(jsonb_build_object('n', n, 'name', left(coalesce(nullif(btrim(pg ->> 'name'), ''), 'পাতা ' || n), 60), 'items', items));
  end loop;
  return out;
end $function$;

CREATE OR REPLACE FUNCTION public._epaper_go_live(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.epaper_editions
     set status = 'live', live_at = coalesce(live_at, now()),
         issue_no = coalesce(issue_no, (select coalesce(max(issue_no), 0) + 1 from public.epaper_editions))
   where id = p_id;
  return found;
end $function$;

CREATE OR REPLACE FUNCTION public.epaper_build(p_date date, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ex record; had boolean; new_id uuid; used uuid[] := '{}'; pg jsonb := '[]'::jsonb; a jsonb; i int; names text[] := array['প্রথম পাতা','ব্যবসা ও অর্থনীতি','স্টার্টআপ ও প্রযুক্তি','ফাউন্ডার স্টোরি ও সাক্ষাৎকার','বাজার ও আন্তর্জাতিক বাণিজ্য','ফান্ডিং ও বিনিয়োগ','সুযোগ, নীতি ও চাকরি','শেষের পাতা · পুঁজিবাজার'];
  pages_arr jsonb[] := array[null,null,null,null,null,null,null,null]::jsonb[];
  re_fund text := 'বিনিয়োগ|তহবিল|ফান্ড|ভিসি|ইনভেস্ট|funding|invest';
  re_start text := 'স্টার্টআপ|startup|এআই|ফিনটেক|অ্যাপ|ই-কমার্স|প্ল্যাটফর্ম';
  re_stock text := 'শেয়ার|পুঁজিবাজার|ডিএসই|সিএসই|বিএসইসি|স্টক|স্ক্রিপ';
begin
  select * into ex from public.epaper_editions where edition_date = p_date;
  had := found;
  if had and ex.status = 'live' then return jsonb_build_object('skipped', 'live'); end if;
  if had and not p_force then return jsonb_build_object('skipped', 'draft'); end if;

  a := public._epaper_front(6);           pages_arr[1] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['funding'], re_fund, 9, used);                          pages_arr[6] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(null, re_stock, 7, used);                                     pages_arr[8] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['tech'], re_start, 11, used);                           pages_arr[3] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['founder','interview'], null, 8, used);                 pages_arr[4] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['market','international'], null, 10, used);             pages_arr[5] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['opportunity','events'], null, 10, used);               pages_arr[7] := a; used := used || public._epaper_ids(a);
  a := public._epaper_pick(array['business'], null, 12, used);                           pages_arr[2] := a;

  for i in 1..8 loop
    pg := pg || jsonb_build_array(jsonb_build_object('n', i, 'name', names[i], 'items', coalesce(pages_arr[i], '[]'::jsonb)));
  end loop;

  if had then
    update public.epaper_editions set pages = pg, built_at = now(), edited_at = null where id = ex.id;
    return jsonb_build_object('rebuilt', true, 'id', ex.id);
  end if;
  insert into public.epaper_editions (edition_date, pages) values (p_date, pg) returning id into new_id;
  return jsonb_build_object('built', true, 'id', new_id);
end $function$;

CREATE OR REPLACE FUNCTION public.epaper_tick()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time; e record; r jsonb := '{}'::jsonb;
begin
  if t >= time '06:00' and not exists (select 1 from public.epaper_editions where edition_date = d) then
    r := r || jsonb_build_object('build', public.epaper_build(d, false));
  end if;
  if t >= time '06:30' then
    for e in select id from public.epaper_editions where edition_date = d and status = 'draft' and not hold loop
      perform public._epaper_go_live(e.id); r := r || jsonb_build_object('live', e.id);
    end loop;
  end if;
  return r;
end $function$;

revoke all on function public._epaper_item(public.posts), public._epaper_pick(text[], text, int, uuid[]), public._epaper_tech_re(), public._epaper_front(int), public._epaper_ids(jsonb),
  public._epaper_clean(jsonb), public._epaper_go_live(uuid), public.epaper_build(date, boolean), public.epaper_tick() from public, anon, authenticated;


-- ---------------------------------------------------------------- public reading
CREATE OR REPLACE FUNCTION public.epaper_get(p_date date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; prev_d date; next_d date;
begin
  if not public.rl_hit('epaper_get', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return jsonb_build_object('none', true); end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return jsonb_build_object('none', true, 'date', d); end if;
  select max(edition_date) into prev_d from public.epaper_editions where status = 'live' and edition_date < d;
  select min(edition_date) into next_d from public.epaper_editions where status = 'live' and edition_date > d and edition_date <= today;
  if e.edition_date < today - 30 and auth.uid() is null then
    return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', true, 'prev', prev_d, 'next', next_d);
  end if;
  return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', false, 'pages', e.pages, 'editorial', e.editorial, 'prev', prev_d, 'next', next_d);
end $function$;

CREATE OR REPLACE FUNCTION public.epaper_list()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare today date := (now() at time zone 'Asia/Dhaka')::date; guest boolean := auth.uid() is null;
begin
  if not public.rl_hit('epaper_list', 60, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('d', edition_date, 'n', issue_no, 'lock', guest and edition_date < today - 30) order by edition_date desc)
                     from (select edition_date, issue_no from public.epaper_editions where status = 'live' and edition_date <= today order by edition_date desc limit 800) x), '[]'::jsonb);
end $function$;

revoke all on function public.epaper_get(date), public.epaper_list() from public;
grant execute on function public.epaper_get(date), public.epaper_list() to anon, authenticated;

-- ---------------------------------------------------------------- owner desk
CREATE OR REPLACE FUNCTION public.admin_epaper_overview()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (now() at time zone 'Asia/Dhaka')::date,
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'd', edition_date, 'n', issue_no, 'status', status, 'hold', hold, 'built_at', built_at, 'live_at', live_at, 'edited_at', edited_at,
                        'stories', (select coalesce(sum(jsonb_array_length(pg -> 'items')), 0) from jsonb_array_elements(pages) pg)) order by edition_date desc)
                        from (select * from public.epaper_editions order by edition_date desc limit 40) x), '[]'::jsonb));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_get(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare e record;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into e from public.epaper_editions where id = p_id;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
  return jsonb_build_object('id', e.id, 'date', e.edition_date, 'issue_no', e.issue_no, 'status', e.status, 'hold', e.hold, 'pages', e.pages, 'editorial', e.editorial,
                            'next_issue', coalesce(e.issue_no, (select coalesce(max(issue_no), 0) + 1 from public.epaper_editions)));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_save(p_id uuid, p_pages jsonb, p_editorial jsonb DEFAULT NULL::jsonb, p_hold boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare ed jsonb := null;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_editorial is not null and jsonb_typeof(p_editorial) = 'object' and coalesce(btrim(p_editorial ->> 'title'), '') <> '' and coalesce(btrim(p_editorial ->> 'body'), '') <> '' then
    ed := jsonb_build_object('title', left(btrim(p_editorial ->> 'title'), 200), 'body', left(btrim(p_editorial ->> 'body'), 4000), 'author', left(btrim(coalesce(p_editorial ->> 'author', 'VOSB Team')), 80));
  end if;
  update public.epaper_editions set pages = public._epaper_clean(p_pages), editorial = ed, hold = coalesce(p_hold, false), edited_at = now() where id = p_id;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_build(p_date date DEFAULT NULL::date, p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare d date := coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date);
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if d > (now() at time zone 'Asia/Dhaka')::date or d < (now() at time zone 'Asia/Dhaka')::date - 400 then raise exception 'Choose a date from the last year up to today' using errcode = '22023'; end if;
  return public.epaper_build(d, coalesce(p_force, false));
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_live(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not public._epaper_go_live(p_id) then raise exception 'Edition not found' using errcode = 'P0002'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_unlive(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.epaper_editions set status = 'draft', hold = true where id = p_id;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_epaper_search(p_q text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text := regexp_replace(coalesce(p_q, ''), '[^\p{L}\p{N} ]', ' ', 'g');
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  t := left(btrim(t), 60);
  if length(t) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public._epaper_item(q.p) order by q.at desc) from (
            select p, p.publish_at as at from public.posts p
             where p.status = 'published' and p.publish_at <= now() and p.title_bn is not null and p.title_bn ilike '%' || t || '%'
             order by p.publish_at desc limit 15) q), '[]'::jsonb);
end $function$;

revoke all on function public.admin_epaper_overview(), public.admin_epaper_get(uuid), public.admin_epaper_save(uuid, jsonb, jsonb, boolean), public.admin_epaper_build(date, boolean),
  public.admin_epaper_live(uuid), public.admin_epaper_unlive(uuid), public.admin_epaper_search(text) from public, anon;
grant execute on function public.admin_epaper_overview(), public.admin_epaper_get(uuid), public.admin_epaper_save(uuid, jsonb, jsonb, boolean), public.admin_epaper_build(date, boolean),
  public.admin_epaper_live(uuid), public.admin_epaper_unlive(uuid), public.admin_epaper_search(text) to authenticated;

-- cron
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'epaper_tick') then
    perform cron.schedule('epaper_tick', '*/5 * * * *', 'select public.epaper_tick()');
  end if;
end $$;
