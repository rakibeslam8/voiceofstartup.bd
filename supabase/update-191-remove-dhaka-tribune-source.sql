-- update-191: owner asked to remove the Dhaka Tribune news source (it answered 403 to automatic requests since 23 Dec 2026 and was switched off).
-- It never produced a story (0 rows in news_inbox), so nothing else is touched. Only the inactive source row goes.
delete from public.news_sources where host = 'www.dhakatribune.com' and active = false;
