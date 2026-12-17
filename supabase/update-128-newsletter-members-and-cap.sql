-- update-128 (owner request 17 Dec 2026)
-- 1) Every new member is added to the newsletter list automatically (only rows are added; NO e-mail is sent by this).
--    A member is added once the e-mail address is confirmed (Google sign-in = at once). Someone who unsubscribed before is never added back.
--    Runs every 10 minutes (pg_cron job 'vosb-member-subscribers').
-- 2) The newsletter may send at most 200 e-mails per daily window (site_settings 'newsletter_daily_cap', default 200).
--    The other 100 of the 300 stay free for important mail (orders, payments, invoices, help replies, admin alerts).
--    newsletter_room() = min(200 - newsletter sent today, 300 - all mail sent today). The send-newsletter function asks for it.

create or replace function public._members_to_subscribers() returns integer
language plpgsql security definer set search_path to 'public', 'auth' as $f$
declare n int;
begin
  with ins as (
    insert into public.subscribers (email, lang, source)
    select lower(btrim(u.email)), 'bn', 'member'
    from public.profiles p join auth.users u on u.id = p.id
    where u.email_confirmed_at is not null and p.disabled_at is null and u.email is not null
      and lower(btrim(u.email)) = btrim(lower(u.email)) and length(u.email) <= 254
      and lower(btrim(u.email)) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
    on conflict (email) do nothing
    returning 1)
  select count(*) into n from ins;
  return coalesce(n, 0);
end $f$;
revoke all on function public._members_to_subscribers() from public, anon, authenticated;

create or replace function public._newsletter_daily_cap() returns integer
language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select nullif(value #>> '{}', '')::int from public.site_settings where key = 'newsletter_daily_cap' and (value #>> '{}') ~ '^[0-9]{1,5}$'), 200) $f$;
revoke all on function public._newsletter_daily_cap() from public, anon, authenticated;

create or replace function public.newsletter_room() returns integer
language sql stable security definer set search_path to 'public' as $f$
  select greatest(0, least(
    public._newsletter_daily_cap() - (select count(*) from public.campaign_sends where status = 'sent' and sent_at >= public._mail_window_start())::int,
    public._mail_daily_limit() - public.mail_sent_24h()))::int $f$;
revoke all on function public.newsletter_room() from public, anon, authenticated;
grant execute on function public.newsletter_room() to service_role;

-- numbers for the admin cards (adds two keys; everything else unchanged)
create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn);
  d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;
select pg_temp._patch('public.admin_mail_status()'::regprocedure,
  $q$'window_start', public._mail_window_start(),$q$,
  $q$'news_cap', public._newsletter_daily_cap(), 'news_today', (select count(*) from public.campaign_sends where status = 'sent' and sent_at >= public._mail_window_start()),
    'window_start', public._mail_window_start(),$q$);

select public._members_to_subscribers();   -- first run (all existing members are already in the list, so this adds nothing)
select cron.schedule('vosb-member-subscribers', '*/10 * * * *', 'select public._members_to_subscribers()');
