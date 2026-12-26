-- update-206: e-paper shows the full text of each story (like a printed paper).
-- epaper_bodies(date, page): the article text of the stories on one page (or all pages) of a LIVE issue.
-- Same rules as epaper_get: live issue, not in the future, guests only for the last 30 days, rate limited. Read-only, no table access for the browser.
create or replace function public.epaper_bodies(p_date date default null, p_page int default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb;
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
             case when length(po.body_bn) > 6000 then regexp_replace(left(po.body_bn, 6000), E'\\n\\n[^\\n]*$', '') else po.body_bn end as b
        from jsonb_array_elements(e.pages) with ordinality as pp(pg, n),
             lateral jsonb_array_elements(coalesce(pp.pg -> 'items', '[]'::jsonb)) as it(i)
        join public.posts po on po.id::text = it.i ->> 'id'
       where po.status = 'published' and (p_page is null or pp.n = p_page) and coalesce(po.body_bn, '') <> ''
    ) x;
  return out;
end $$;
revoke all on function public.epaper_bodies(date, int) from public;
grant execute on function public.epaper_bodies(date, int) to anon, authenticated;
