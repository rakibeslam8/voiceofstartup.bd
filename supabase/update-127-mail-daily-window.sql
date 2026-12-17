-- update-127: the daily e-mail count is a fixed daily window, not a rolling 24 hours (owner request 17 Dec 2026).
-- "Sent today" counts from 0 at the daily reset and runs until the next reset. Then it starts again from 0.
-- Brevo's own docs only say "the limit resets every day". Several guides say 00:00 UTC (= 06:00 Dhaka). That is the default here.
-- To change it: site_settings key 'mail_day_reset_utc_hour' = 0..23 (UTC hour of the reset).
-- mail_sent_24h() keeps its name (the three mail workers call it) but now means "sent since the last reset".

create or replace function public._mail_window_start() returns timestamptz
language sql stable security definer set search_path to 'public' as $f$
  select (date_trunc('day', (now() at time zone 'UTC') - make_interval(hours => h)) + make_interval(hours => h)) at time zone 'UTC'
  from (select coalesce((select nullif(value #>> '{}', '')::int from public.site_settings where key = 'mail_day_reset_utc_hour' and (value #>> '{}') ~ '^([0-9]|1[0-9]|2[0-3])$'), 0) h) s $f$;
revoke all on function public._mail_window_start() from public, anon, authenticated;

create or replace function public._mail_next_reset() returns timestamptz
language sql stable security definer set search_path to 'public' as $f$ select public._mail_window_start() + interval '1 day' $f$;
revoke all on function public._mail_next_reset() from public, anon, authenticated;

create or replace function public.mail_sent_24h() returns integer
language sql stable security definer set search_path to 'public' as $f$
  select (
    (select count(*) from public.campaign_sends where status = 'sent' and sent_at >= public._mail_window_start())
  + (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at >= public._mail_window_start())
  + (select count(*) from public.help_mail_outbox where status = 'sent' and sent_at >= public._mail_window_start())
  )::int $f$;

create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn);
  d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;

do $$
begin
  -- Mail center "who got what": the per-person / per-kind "today" counts use the same window
  perform pg_temp._patch('public.admin_mail_overview()'::regprocedure, $q$sent_at > now() - interval '24 hours'$q$, $q$sent_at >= public._mail_window_start()$q$);
  -- limit alert text
  perform pg_temp._patch('public.mail_watch_tick()'::regprocedure, $q$Room frees up as older e-mails pass 24 hours.$q$, $q$The count starts again from 0 at the daily reset.$q$);
end $$;

-- status for the cards: same keys as before, plus resets_at / window_start; the "when will everything be sent" estimate follows the daily reset
create or replace function public.admin_mail_status() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
declare lim int := public._mail_daily_limit(); s24 int := public.mail_sent_24h(); room int; cq int; cl int; hq int; nlr int; w int; k int; eta int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  room := greatest(0, lim - s24);
  select count(*) filter (where status in ('queued', 'sending')), count(*) filter (where status = 'later') into cq, cl from public.comp_mail_outbox;
  select count(*) into hq from public.help_mail_outbox where status in ('queued', 'sending');
  select coalesce(sum(greatest(0, total - sent)), 0) into nlr from public.campaigns where status in ('sending', 'paused');
  w := cq + cl + hq + nlr;
  if w = 0 then eta := 0;
  elsif w <= room then eta := ceil(w / 20.0)::int + 1;
  else
    k := w - room;
    eta := ceil(extract(epoch from (public._mail_next_reset() - now())) / 60)::int + greatest(ceil(k::numeric / greatest(lim, 1))::int - 1, 0) * 1440 + 2;
  end if;
  return jsonb_build_object(
    'sent_24h', s24, 'limit', lim, 'room', room,
    'comp_queued', cq, 'comp_later', cl,
    'comp_failed', (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'help_queued', hq,
    'help_failed', (select count(*) from public.help_mail_outbox where status = 'failed'),
    'nl_active', (select count(*) from public.campaigns where status in ('sending', 'paused')),
    'nl_sent', (select coalesce(sum(sent), 0) from public.campaigns where status in ('sending', 'paused')),
    'nl_total', (select coalesce(sum(total), 0) from public.campaigns where status in ('sending', 'paused')),
    'nl_failed', (select coalesce(sum(failed), 0) from public.campaigns where status in ('sending', 'paused')),
    'waiting_total', w, 'eta_minutes', eta,
    'window_start', public._mail_window_start(), 'resets_at', public._mail_next_reset(),
    'sent_total_comp', (select count(*) from public.comp_mail_outbox where status = 'sent'),
    'sent_total_help', (select count(*) from public.help_mail_outbox where status = 'sent'),
    'sent_total_nl', (select count(*) from public.campaign_sends where status = 'sent'),
    'sent_first_at', (select min(t) from (select min(sent_at) t from public.comp_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.help_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.campaign_sends where status = 'sent') x));
end $function$;
