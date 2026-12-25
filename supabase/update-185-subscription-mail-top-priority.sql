-- update-185: subscription e-mails are now in the MOST important lane (lane 1, sent at once), owner 25 Dec 2026 12:40:
-- "Subscription mail most important category te dao".
-- Before: kind 'sub' was lane 2 and waited in "later" until the next minute tick (and longer when fewer than 25 of the day's 300 were free).
-- Now: lane 1 like invoices, payments, orders and company mails. Competition updates and owner updates stay in lane 2; reminders and group updates stay in lane 3.
-- Only mails created after this update use the new lane (the lane is set when a mail is queued).
create or replace function public._mail_lane(p_kind text, p_notif text, p_broadcast uuid, p_certs uuid[], p_subject text)
 returns smallint
 language sql immutable set search_path to 'public'
as $function$
  select case
    when coalesce(p_notif, '') = 'comment_reply' then 2
    when p_kind in ('invoice', 'admin', 'sub') then 1
    when p_certs is not null then 1
    when coalesce(p_subject, '') like '[PREVIEW]%' then 2
    when coalesce(p_notif, '') like 'nudge\_%' then 3
    when p_broadcast is not null then 3
    when p_kind in ('comp', 'update') then 2
    else 1 end::smallint $function$;
