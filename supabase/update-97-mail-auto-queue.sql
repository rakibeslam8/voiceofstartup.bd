-- update-97: automatic e-mail queue (free providers only)
-- 1) one shared "sent in the last 24 hours" count for ALL mail (newsletter + competition/subscription + help desk),
--    so the provider's daily cap (Brevo free = 300/day) is never crossed by the three senders together
-- 2) a lock on a newsletter campaign, so the admin page and the automatic worker never send the same batch twice
-- 3) newsletter_tick(): every 15 minutes continues any newsletter that was started and is still "sending"/"paused"
--    (before this, a newsletter only moved forward while the admin page was open)
-- Same secret + same pattern as comp_mail_tick / help_mail_tick. No new secret, no browser grants.

alter table public.campaigns add column if not exists locked_until timestamptz;

create or replace function public.mail_sent_24h() returns integer
language sql stable security definer set search_path = public as $$
  select (
    (select count(*) from public.campaign_sends where status = 'sent' and sent_at > now() - interval '24 hours')
  + (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours')
  + (select count(*) from public.help_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours')
  )::int $$;

create or replace function public.campaign_lock(p_id uuid, p_secs integer) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.campaigns set locked_until = now() + make_interval(secs => greatest(10, least(coalesce(p_secs, 120), 600)))
   where id = p_id and (locked_until is null or locked_until < now());
  get diagnostics n = row_count;
  return n > 0;
end $$;

create or replace function public.campaign_unlock(p_id uuid) returns void
language sql security definer set search_path = public as $$
  update public.campaigns set locked_until = null where id = p_id $$;

create or replace function public.newsletter_tick() returns void
language plpgsql security definer set search_path = public, vault as $$
declare sec text;
begin
  if exists (select 1 from public.campaigns c where c.status in ('sending', 'paused') and (c.locked_until is null or c.locked_until < now())) then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/send-newsletter',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{"action":"auto"}'::jsonb);
  end if;
end $$;

-- internal helpers: only the edge functions (service role) and the database itself may run them
revoke all on function public.mail_sent_24h() from public, anon, authenticated;
revoke all on function public.campaign_lock(uuid, integer) from public, anon, authenticated;
revoke all on function public.campaign_unlock(uuid) from public, anon, authenticated;
revoke all on function public.newsletter_tick() from public, anon, authenticated;
grant execute on function public.mail_sent_24h() to service_role;
grant execute on function public.campaign_lock(uuid, integer) to service_role;
grant execute on function public.campaign_unlock(uuid) to service_role;

do $$ begin
  if not exists (select 1 from cron.job where jobname = 'vosb-newsletter-auto') then
    perform cron.schedule('vosb-newsletter-auto', '*/15 * * * *', 'select public.newsletter_tick()');
  end if;
end $$;
