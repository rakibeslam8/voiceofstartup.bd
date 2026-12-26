-- 206: epaper_bodies gets a length cap (p_max) so the newspaper layout can load the text of a whole issue in one light call.
-- p_max is clamped to 300..6000 characters per story (cut at a paragraph end). Same rules as before: public, rate limited, only stories in a LIVE issue, 30-day lock for guests.
drop function if exists public.epaper_bodies(date, integer);
create or replace function public.epaper_bodies(p_date date default null, p_page integer default null, p_max integer default 6000)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb; mx int := greatest(300, least(coalesce(p_max, 6000), 6000));
begin
  if not public.rl_hit('epaper_bodies', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return '{}'::jsonb; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return '{}'::jsonb; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(x.id::text, x.b), '{}'::jsonb) into out
    from (
      select distinct on (po.id) po.id,
             case when length(po.body_bn) > mx then regexp_replace(left(po.body_bn, mx), E'\\n\\n[^\\n]*$', '') else po.body_bn end as b
        from jsonb_array_elements(e.pages) with ordinality as pp(pg, n),
             lateral jsonb_array_elements(coalesce(pp.pg -> 'items', '[]'::jsonb)) as it(i)
        join public.posts po on po.id::text = it.i ->> 'id'
       where po.status = 'published' and (p_page is null or pp.n = p_page) and coalesce(po.body_bn, '') <> ''
    ) x;
  return out;
end $function$;
revoke all on function public.epaper_bodies(date, integer, integer) from public;
grant execute on function public.epaper_bodies(date, integer, integer) to anon, authenticated;
