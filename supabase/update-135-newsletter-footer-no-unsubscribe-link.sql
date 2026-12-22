-- update-135: the owner asked to remove the visible "Unsubscribe" link from the newsletter body (22 Dec 2026).
-- Removed from the stored HTML of NOT-yet-sent drafts and the private sample rows. Sent campaigns are history.
-- The mail HEADER "List-Unsubscribe" stays (set by the send function), so Gmail/Apple Mail still show their own Unsubscribe button.
update public.campaigns
   set body_html = regexp_replace(body_html, '<br>\s*<a [^>]*href="\{\{UNSUB_URL\}\}"[^>]*>[^<]*</a>', '', 'g')
 where status = 'draft' and body_html like '%{{UNSUB_URL}}%';
update public.newsletter_samples
   set html = regexp_replace(html, '<br>\s*<a [^>]*href="\{\{UNSUB_URL\}\}"[^>]*>[^<]*</a>', '', 'g')
 where html like '%{{UNSUB_URL}}%';
