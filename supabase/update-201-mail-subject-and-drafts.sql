-- update-201: Mail center (1) a real SUBJECT for the letter e-mail sent to pasted addresses, (2) saved DRAFTS (kept on the server, so the
-- owner can start on the phone and finish on the iPad). Owner request 25 Dec 2026 23:30.
-- Drafts: table with RLS on and no policies and no browser grants; only the admin RPCs below can touch it (each checks is_admin()).

-- 1) subject for the letter e-mail (empty = the Bangla title, then the English title, as before)
drop function if exists public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[]);
create or replace function public.admin_outreach_send(p_text text, p_title_en text, p_title_bn text, p_body_en text, p_body_bn text,
  p_speed text default 'normal', p_members boolean default false, p_skip uuid[] default '{}', p_subject text default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 4000); bb text := public._txt(p_body_bn, 4000);
  sj text := public._txt(p_subject, 190);
  subj text; body text; n int; bid uuid; waiting int; kd text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_speed not in ('normal', 'fast') then raise exception 'Choose the speed'; end if;
  subj := coalesce(sj, tb, te); body := coalesce(bb, be);
  if subj is null then raise exception 'Write the e-mail subject (or a title)'; end if;
  if body is null then raise exception 'Write the message'; end if;
  select count(*) into n from public._outreach_classify(p_text) c
   where c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}'))));
  if n = 0 then raise exception 'There is nobody to send to (bounced, stopped and wrong addresses are left out)'; end if;
  if n > 2000 then raise exception 'That is % addresses — more than 2000 in one send. Paste a smaller list.', n; end if;
  select count(*) into waiting from public.comp_mail_outbox where kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'sending', 'waiting');
  if waiting + n > 4000 then raise exception 'Too many outreach e-mails are already waiting (%). Let them go out first or cancel some.', waiting; end if;
  kd := case when p_speed = 'fast' then 'outreach_fast' else 'outreach' end;
  insert into public.mail_broadcasts (audience, recipients, title_en, title_bn, body_en, body_bn, link, send_email)
  values ('outside', n, coalesce(sj, te), coalesce(sj, tb), be, bb, null, true) returning id into bid;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, broadcast_id, notif_kind)
  select null, c.email, subj, body, kd, bid, 'outreach' from public._outreach_classify(p_text) c
   where c.cls = 'outside' or (coalesce(p_members, false) and c.cls = 'member' and not (c.uid = any (coalesce(p_skip, '{}')))) order by c.email;
  return jsonb_build_object('id', bid, 'recipients', n, 'speed', p_speed);
end $$;
revoke all on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text) from public, anon;
grant execute on function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text) to authenticated;

drop function if exists public.admin_outreach_test(text, text, text, text);
create or replace function public.admin_outreach_test(p_title_en text, p_title_bn text, p_body_en text, p_body_bn text, p_subject text default null) returns void
language plpgsql security definer set search_path = public, auth as $$
declare subj text := coalesce(public._txt(p_subject, 190), public._txt(p_title_bn, 160), public._txt(p_title_en, 160)); body text := coalesce(public._txt(p_body_bn, 4000), public._txt(p_body_en, 4000)); em text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if subj is null or body is null then raise exception 'Write the subject and the message first'; end if;
  select lower(u.email) into em from auth.users u where u.id = auth.uid();
  if em is null then raise exception 'Sign in again'; end if;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, body_en, kind, notif_kind) values (null, em, '[PREVIEW] ' || subj, body, 'outreach_fast', 'outreach');
end $$;
revoke all on function public.admin_outreach_test(text, text, text, text, text) from public, anon;
grant execute on function public.admin_outreach_test(text, text, text, text, text) to authenticated;

-- 2) saved drafts
create table if not exists public.mail_drafts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table public.mail_drafts enable row level security;
revoke all on table public.mail_drafts from public, anon, authenticated;

create or replace function public.admin_mail_draft_save(p_id uuid, p_name text, p_data jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare nm text := left(btrim(coalesce(p_name, '')), 120); rid uuid;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'Nothing to save'; end if;
  if length(p_data::text) > 300000 then raise exception 'This draft is too big to save (more than about 300 KB)'; end if;
  if nm = '' then nm := '(no title)'; end if;
  if p_id is not null and exists (select 1 from public.mail_drafts where id = p_id) then
    update public.mail_drafts set name = nm, data = p_data, updated_at = now() where id = p_id returning id into rid;
  else
    if (select count(*) from public.mail_drafts) >= 50 then raise exception 'You have 50 drafts already. Delete some first.'; end if;
    insert into public.mail_drafts (name, data) values (nm, p_data) returning id into rid;
  end if;
  return rid;
end $$;

create or replace function public.admin_mail_draft_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'updated_at', d.updated_at, 'data', d.data) order by d.updated_at desc)
                     from (select * from public.mail_drafts order by updated_at desc limit 50) d), '[]'::jsonb);
end $$;

create or replace function public.admin_mail_draft_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.mail_drafts where id = p_id;
end $$;

revoke all on function public.admin_mail_draft_save(uuid, text, jsonb) from public, anon;
revoke all on function public.admin_mail_draft_list() from public, anon;
revoke all on function public.admin_mail_draft_delete(uuid) from public, anon;
grant execute on function public.admin_mail_draft_save(uuid, text, jsonb) to authenticated;
grant execute on function public.admin_mail_draft_list() to authenticated;
grant execute on function public.admin_mail_draft_delete(uuid) to authenticated;
