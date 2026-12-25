-- update-200: (1) a PASTED list goes out as letter e-mail only (no bell / app notification), members found in it included;
--             (2) "Urgent": a send can jump the whole queue and leave within a minute.
-- Owner request 25 Dec 2026 23:18.
-- Urgent = lane 0 (before invoices etc.), status queued at once, and the mail worker is started right away. It still obeys the free
-- sender's real limit (300 per 24 h for the whole site) and never mails an address that bounced, reported spam or pressed stop.
-- To keep room for payments and invoices, one urgent send is limited to 100 people.

-- 1) outreach send: members in the pasted list can get the letter too (no bell); picked members can be left out (they get the normal update)
drop function if exists public.admin_outreach_send(text, text, text, text, text, text);
create or replace function public.admin_outreach_send(p_text text, p_title_en text, p_title_bn text, p_body_en text, p_body_bn text,
  p_speed text default 'normal', p_members boolean default false, p_skip uuid[] default '{}')
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 4000); bb text := public._txt(p_body_bn, 4000);
  subj text; body text; n int; bid uuid; waiting int; kd text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_speed not in ('normal', 'fast') then raise exception 'Choose the speed'; end if;
  subj := coalesce(tb, te); body := coalesce(bb, be);          -- the letter uses the Bangla text when you wrote one, otherwise English
  if subj is null then raise exception 'Write a title (it becomes the e-mail subject)'; end if;
  if body is null then raise exception 'Write the message'; end if;
  select count(*) into n from public._outreach_classify(p_text) c
   where c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}'))));
  if n = 0 then raise exception 'There is nobody to send to (bounced, stopped and wrong addresses are left out)'; end if;
  if n > 2000 then raise exception 'That is % addresses — more than 2000 in one send. Paste a smaller list.', n; end if;
  select count(*) into waiting from public.comp_mail_outbox where kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'sending', 'waiting');
  if waiting + n > 4000 then raise exception 'Too many outreach e-mails are already waiting (%). Let them go out first or cancel some.', waiting; end if;
  kd := case when p_speed = 'fast' then 'outreach_fast' else 'outreach' end;
  insert into public.mail_broadcasts (audience, recipients, title_en, title_bn, body_en, body_bn, link, send_email)
  values ('outside', n, te, tb, be, bb, null, true) returning id into bid;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, broadcast_id, notif_kind)
  select null, c.email, subj, body, kd, bid, 'outreach' from public._outreach_classify(p_text) c
   where c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}')))) order by c.email;
  return jsonb_build_object('id', bid, 'recipients', n, 'speed', p_speed);
end $$;
revoke all on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[]) from public, anon;
grant execute on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[]) to authenticated;

-- 2) Urgent: lane 0 (set only by this function) goes before everything, including invoices
create or replace function public.admin_mail_make_urgent(p_broadcast uuid) returns jsonb
language plpgsql security definer set search_path = public, vault, auth as $$
declare n int; skipped int; room int; sec text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from public.comp_mail_outbox where broadcast_id = p_broadcast and status in ('later', 'queued', 'waiting')) > 100 then
    raise exception 'Urgent is for up to 100 people at a time (it goes before invoices and payments). Use the Faster speed for bigger lists.';
  end if;
  -- bounced / blocked / spam / stopped addresses are never mailed, even when urgent
  update public.comp_mail_outbox set status = 'skipped', error = 'This address bounced, was blocked, marked spam or unsubscribed, so it was not sent'
   where broadcast_id = p_broadcast and status in ('later', 'queued') and public._mail_suppressed(to_email, 2);
  get diagnostics skipped = row_count;
  update public.comp_mail_outbox set lane = 0, status = 'queued', error = null
   where broadcast_id = p_broadcast and status in ('later', 'queued');
  get diagnostics n = row_count;
  room := public._mail_daily_limit() - public.mail_sent_24h();
  if n > 0 then   -- start the mail worker now, do not wait for the next minute
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
  return jsonb_build_object('urgent', n, 'skipped', skipped, 'room_today', greatest(room, 0));
end $$;
revoke all on function public.admin_mail_make_urgent(uuid) from public, anon;
grant execute on function public.admin_mail_make_urgent(uuid) to authenticated;
