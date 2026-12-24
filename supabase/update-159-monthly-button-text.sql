-- update-159: the /pr hero button for the monthly plans gets a professional label (owner asked for a rating; old text rated 5/10).
--   old: "অল্প মূল্যে মাসিক সেবা নিন" / "Get monthly service for less"   ("অল্প মূল্যে" sounds cheap, and the button only scrolls to the plans)
--   new: "মাসিক প্যাকেজ দেখুন" / "View monthly plans"
-- Only changes the text if it still has the old value (so a later edit by the owner is never overwritten).
update public.site_settings
set value = jsonb_set(jsonb_set(value, '{btn_bn}', to_jsonb('মাসিক প্যাকেজ দেখুন'::text)), '{btn_en}', to_jsonb('View monthly plans'::text)), updated_at = now()
where key = 'pr_subs' and value ->> 'btn_bn' = 'অল্প মূল্যে মাসিক সেবা নিন';
