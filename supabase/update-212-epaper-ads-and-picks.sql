-- update-212: (1) e-paper ads can be fixed to a page from Admin -> Ads; (2) the daily issue prefers important stories and stories written by the editors.
--
-- 1) public.ads.epaper_page (1..8, null = automatic). Only used for placement 'epaper'. Browser grants are column by column on this table,
--    so the new column is granted to the same roles that already read / write the other columns (rows are still guarded by the existing RLS policies).
--    A trigger marks the PDF + page pictures of the last two issues "to be remade" whenever an e-paper ad is added, changed or removed
--    (it listens only to the columns that change what is printed, not to the impression / click counters).
-- 2) _epaper_bonus(post): pinned top story +100, featured +40, written by the team (not collected automatically) +35.
--    _epaper_front (page 1) and _epaper_pick (all other pages) now rank by that bonus minus the age of the story, so important and editor-written
--    stories come first and fresh stories fill the rest. Same security as before (SECURITY DEFINER, search_path = public, helper closed to browser roles).

alter table public.ads add column if not exists epaper_page smallint;
alter table public.ads drop constraint if exists ads_epaper_page_chk;
alter table public.ads add constraint ads_epaper_page_chk check (epaper_page is null or epaper_page between 1 and 8);
grant select (epaper_page) on public.ads to anon, authenticated;
grant insert (epaper_page), update (epaper_page) on public.ads to authenticated;

create or replace function public._epaper_ads_changed() returns trigger
 language plpgsql security definer set search_path to 'public' as $function$
begin
  if (tg_op = 'DELETE' and old.placement = 'epaper') or (tg_op <> 'DELETE' and (new.placement = 'epaper' or (tg_op = 'UPDATE' and old.placement = 'epaper'))) then
    update public.epaper_editions set pdf_at = null where edition_date >= (now() at time zone 'Asia/Dhaka')::date - 1 and status = 'live';
  end if;
  return null;
end $function$;
revoke all on function public._epaper_ads_changed() from public, anon, authenticated;
drop trigger if exists trg_epaper_ads_changed on public.ads;
create trigger trg_epaper_ads_changed after insert or delete or update of placement, kind, image_url, link_url, headline, body, cta, lang, is_active, start_at, end_at, priority, epaper_page
  on public.ads for each row execute function public._epaper_ads_changed();

create or replace function public._epaper_bonus(p public.posts) returns numeric
 language sql stable security definer set search_path to 'public' as $function$
  select (case when p.top_pin_until > now() then 100 else 0 end)
       + (case when p.featured then 40 else 0 end)
       + (case when exists (select 1 from public.news_inbox i where i.auto_post_id = p.id) then 0 else 35 end)::numeric;
$function$;
revoke all on function public._epaper_bonus(public.posts) from public, anon, authenticated;

create or replace function public._epaper_front(p_n integer) returns jsonb
 language sql stable security definer set search_path to 'public' as $function$
  with c as (
    select p,
      public._epaper_bonus(p)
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

create or replace function public._epaper_pick(p_cats text[], p_re text, p_n integer, p_used uuid[]) returns jsonb
 language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_agg(public._epaper_item(q.p) order by q.rk), '[]'::jsonb)
    from (
      select p, row_number() over (order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))), (p.publish_at < now() - interval '36 hours' and public._epaper_bonus(p) = 0),
                                              (public._epaper_bonus(p) - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.5) desc) rk
        from public.posts p
       where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '60 days'
         and p.similar_of is null and coalesce(p.tr_hold, false) = false
         and p.title_bn is not null and btrim(p.title_bn) <> '' and coalesce(btrim(p.excerpt_bn), '') <> ''
         and p.category <> 'lifestyle'
         and not (p.id = any (coalesce(p_used, '{}'::uuid[])))
         and ((p_cats is not null and p.category = any (p_cats) and (p.category <> 'tech' or p.title_bn ~* public._epaper_tech_re()))
              or (p_re is not null and p.category = 'business' and p.title_bn ~* p_re))
       order by (not (p.category = any (coalesce(p_cats, '{}'::text[])))), (p.publish_at < now() - interval '36 hours' and public._epaper_bonus(p) = 0),
                (public._epaper_bonus(p) - extract(epoch from (now() - p.publish_at)) / 3600.0 * 0.5) desc
       limit greatest(p_n, 0)
    ) q;
$function$;
