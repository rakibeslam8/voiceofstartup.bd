-- update-224: the Custom monthly plan builder no longer offers "Brand collaboration / long-term partnership" (key collab).
-- Data only: adds "collab" to site_settings 'pr_custom'.exclude (the list already held "combo"). The service itself stays in the normal PR services list.
-- The database also refuses excluded services in a custom request (custom_request reads the same list). Safe to run twice.
update public.site_settings
   set value = jsonb_set(value, '{exclude}', coalesce(value -> 'exclude', '[]'::jsonb) || '["collab"]'::jsonb), updated_at = now()
 where key = 'pr_custom' and not (coalesce(value -> 'exclude', '[]'::jsonb) ? 'collab');
