-- update-196: cut the Dhaka Post banner strip ("সত্যের সাথে সন্ধি | DHAKA POST") off the bottom of cover pictures.
-- The rule itself lives in edge function img-crop (WIN / RANGE tables, dhakapost.com). Here: put the source in the queue
-- and re-queue the covers that were checked before the rule existed.
create or replace function public.img_crop_todo(p_limit integer default 3)
returns table(post_id uuid, site text, image_url text)
language sql security definer set search_path to 'public' as $$
  select p.id, n.site, p.image_url
  from public.news_inbox n
  join public.posts p on p.id = n.auto_post_id
  where p.image_url like '%/storage/v1/object/public/post-images/%'
    and (n.site in ('bdnews24.com','thedailystar.net','tbsnews.net','dhakapost.com') or p.created_at > now() - interval '2 days')
    and not exists (select 1 from public.cover_crop_log l where l.post_id = p.id)
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 3), 10));
$$;
revoke all on function public.img_crop_todo(integer) from public, anon, authenticated;

-- covers of Dhaka Post checked earlier as "source has no banner" are checked again by the new rule
delete from public.cover_crop_log where site = 'dhakapost.com' and status = 'none' and note = 'source has no banner';
