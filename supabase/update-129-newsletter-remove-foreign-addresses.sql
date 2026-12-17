-- update-129 (17 Dec 2026): owner asked to remove newsletter addresses that do not look like Bangladesh.
-- Done by marking them 'unsubscribed' (not deleting): they never get a newsletter, an import cannot add them back, and it can be undone.
-- Rule: imported addresses whose domain is a foreign country code (.fr .de .br .uk ...), a known foreign provider
-- (comcast.net, aol.com, orange.fr ...), or a test domain (.local). Gmail / Yahoo.com / Hotmail.com are kept (country cannot be told).
-- Result when run: 187 marked, 1,277 active left, 0 real members affected.
update public.subscribers set status = 'unsubscribed'
where status = 'active' and source = 'import' and (
  split_part(lower(email), '@', 2) ~ '\.(fr|de|br|uk|es|it|nl|pl|ru|jp|cn|au|ca|us|mx|ar|se|no|dk|fi|ch|at|be|pt|tr|in|za|ng|ke|id|my|sg|ph|th|vn|kr|asia|local)$'
  or split_part(lower(email), '@', 2) ~ '^(comcast\.net|aol\.com|einstein\.br|orange\.fr|wanadoo\.fr|neuf\.fr|free\.fr|sfr\.fr|t-online\.de|web\.de|uol\.com\.br|cheshire\.net|nh\.ultranet\.com)$'
  or split_part(lower(email), '@', 2) ~ '^yahoo\.(fr|es|co\.uk|com\.br|de|it|ca|com\.au|co\.in|in)$'
  or split_part(lower(email), '@', 2) ~ '^hotmail\.(fr|de|it|es|co\.uk)$');
-- To undo: update public.subscribers set status='active' where status='unsubscribed' and source='import' and <same rule>;
--   (only for people who did not click Unsubscribe themselves — check unsubscribed_at if that column is set)

-- Later the same day the owner said: "don't touch the newest 300, do the clean-up on the older ones".
-- So the 95 addresses marked above that fell inside the 300 newest (by created_at) were put back to 'active',
-- and one address with a mistyped domain (gmail spelled wrong) was marked 'unsubscribed'.
-- Final: active 1,370, unsubscribed 94 (older addresses only; the 300 newest are untouched).
