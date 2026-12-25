-- update-199: Mail center can also send to PASTED e-mail addresses, including people who are not members ("outside addresses").
-- Owner request 25 Dec 2026 23:00: paste 100 / 200 / 1000 addresses, members and newsletter included, and send from the Mail center.
-- Design (everything rides on the existing safe pipeline, no new sender):
--   * one row per address in comp_mail_outbox, kind 'outreach' (normal: lane 3, waits for spare room) or 'outreach_fast' (lane 2),
--     so the shared daily limit (300), the lanes (invoices etc. always first), retries, bounce / spam suppression and the Mail center log all apply.
--   * a bounced, blocked, spam-marked or "stop" address is never mailed (mail_suppressions, already used by every other mail).
--   * every outreach e-mail carries a "stop mail from us" link: /unsubscribe?m=<mail id>  ->  public.mail_optout(id)  (the mail id is an unguessable uuid).
--   * the owner can cancel what is still waiting (admin_outreach_cancel) and send himself a preview first (admin_outreach_test).
-- Nothing here changes how existing member mail, newsletter or help mail behave.

-- 1) lanes: outreach is never "important" mail
create or replace function public._mail_lane(p_kind text, p_notif text, p_broadcast uuid, p_certs uuid[], p_subject text)
 returns smallint
 language sql immutable set search_path to 'public'
as $function$
  select case
    when p_kind = 'outreach_fast' then 2
    when p_kind = 'outreach' then 3
    when coalesce(p_notif, '') = 'comment_reply' then 2
    when p_kind in ('invoice', 'admin', 'sub') then 1
    when p_certs is not null then 1
    when coalesce(p_subject, '') like '[PREVIEW]%' then 2
    when coalesce(p_notif, '') like 'nudge\_%' then 3
    when p_broadcast is not null then 3
    when p_kind in ('comp', 'update') then 2
    else 1 end::smallint $function$;

-- 2) small patches of live functions (each fails loudly if the text is not found)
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
  -- outreach mail that waited more than 14 days is dropped, like the other bulk kinds
  perform pg_temp._patch('public.comp_mail_tick()'::regprocedure, $q$kind in ('welcome', 'order', 'company', 'update')$q$, $q$kind in ('welcome', 'order', 'company', 'update', 'outreach', 'outreach_fast')$q$);
  -- "Chosen people": up to 1000 (was 200); one send up to 2000 people (was 500). The queue and the daily limit still decide how fast it goes out.
  perform pg_temp._patch('public.admin_mail_send(text,uuid[],text,text,text,text,text,boolean)'::regprocedure, $q$array_length(p_ids, 1) > 200 then raise exception 'Pick at most 200 people'$q$, $q$array_length(p_ids, 1) > 1000 then raise exception 'Pick at most 1000 people'$q$);
  perform pg_temp._patch('public.admin_mail_send(text,uuid[],text,text,text,text,text,boolean)'::regprocedure, $q$if n > 500 then raise exception 'That is % people — more than 500 in one send. Choose a smaller group.', n; end if;$q$, $q$if n > 2000 then raise exception 'That is % people — more than 2000 in one send. Choose a smaller group.', n; end if;$q$);
end $$;

-- 3) read the pasted text: one row per different address with what we would do with it (closed helper)
create or replace function public._outreach_classify(p_text text)
returns table (email text, cls text, uid uuid, full_name text)
language sql stable security definer set search_path = public, auth as $$
  with tok as (
    select lower(btrim(t, '.-_')) as t from regexp_split_to_table(left(coalesce(p_text, ''), 400000), '[\s,;<>()"''\[\]]+') t where t like '%@%'
  ), u as (select distinct t from tok where t <> '')
  select u.t,
    case
      when length(u.t) > 200 or u.t !~ '^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,24}$' or u.t like '%..%' then 'invalid'
      when m.id is not null and (m.email_confirmed_at is null or pr.disabled_at is not null) then 'member_skipped'
      when m.id is not null then 'member'
      when public._mail_suppressed(u.t, 2) then 'suppressed'
      else 'outside' end,
    m.id, pr.full_name
  from u left join auth.users m on lower(m.email) = u.t
  left join public.profiles pr on pr.id = m.id $$;
revoke all on function public._outreach_classify(text) from public, anon, authenticated;

-- 4) Mail center: "what would happen with this list" (shown before anything is sent)
create or replace function public.admin_outreach_check(p_text text) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare found int; uniq int; j jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) into found from regexp_split_to_table(left(coalesce(p_text, ''), 400000), '[\s,;<>()"''\[\]]+') t where t like '%@%' and btrim(t, '.-_') <> '';
  select count(*) into uniq from public._outreach_classify(p_text);
  select jsonb_build_object(
    'found', found, 'unique', uniq, 'duplicates', greatest(found - uniq, 0),
    'members', coalesce((select jsonb_agg(jsonb_build_object('id', c.uid, 'name', c.full_name, 'email', c.email) order by c.email) from public._outreach_classify(p_text) c where c.cls = 'member'), '[]'::jsonb),
    'members_n', (select count(*) from public._outreach_classify(p_text) where cls = 'member'),
    'member_skipped_n', (select count(*) from public._outreach_classify(p_text) where cls = 'member_skipped'),
    'suppressed_n', (select count(*) from public._outreach_classify(p_text) where cls = 'suppressed'),
    'suppressed', coalesce((select jsonb_agg(email) from (select email from public._outreach_classify(p_text) where cls = 'suppressed' order by email limit 30) s), '[]'::jsonb),
    'invalid_n', (select count(*) from public._outreach_classify(p_text) where cls = 'invalid'),
    'invalid', coalesce((select jsonb_agg(email) from (select email from public._outreach_classify(p_text) where cls = 'invalid' order by email limit 30) s), '[]'::jsonb),
    'outside_n', (select count(*) from public._outreach_classify(p_text) where cls = 'outside')) into j;
  return j;
end $$;
revoke all on function public.admin_outreach_check(text) from public, anon;
grant execute on function public.admin_outreach_check(text) to authenticated;

-- 5) send to the outside addresses of the pasted list
create or replace function public.admin_outreach_send(p_text text, p_title_en text, p_title_bn text, p_body_en text, p_body_bn text, p_speed text default 'normal')
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 4000); bb text := public._txt(p_body_bn, 4000);
  subj text; body text; n int; bid uuid; waiting int; kd text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_speed not in ('normal', 'fast') then raise exception 'Choose the speed'; end if;
  subj := coalesce(tb, te); body := coalesce(bb, be);          -- outside people get the Bangla text when you wrote one, otherwise English
  if subj is null then raise exception 'Write a title (it becomes the e-mail subject)'; end if;
  if body is null then raise exception 'Write the message'; end if;
  select count(*) into n from public._outreach_classify(p_text) where cls = 'outside';
  if n = 0 then raise exception 'There is nobody to send to (members are sent through the normal update, and bounced or stopped addresses are left out)'; end if;
  if n > 2000 then raise exception 'That is % addresses — more than 2000 in one send. Paste a smaller list.', n; end if;
  select count(*) into waiting from public.comp_mail_outbox where kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'sending', 'waiting');
  if waiting + n > 4000 then raise exception 'Too many outreach e-mails are already waiting (%). Let them go out first or cancel some.', waiting; end if;
  kd := case when p_speed = 'fast' then 'outreach_fast' else 'outreach' end;
  insert into public.mail_broadcasts (audience, recipients, title_en, title_bn, body_en, body_bn, link, send_email)
  values ('outside', n, te, tb, be, bb, null, true) returning id into bid;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, broadcast_id, notif_kind)
  select null, c.email, subj, body, kd, bid, 'outreach' from public._outreach_classify(p_text) c where c.cls = 'outside' order by c.email;
  return jsonb_build_object('id', bid, 'recipients', n, 'speed', p_speed);
end $$;
revoke all on function public.admin_outreach_send(text, text, text, text, text, text) from public, anon;
grant execute on function public.admin_outreach_send(text, text, text, text, text, text) to authenticated;

-- 6) one preview copy to the owner's own address (same look as the real mail)
create or replace function public.admin_outreach_test(p_title_en text, p_title_bn text, p_body_en text, p_body_bn text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare subj text := coalesce(public._txt(p_title_bn, 160), public._txt(p_title_en, 160)); body text := coalesce(public._txt(p_body_bn, 4000), public._txt(p_body_en, 4000)); em text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if subj is null or body is null then raise exception 'Write the title and the message first'; end if;
  select lower(u.email) into em from auth.users u where u.id = auth.uid();
  if em is null then raise exception 'Sign in again'; end if;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, notif_kind) values (null, em, '[PREVIEW] ' || subj, body, 'outreach_fast', 'outreach');
end $$;
revoke all on function public.admin_outreach_test(text, text, text, text) from public, anon;
grant execute on function public.admin_outreach_test(text, text, text, text) to authenticated;

-- 7) cancel what is still waiting of one send
create or replace function public.admin_outreach_cancel(p_broadcast uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.comp_mail_outbox set status = 'cancelled', error = 'Cancelled by the owner'
   where broadcast_id = p_broadcast and kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'waiting');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.admin_outreach_cancel(uuid) from public, anon;
grant execute on function public.admin_outreach_cancel(uuid) to authenticated;

-- 8) the "stop mail from us" link (public page /unsubscribe?m=<mail id>)
create or replace function public.mail_optout(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare r record; em text;
begin
  if auth.uid() is null and not public.rl_hit('mailoptout', 60, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select o.to_email, o.subject_en into r from public.comp_mail_outbox o where o.id = p_id and o.kind in ('outreach', 'outreach_fast');
  if not found then return false; end if;
  if coalesce(r.subject_en, '') like '[PREVIEW]%' then return true; end if;        -- the owner's own preview: nothing changes
  em := lower(btrim(r.to_email));
  insert into public.mail_suppressions (email, reason, reason_text, hits, last_at) values (em, 'unsubscribed', 'Clicked the stop link in an outreach e-mail', 1, now())
  on conflict (email) do nothing;
  update public.comp_mail_outbox set status = 'skipped', error = 'This person asked to stop mail from us'
   where lower(to_email) = em and status in ('later', 'queued', 'waiting') and lane > 1;
  return true;
end $$;
revoke all on function public.mail_optout(uuid) from public;
grant execute on function public.mail_optout(uuid) to anon, authenticated;
