-- update-149: use the unused part of the daily e-mail limit in the last 30 minutes before the daily reset.
-- Owner (23 Dec 23:15): if fewer than 300 e-mails were sent today, the leftover is wasted at the reset.
-- In the last N minutes of the daily window (default 30; site_settings 'mail_winddown_minutes', 0 = off):
--   * the newsletter may use ALL that is left (its normal 200 cap and the 100 kept free are lifted), after every other waiting mail is counted first;
--   * lower-priority member mail (lane 2 competition updates, lane 3 reminders/broadcasts) is released without the 25 / 100 reserves.
-- Waiting mail of other kinds goes first: the newsletter room = limit - sent today - (queued + sending + held-for-room mail).

create or replace function public._mail_winddown_min() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(value #>> '{}', '')::int from public.site_settings where key = 'mail_winddown_minutes' and (value #>> '{}') ~ '^[0-9]{1,3}$'), 30) $$;

create or replace function public._mail_winddown() returns boolean
language sql stable security definer set search_path = public as $$
  select public._mail_winddown_min() > 0 and now() >= public._mail_next_reset() - make_interval(mins => public._mail_winddown_min()) $$;

create or replace function public._mail_pending_other() returns int
language sql stable security definer set search_path = public as $$
  select ((select count(*) from public.comp_mail_outbox where status in ('queued', 'sending', 'later'))
        + (select count(*) from public.help_mail_outbox where status in ('queued', 'sending')))::int $$;

revoke all on function public._mail_winddown_min() from public, anon, authenticated;
revoke all on function public._mail_winddown() from public, anon, authenticated;
revoke all on function public._mail_pending_other() from public, anon, authenticated;

create or replace function public.newsletter_room() returns integer
language sql stable security definer set search_path = public as $$
  select greatest(0, case when public._mail_winddown()
    then public._mail_daily_limit() - public.mail_sent_24h() - public._mail_pending_other()
    else least(
      public._newsletter_daily_cap() - (select count(*) from public.campaign_sends where status = 'sent' and sent_at >= public._mail_window_start())::int,
      public._mail_daily_limit() - public.mail_sent_24h())
  end)::int $$;

create or replace function public.comp_mail_tick() returns void
language plpgsql security definer set search_path = public, vault, auth as $$
declare sec text; lim int; room int; inflight int; n int; rel int := 0; wd boolean := public._mail_winddown();
begin
  update public.comp_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  update public.comp_mail_outbox o set status = case when o.lane > 1 then 'later' else 'queued' end
    where o.status = 'waiting' and exists (select 1 from auth.users u where u.id = o.user_id and u.email_confirmed_at is not null);
  update public.comp_mail_outbox set status = 'expired', error = 'Address was not confirmed within 7 days' where status = 'waiting' and created_at < now() - interval '7 days';
  update public.comp_mail_outbox set status = 'expired', error = 'Too old to send (more than 14 days waiting)' where status in ('queued', 'later') and kind in ('welcome', 'order', 'company', 'update') and created_at < now() - interval '14 days';
  update public.comp_mail_outbox set status = 'expired', error = 'A reminder is no longer useful after 2 days of waiting' where status = 'later' and lane = 3 and notif_kind like 'nudge\_%' and created_at < now() - interval '2 days';
  lim := public._mail_daily_limit();
  room := lim - public.mail_sent_24h();
  select (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending')) + (select count(*) from public.help_mail_outbox where status in ('queued', 'sending')) into inflight;
  n := least(200, room - inflight - case when wd then 0 else 25 end);
  if n > 0 then
    with pick as (select id from public.comp_mail_outbox where status = 'later' and lane = 2 order by created_at limit n for update skip locked)
    update public.comp_mail_outbox o set status = 'queued' from pick where o.id = pick.id;
    get diagnostics rel = row_count;
  end if;
  n := least(200, room - inflight - rel - case when wd then 0 else 100 end);
  if n > 0 then
    with pick as (select id from public.comp_mail_outbox where status = 'later' and lane = 3 order by created_at limit n for update skip locked)
    update public.comp_mail_outbox o set status = 'queued' from pick where o.id = pick.id;
  end if;
  if exists (select 1 from public.comp_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $$;

-- admin card: show the cap the newsletter really has right now, and say when the last-minutes rule is on
create or replace function public.admin_mail_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := public._mail_daily_limit(); s24 int := public.mail_sent_24h(); room int; cq int; cl int; hq int; nlr int; w int; k int; eta int; wd boolean := public._mail_winddown(); nt int;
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
  select count(*) into nt from public.campaign_sends where status = 'sent' and sent_at >= public._mail_window_start();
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
    'news_cap', case when wd then nt + public.newsletter_room() else public._newsletter_daily_cap() end, 'news_today', nt,
    'winddown', wd, 'winddown_min', public._mail_winddown_min(),
    'window_start', public._mail_window_start(), 'resets_at', public._mail_next_reset(),
    'sent_total_comp', (select count(*) from public.comp_mail_outbox where status = 'sent'),
    'sent_total_help', (select count(*) from public.help_mail_outbox where status = 'sent'),
    'sent_total_nl', (select count(*) from public.campaign_sends where status = 'sent'),
    'sent_first_at', (select min(t) from (select min(sent_at) t from public.comp_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.help_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.campaign_sends where status = 'sent') x));
end $$;
