-- update-202: Mail center
--   (1) "already mailed" protection: people who got an outreach letter in the last 30 days are skipped (owner can switch it off)
--   (2) schedule a letter send for later (up to 7 days ahead)
--   (3) saved address lists
--   (4) results of one send (delivered / bounced / blocked / stopped / waiting / problems)
--   (5) reopen a sent mail's text to send it to more new people
-- Owner request 25 Dec 2026 23:51. Everything rides on the existing pipeline: lanes, daily limit, suppression list, cancel.

-- 0) columns
alter table public.comp_mail_outbox add column if not exists not_before timestamptz;      -- "do not release before this time" (scheduled sends)
alter table public.mail_broadcasts add column if not exists scheduled_for timestamptz;

-- patch helper (each patch fails loudly if the text is not found)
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
  -- the minute worker does not release scheduled mail before its time
  perform pg_temp._patch('public.comp_mail_tick()'::regprocedure, $q$status = 'later' and lane = 2 order by created_at$q$, $q$status = 'later' and lane = 2 and (not_before is null or not_before <= now()) order by created_at$q$);
  perform pg_temp._patch('public.comp_mail_tick()'::regprocedure, $q$status = 'later' and lane = 3 order by created_at$q$, $q$status = 'later' and lane = 3 and (not_before is null or not_before <= now()) order by created_at$q$);
  -- the list of sent updates shows when a send is scheduled
  perform pg_temp._patch('public.admin_mail_broadcasts()'::regprocedure, $q$b.title_bn, b.send_email,$q$, $q$b.title_bn, b.send_email, b.scheduled_for,$q$);
end $$;

-- "Send now" (urgent) also clears a schedule
create or replace function public.admin_mail_make_urgent(p_broadcast uuid) returns jsonb
language plpgsql security definer set search_path = public, vault, auth as $$
declare n int; skipped int; room int; sec text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if (select count(*) from public.comp_mail_outbox where broadcast_id = p_broadcast and status in ('later', 'queued', 'waiting')) > 100 then
    raise exception 'Urgent is for up to 100 people at a time (it goes before invoices and payments). Use the Faster speed for bigger lists.';
  end if;
  update public.comp_mail_outbox set status = 'skipped', error = 'This address bounced, was blocked, marked spam or unsubscribed, so it was not sent'
   where broadcast_id = p_broadcast and status in ('later', 'queued') and public._mail_suppressed(to_email, 2);
  get diagnostics skipped = row_count;
  update public.comp_mail_outbox set lane = 0, status = 'queued', error = null, not_before = null
   where broadcast_id = p_broadcast and status in ('later', 'queued');
  get diagnostics n = row_count;
  room := public._mail_daily_limit() - public.mail_sent_24h();
  if n > 0 then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
  return jsonb_build_object('urgent', n, 'skipped', skipped, 'room_today', greatest(room, 0));
end $$;
revoke all on function public.admin_mail_make_urgent(uuid) from public, anon;
grant execute on function public.admin_mail_make_urgent(uuid) to authenticated;

-- 1) who was already mailed (closed helper): outreach letters in the last N days, not counting the owner's own previews
create or replace function public._outreach_recent(p_days int default 30) returns table (email text)
language sql stable security definer set search_path = public as $$
  select distinct lower(btrim(o.to_email)) from public.comp_mail_outbox o
   where o.kind in ('outreach', 'outreach_fast') and o.status in ('sent', 'queued', 'sending', 'later', 'waiting')
     and coalesce(o.subject_en, '') not like '[PREVIEW]%' and o.created_at > now() - make_interval(days => greatest(coalesce(p_days, 30), 1)) $$;
revoke all on function public._outreach_recent(int) from public, anon, authenticated;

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
    'outside_n', (select count(*) from public._outreach_classify(p_text) where cls = 'outside'),
    'recent_n', (select count(*) from public._outreach_classify(p_text) c where c.cls in ('outside', 'member') and c.email in (select email from public._outreach_recent(30))),
    'recent', coalesce((select jsonb_agg(email) from (select c.email from public._outreach_classify(p_text) c where c.cls in ('outside', 'member') and c.email in (select email from public._outreach_recent(30)) order by c.email limit 30) s), '[]'::jsonb)) into j;
  return j;
end $$;
revoke all on function public.admin_outreach_check(text) from public, anon;
grant execute on function public.admin_outreach_check(text) to authenticated;

-- 2) send: skip people mailed in the last 30 days (default on) and optionally hold until a time
drop function if exists public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text);
create or replace function public.admin_outreach_send(p_text text, p_title_en text, p_title_bn text, p_body_en text, p_body_bn text,
  p_speed text default 'normal', p_members boolean default false, p_skip uuid[] default '{}', p_subject text default null,
  p_skip_recent boolean default true, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 4000); bb text := public._txt(p_body_bn, 4000);
  sj text := public._txt(p_subject, 190);
  subj text; body text; n int; skr int; bid uuid; waiting int; kd text; sched timestamptz;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_speed not in ('normal', 'fast') then raise exception 'Choose the speed'; end if;
  subj := coalesce(sj, tb, te); body := coalesce(bb, be);
  if subj is null then raise exception 'Write the e-mail subject (or a title)'; end if;
  if body is null then raise exception 'Write the message'; end if;
  if p_at is not null and p_at > now() + interval '1 minute' then
    if p_at > now() + interval '7 days' then raise exception 'You can schedule up to 7 days ahead'; end if;
    sched := p_at;
  end if;
  select count(*) into n from public._outreach_classify(p_text) c
   where (c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}')))))
     and (not coalesce(p_skip_recent, true) or c.email not in (select r.email from public._outreach_recent(30) r));
  select count(*) into skr from public._outreach_classify(p_text) c
   where (c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}')))))
     and coalesce(p_skip_recent, true) and c.email in (select r.email from public._outreach_recent(30) r);
  if n = 0 then raise exception 'There is nobody to send to (bounced, stopped and wrong addresses are left out%)', case when skr > 0 then ', and ' || skr || ' already got a mail from us in the last 30 days' else '' end; end if;
  if n > 2000 then raise exception 'That is % addresses — more than 2000 in one send. Paste a smaller list.', n; end if;
  select count(*) into waiting from public.comp_mail_outbox where kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'sending', 'waiting');
  if waiting + n > 4000 then raise exception 'Too many outreach e-mails are already waiting (%). Let them go out first or cancel some.', waiting; end if;
  kd := case when p_speed = 'fast' then 'outreach_fast' else 'outreach' end;
  insert into public.mail_broadcasts (audience, recipients, title_en, title_bn, body_en, body_bn, link, send_email, scheduled_for)
  values ('outside', n, coalesce(sj, te), coalesce(sj, tb), be, bb, null, true, sched) returning id into bid;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, broadcast_id, notif_kind, not_before)
  select null, c.email, subj, body, kd, bid, 'outreach', sched from public._outreach_classify(p_text) c
   where (c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}')))))
     and (not coalesce(p_skip_recent, true) or c.email not in (select r.email from public._outreach_recent(30) r)) order by c.email;
  return jsonb_build_object('id', bid, 'recipients', n, 'speed', p_speed, 'skipped_recent', skr, 'scheduled_for', sched);
end $$;
revoke all on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text, boolean, timestamptz) from public, anon;
grant execute on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text, boolean, timestamptz) to authenticated;

-- 3) saved address lists (tables locked: RLS on, no policies, no browser grants)
create table if not exists public.mail_lists (
  id uuid primary key default gen_random_uuid(), name text not null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.mail_list_emails (
  list_id uuid not null references public.mail_lists(id) on delete cascade, email text not null, primary key (list_id, email));
alter table public.mail_lists enable row level security;
alter table public.mail_list_emails enable row level security;
revoke all on table public.mail_lists, public.mail_list_emails from public, anon, authenticated;

create or replace function public.admin_mail_list_save(p_name text, p_text text, p_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare nm text := left(btrim(coalesce(p_name, '')), 80); lid uuid; n int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if nm = '' then raise exception 'Give the list a name'; end if;
  select count(*) into n from public._outreach_classify(p_text) where cls <> 'invalid';
  if n = 0 then raise exception 'There are no valid addresses to save'; end if;
  if n > 5000 then raise exception 'A list can hold up to 5000 addresses (this has %)', n; end if;
  if p_id is not null and exists (select 1 from public.mail_lists where id = p_id) then
    lid := p_id; update public.mail_lists set name = nm, updated_at = now() where id = lid; delete from public.mail_list_emails where list_id = lid;
  else
    if (select count(*) from public.mail_lists) >= 30 then raise exception 'You have 30 lists already. Delete one first.'; end if;
    insert into public.mail_lists (name) values (nm) returning id into lid;
  end if;
  insert into public.mail_list_emails (list_id, email) select lid, c.email from public._outreach_classify(p_text) c where c.cls <> 'invalid' on conflict do nothing;
  return jsonb_build_object('id', lid, 'count', n);
end $$;

create or replace function public.admin_mail_lists() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'updated_at', l.updated_at,
           'count', (select count(*) from public.mail_list_emails e where e.list_id = l.id)) order by l.updated_at desc) from public.mail_lists l), '[]'::jsonb);
end $$;

create or replace function public.admin_mail_list_get(p_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select string_agg(email, E'\n' order by email) from public.mail_list_emails where list_id = p_id), '');
end $$;

create or replace function public.admin_mail_list_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.mail_lists where id = p_id;
end $$;

-- 4) results of one send
create or replace function public.admin_send_results(p_broadcast uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare j jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'total', count(*),
    'sent', count(*) filter (where status = 'sent'),
    'delivered', count(*) filter (where delivery = 'delivered'),
    'soft_bounce', count(*) filter (where delivery = 'soft_bounce'),
    'hard_bounce', count(*) filter (where delivery = 'hard_bounce'),
    'blocked', count(*) filter (where delivery = 'blocked'),
    'spam', count(*) filter (where delivery = 'spam'),
    'stopped', count(*) filter (where delivery = 'unsubscribed' or (status = 'skipped' and (error ilike '%unsubscribed%' or error ilike '%asked to stop%'))),
    'skipped', count(*) filter (where status = 'skipped'),
    'failed', count(*) filter (where status = 'failed'),
    'expired', count(*) filter (where status = 'expired'),
    'cancelled', count(*) filter (where status = 'cancelled'),
    'waiting', count(*) filter (where status in ('queued', 'sending', 'waiting', 'later')),
    'scheduled_for', (select b.scheduled_for from public.mail_broadcasts b where b.id = p_broadcast),
    'problems', coalesce((select jsonb_agg(jsonb_build_object('email', p.to_email, 'status', p.status, 'delivery', p.delivery, 'error', left(p.error, 120)))
        from (select * from public.comp_mail_outbox o where o.broadcast_id = p_broadcast
               and (o.delivery in ('soft_bounce', 'hard_bounce', 'blocked', 'spam', 'invalid_email', 'unsubscribed') or o.status in ('failed', 'skipped', 'expired'))
              order by o.to_email limit 50) p), '[]'::jsonb)) into j
  from public.comp_mail_outbox where broadcast_id = p_broadcast;
  return j;
end $$;

-- 5) the text of a sent update, to send it to more people
create or replace function public.admin_mail_broadcast_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare j jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object('id', b.id, 'audience', b.audience, 'title_en', b.title_en, 'title_bn', b.title_bn, 'body_en', b.body_en, 'body_bn', b.body_bn,
    'link', b.link, 'send_email', b.send_email, 'scheduled_for', b.scheduled_for) into j from public.mail_broadcasts b where b.id = p_id;
  if j is null then raise exception 'That update was not found'; end if;
  return j;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_mail_list_save(text,text,uuid)', 'admin_mail_lists()', 'admin_mail_list_get(uuid)', 'admin_mail_list_delete(uuid)', 'admin_send_results(uuid)', 'admin_mail_broadcast_get(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
