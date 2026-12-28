-- update-233: stop the PR-packages newsletter for good (owner request 28 Dec 2026, 19:14 Dhaka).
-- 1,974 of 2,654 were sent; the rest will not be sent. The campaign is closed as 'sent' so the
-- 15-minute worker (newsletter_tick) no longer picks it up. No send rows are deleted.
update public.campaigns
set status = 'sent', sent_at = coalesce(sent_at, now()), updated_at = now(), locked_until = null
where id = 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0' and status in ('paused', 'sending');
