-- (Applied live as update_119a (column, status check, index), update_119b (everything else) and update_119c (variable rename in admin_mail_status).)
-- update-119: three mail lanes, reminders only when there is room, waiting-time estimate.
-- Problem: one 24-hour limit (300 e-mails) is shared by everything and the sender takes the oldest mail first. 1,000 competition applicants would put
-- an invoice, a payment-verified mail, a help reply or an admin alert behind them for days.
-- Lane 1 (important, queued at once): invoices, admin alerts, certificates, welcome, PR/company/payment/investment notices.
-- Lane 2 (competition and subscription updates, owner updates, previews): released into the queue only while at least 25 slots of today's room stay free.
-- Lane 3 (finish-it reminders and group broadcasts): released only while less than 200 of the limit is used (so they never use the last 100).
-- Held mails have the new status 'later' ("Waiting for room"); the minute tick releases them oldest first. Nothing is lost or sent twice.
-- The edge function is NOT changed: it still sends the oldest queued mail first; the lanes decide which mails are queued.

alter table public.comp_mail_outbox add column if not exists lane smallint not null default 1;
alter table public.comp_mail_outbox drop constraint if exists comp_mail_outbox_status_check;
alter table public.comp_mail_outbox add constraint comp_mail_outbox_status_check
  check (status = any (array['queued','sending','sent','failed','skipped','waiting','expired','cancelled','later']));
create index if not exists comp_mail_outbox_later_idx on public.comp_mail_outbox (lane, created_at) where status = 'later';

create or replace function public._mail_daily_limit() returns int language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(value #>> '{}', '')::int from public.site_settings where key = 'mail_daily_limit' and (value #>> '{}') ~ '^[0-9]{1,5}$'), 300) $$;
revoke all on function public._mail_daily_limit() from public, anon, authenticated;

create or replace function public._mail_lane(p_kind text, p_notif text, p_broadcast uuid, p_certs uuid[], p_subject text) returns smallint
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('invoice', 'admin') then 1
    when p_certs is not null then 1
    when coalesce(p_subject, '') like '[PREVIEW]%' then 2
    when coalesce(p_notif, '') like 'nudge\_%' then 3
    when p_broadcast is not null then 3
    when p_kind in ('comp', 'sub', 'update') then 2
    else 1 end::smallint $$;
revoke all on function public._mail_lane(text, text, uuid, uuid[], text) from public, anon, authenticated;

create or replace function public.trg_comp_mail_lane() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.lane := public._mail_lane(new.kind, new.notif_kind, new.broadcast_id, new.cert_ids, new.subject_en);
  if new.lane > 1 and new.status = 'queued' then new.status := 'later'; end if;
  return new;
end $$;
revoke all on function public.trg_comp_mail_lane() from public, anon, authenticated;
create or replace trigger trg_comp_mail_lane before insert on public.comp_mail_outbox for each row execute function public.trg_comp_mail_lane();

create or replace function public.comp_mail_tick() returns void
language plpgsql security definer set search_path to 'public', 'vault', 'auth' as $$
declare sec text; lim int; room int; inflight int; n int; rel int := 0;
begin
  update public.comp_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  update public.comp_mail_outbox o set status = case when o.lane > 1 then 'later' else 'queued' end
    where o.status = 'waiting' and exists (select 1 from auth.users u where u.id = o.user_id and u.email_confirmed_at is not null);
  update public.comp_mail_outbox set status = 'expired', error = 'Address was not confirmed within 7 days' where status = 'waiting' and created_at < now() - interval '7 days';
  update public.comp_mail_outbox set status = 'expired', error = 'Too old to send (more than 14 days waiting)' where status in ('queued', 'later') and kind in ('welcome', 'order', 'company', 'update') and created_at < now() - interval '14 days';
  update public.comp_mail_outbox set status = 'expired', error = 'A reminder is no longer useful after 2 days of waiting' where status = 'later' and lane = 3 and notif_kind like 'nudge\_%' and created_at < now() - interval '2 days';
  -- release held mail, oldest first, while there is room
  lim := public._mail_daily_limit();
  room := lim - public.mail_sent_24h();
  select (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending')) + (select count(*) from public.help_mail_outbox where status in ('queued', 'sending')) into inflight;
  n := least(200, room - inflight - 25);
  if n > 0 then
    with pick as (select id from public.comp_mail_outbox where status = 'later' and lane = 2 order by created_at limit n for update skip locked)
    update public.comp_mail_outbox o set status = 'queued' from pick where o.id = pick.id;
    get diagnostics rel = row_count;
  end if;
  n := least(200, room - inflight - rel - 100);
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

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

select pg_temp._patch('admin_mail_broadcasts', $a$o.status in ('queued', 'sending', 'waiting')$a$, $a$o.status in ('queued', 'sending', 'waiting', 'later')$a$);
select pg_temp._patch('admin_mail_cancel', $a$status in ('queued', 'waiting');$a$, $a$status in ('queued', 'waiting', 'later');$a$);
select pg_temp._patch('admin_mail_edit', $a$status in ('queued', 'waiting', 'failed', 'cancelled', 'expired')$a$, $a$status in ('queued', 'waiting', 'later', 'failed', 'cancelled', 'expired')$a$);
select pg_temp._patch('admin_mail_log', $a$'skipped','waiting','expired','cancelled')$a$, $a$'skipped','waiting','expired','cancelled','later')$a$);
select pg_temp._patch('admin_mail_overview', $a$status in ('queued', 'sending', 'waiting')$a$, $a$status in ('queued', 'sending', 'waiting', 'later')$a$);
select pg_temp._patch('admin_mail_retry', $a$status in ('failed', 'expired', 'cancelled')$a$, $a$status in ('failed', 'expired', 'cancelled', 'later')$a$);
select pg_temp._patch('admin_user_mail_status', $a$'waiting', (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending')),$a$, $a$'waiting', (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending', 'later')),$a$);
select pg_temp._patch('admin_mail_test_all', $a$public.mail_sent_24h() + room + 4 > 300$a$, $a$public.mail_sent_24h() + room + 4 > public._mail_daily_limit()$a$);

create or replace function public.admin_mail_status() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare lim int := public._mail_daily_limit(); s24 int := public.mail_sent_24h(); room int; cq int; cl int; hq int; nlr int; w int; k int; len int; eta int; times timestamptz[];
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
    select array_agg(t order by t) into times from (
      select sent_at t from public.campaign_sends where status = 'sent' and sent_at > now() - interval '24 hours'
      union all select sent_at from public.comp_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours'
      union all select sent_at from public.help_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours') x;
    len := coalesce(array_length(times, 1), 0);
    if len = 0 then eta := ceil(k::numeric / greatest(lim, 1))::int * 1440;
    elsif k <= len then eta := ceil(extract(epoch from (times[k] + interval '24 hours' - now())) / 60)::int;
    else eta := ceil(extract(epoch from (times[len] + interval '24 hours' - now())) / 60)::int + ceil((k - len)::numeric / greatest(lim, 1))::int * 1440;
    end if;
    eta := greatest(eta, 1);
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
    'waiting_total', w, 'eta_minutes', eta);
end $$;
revoke all on function public.admin_mail_status() from public, anon;
grant execute on function public.admin_mail_status() to authenticated;
