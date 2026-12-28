-- update-232: use the unused part of the daily mail limit in the LAST 60 MINUTES before the reset
-- (was 30). Owner request 28 Dec 2026: Brevo is slow right at the reset, so send the leftover mail
-- and the newsletter earlier (5:00-6:00 AM Dhaka instead of 5:30-6:00 AM).
-- Only a setting changes; the winddown logic (update-149) is unchanged.
-- To change it again: set mail_winddown_minutes to 0-999 (0 turns the rule off; default 30 if the row is missing).
insert into public.site_settings (key, value, updated_at)
values ('mail_winddown_minutes', to_jsonb(60), now())
on conflict (key) do update set value = excluded.value, updated_at = now();
