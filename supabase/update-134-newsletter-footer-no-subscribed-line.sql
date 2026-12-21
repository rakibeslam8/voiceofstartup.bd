-- update-134: the owner asked to remove the "You subscribed ..." lines from every subscriber e-mail.
-- New mails: js/admin.js buildEmail no longer prints them (footer keeps contact, address and the unsubscribe link).
-- This script cleans the stored, NOT-yet-sent drafts and the private sample rows so they match. Sent campaigns are history and are not touched.
update public.campaigns
   set body_html = replace(body_html,
         'আপনি Voice of Startup Bangladesh-এর নিউজলেটার সাবস্ক্রাইব করেছেন ({{EMAIL}})।<br>You are receiving this email because you subscribed on voiceofstartup.bd.<br>', '')
 where status = 'draft' and body_html like '%You are receiving this email because you subscribed%';
update public.newsletter_samples
   set html = replace(html,
         'আপনি Voice of Startup Bangladesh-এর নিউজলেটার সাবস্ক্রাইব করেছেন ({{EMAIL}})।<br>You are receiving this email because you subscribed on voiceofstartup.bd.<br>', '')
 where html like '%You are receiving this email because you subscribed%';
