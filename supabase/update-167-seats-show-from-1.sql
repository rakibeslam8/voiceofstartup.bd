-- update-167: show the real "seats booked this month" line from 1 booking (owner choice, 24 Dec 2026).
-- Data only: site_settings.pr_subs.seat_show_from 10 -> 1. Owner can change it in Admin > Subscriptions > Settings.
update public.site_settings
set value = jsonb_set(value, '{seat_show_from}', '1'::jsonb)
where key = 'pr_subs';
