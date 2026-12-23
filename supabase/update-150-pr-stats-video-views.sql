-- update-150: /pr page shows a fifth number: reels & video views (owner, 23 Dec 2026). Stored in site_settings 'pr_page' → stats.video_views.
-- Editable in Admin → PR → Page & stats ("Reels & video views").
update public.site_settings
   set value = jsonb_set(coalesce(value, '{}'::jsonb), '{stats,video_views}', to_jsonb(200000), true), updated_at = now()
 where key = 'pr_page' and coalesce((value #>> '{stats,video_views}'), '') = '';
