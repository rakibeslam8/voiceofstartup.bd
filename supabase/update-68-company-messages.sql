-- update-68: company messaging — anyone signed in can message a company owner from the company page; the owner replies;
-- text + images + files; both sides are notified (bell + push); admin sees every conversation, company by company.
--  * tables chat_threads / chat_messages: row-level security ON, NO policies, NO grants — everything goes through the functions below
--  * private storage bucket company-chat (5 MB, images / PDF / office / text only), readable only by the two people in the thread and admin
--  * rate limits: 40 messages / 10 min / person, 300 messages / day / conversation, 8 new conversations / day / person
--  * owner can close (block) a conversation; either side can report; admin can close, reopen, hide a message
--  * the company must be published and have an owner; you cannot message your own company

create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  visitor_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_msg_at timestamptz not null default now(),
  last_sender text check (last_sender in ('visitor', 'owner')),
  last_preview text,
  msg_count int not null default 0,
  visitor_unread int not null default 0,
  owner_unread int not null default 0,
  visitor_seen_id bigint not null default 0,
  owner_seen_id bigint not null default 0,
  blocked_by text check (blocked_by in ('owner', 'admin')),
  blocked_at timestamptz,
  reported_at timestamptz,
  reported_by uuid,
  report_reason text,
  unique (company_id, visitor_id)
);
create index if not exists chat_threads_company_idx on public.chat_threads (company_id, last_msg_at desc);
create index if not exists chat_threads_visitor_idx on public.chat_threads (visitor_id, last_msg_at desc);
create index if not exists chat_threads_last_idx on public.chat_threads (last_msg_at desc) where msg_count > 0;

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  sender_id uuid not null,
  sender_role text not null check (sender_role in ('visitor', 'owner')),
  body text not null default '' check (char_length(body) <= 2000),
  att_path text,
  att_name text,
  att_type text check (att_type in ('image', 'file')),
  att_size int,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  deleted_by uuid,
  check (body <> '' or att_path is not null)
);
create index if not exists chat_messages_thread_idx on public.chat_messages (thread_id, id);
create unique index if not exists chat_messages_att_uniq on public.chat_messages (att_path) where att_path is not null;

alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
revoke all on public.chat_threads, public.chat_messages from anon, authenticated;

-- ---------- helpers (closed to the browser) ----------
create or replace function public._chat_owner(p_company uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select owner_id from public.company_private where company_id = p_company
$$;
revoke all on function public._chat_owner(uuid) from public, anon, authenticated;

create or replace function public._chat_name(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(p.full_name), ''), nullif(split_part(coalesce(p.email, ''), '@', 1), ''), 'Member') from public.profiles p where p.id = p_user
$$;
revoke all on function public._chat_name(uuid) from public, anon, authenticated;

-- storage policies call this one (it must be callable by signed-in people); it only answers yes/no for ONE file name
create or replace function public._chat_file_ok(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select case when split_part(coalesce(p_name, ''), '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    coalesce((select true from public.chat_threads t left join public.company_private cp on cp.company_id = t.company_id
              where t.id = split_part(p_name, '/', 1)::uuid and auth.uid() is not null and (t.visitor_id = auth.uid() or cp.owner_id = auth.uid())), false)
    or public.is_admin()
  else false end
$$;
revoke all on function public._chat_file_ok(text) from public, anon;
grant execute on function public._chat_file_ok(text) to authenticated;

-- ---------- storage bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-chat', 'company-chat', false, 5242880, array[
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types, public = false;

drop policy if exists "Chat people upload" on storage.objects;
drop policy if exists "Chat people read" on storage.objects;
create policy "Chat people upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'company-chat' and public._chat_file_ok(name));
create policy "Chat people read" on storage.objects for select to authenticated
  using (bucket_id = 'company-chat' and public._chat_file_ok(name));

-- ---------- admin alerts: chat kinds ----------
create or replace function public._push_admin_cat(p_kind text)
returns text language sql immutable set search_path = public as $$
  select case
    when p_kind in ('pr_order', 'pr_payment') then 'orders'
    when p_kind = 'payment_submitted' then 'payments'
    when p_kind in ('application_submitted', 'delete_request', 'valuation_request', 'chat_report') then 'companies'
    when p_kind in ('investor_interest', 'investment_proposed', 'investment_confirmed') then 'investors'
    when p_kind in ('new_member', 'account_deleted') then 'members'
    when p_kind = 'new_subscriber' then 'subscribers'
    when p_kind in ('new_review', 'new_comment', 'post_comment') then 'feedback'
    when p_kind = 'app_installed' then 'installs'
    else 'other' end $$;
create or replace function public._push_admin_url(p_kind text)
returns text language sql immutable set search_path = public as $$
  select '/admin' || case p_kind
    when 'pr_order' then '#/pr' when 'pr_payment' then '#/pr'
    when 'payment_submitted' then '#/payments'
    when 'application_submitted' then '#/companies' when 'delete_request' then '#/companies' when 'valuation_request' then '#/valuations'
    when 'investor_interest' then '#/interests' when 'investment_proposed' then '#/deals' when 'investment_confirmed' then '#/deals'
    when 'new_member' then '#/users' when 'account_deleted' then '#/deletions'
    when 'new_subscriber' then '#/subscribers'
    when 'new_review' then '#/reviews' when 'new_comment' then '#/reviews' when 'post_comment' then '#/reviews'
    when 'chat_report' then '#/company-messages'
    when 'app_installed' then '#/dashboard'
    else '' end $$;

-- ---------- people: company page + inbox ----------
-- may anyone message this company?  (anon allowed: the company page shows the button to everybody; sign-in is asked on click)
create or replace function public.chat_company_state(p_company uuid)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); own uuid; tid uuid;
begin
  if not public.rl_hit('chat_state', 200, 600) then return jsonb_build_object('can', false); end if;
  if not exists (select 1 from public.companies where id = p_company and status = 'published' and deleted_at is null) then return jsonb_build_object('can', false); end if;
  own := public._chat_owner(p_company);
  if own is null then return jsonb_build_object('can', false); end if;
  if uid is not null then select id into tid from public.chat_threads where company_id = p_company and visitor_id = uid and msg_count > 0; end if;
  return jsonb_build_object('can', true, 'mine', uid is not null and own = uid, 'thread', tid);
end $fn$;

-- start (or find) my conversation with a company; shows up in lists only after the first message
create or replace function public.chat_open(p_company uuid)
returns uuid language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); own uuid; tid uuid;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('chat_open', 30, 600) then raise exception 'Too many requests — please try again in a few minutes' using errcode = '54000'; end if;
  if not exists (select 1 from public.companies where id = p_company and status = 'published' and deleted_at is null) then raise exception 'Company not found'; end if;
  own := public._chat_owner(p_company);
  if own is null then raise exception 'This company cannot receive messages yet'; end if;
  if own = uid then raise exception 'You cannot message your own company'; end if;
  select id into tid from public.chat_threads where company_id = p_company and visitor_id = uid;
  if tid is null then
    if (select count(*) from public.chat_threads where visitor_id = uid and created_at > now() - interval '1 day') >= 8 then raise exception 'Too many new conversations today — please continue the ones you have' using errcode = '54000'; end if;
    insert into public.chat_threads (company_id, visitor_id) values (p_company, uid) on conflict (company_id, visitor_id) do nothing;
    select id into tid from public.chat_threads where company_id = p_company and visitor_id = uid;
  end if;
  return tid;
end $fn$;

create or replace function public.chat_send(p_thread uuid, p_body text, p_att_path text default null, p_att_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); t public.chat_threads; co public.companies; own uuid; r text; b text; ap text := p_att_path; an text; at text; asz int; mime text;
        mid bigint; other uuid; was_unread int; prev text; nm text; first boolean;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('chat_send', 40, 600) then raise exception 'Too many messages — please wait a few minutes' using errcode = '54000'; end if;
  b := left(btrim(regexp_replace(coalesce(p_body, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g')), 2000);
  select * into t from public.chat_threads where id = p_thread for update;
  if not found then raise exception 'Conversation not found'; end if;
  select * into co from public.companies where id = t.company_id;
  own := public._chat_owner(t.company_id);
  r := case when uid = t.visitor_id then 'visitor' when uid = own then 'owner' end;
  if r is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if co.status <> 'published' or co.deleted_at is not null then raise exception 'This company is not available right now'; end if;
  if t.blocked_by = 'admin' then raise exception 'This conversation was closed by VOSB'; end if;
  if t.blocked_by = 'owner' then raise exception 'This conversation was closed by the company'; end if;
  if ap is not null then
    if ap !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,90}$' or split_part(ap, '/', 1) <> t.id::text then raise exception 'Invalid attachment'; end if;
    select coalesce((o.metadata ->> 'size')::int, 0), coalesce(o.metadata ->> 'mimetype', '') into asz, mime from storage.objects o where o.bucket_id = 'company-chat' and o.name = ap;
    if not found then raise exception 'The file was not uploaded — please try again'; end if;
    if asz <= 0 or asz > 5242880 then raise exception 'File is too big (max 5 MB)'; end if;
    at := case when mime like 'image/%' then 'image' else 'file' end;
    an := nullif(left(regexp_replace(coalesce(p_att_name, 'file'), '[\x00-\x1F/\\<>"]', '', 'g'), 120), '');
    an := coalesce(an, 'file');
  end if;
  if b = '' and ap is null then raise exception 'Write a message or attach a file'; end if;
  if (select count(*) from public.chat_messages where thread_id = t.id and sender_id = uid and created_at > now() - interval '1 day') >= 300 then
    raise exception 'Too many messages in this conversation today — please continue tomorrow' using errcode = '54000'; end if;

  first := t.msg_count = 0;
  was_unread := case when r = 'visitor' then t.owner_unread else t.visitor_unread end;
  insert into public.chat_messages (thread_id, sender_id, sender_role, body, att_path, att_name, att_type, att_size)
  values (t.id, uid, r, b, ap, an, at, asz) returning id into mid;
  prev := left(coalesce(nullif(b, ''), case when at = 'image' then '📷 Photo' else '📎 ' || an end), 140);
  update public.chat_threads set last_msg_at = now(), last_sender = r, last_preview = prev, msg_count = msg_count + 1,
    owner_unread = case when r = 'visitor' then owner_unread + 1 else 0 end, visitor_unread = case when r = 'owner' then visitor_unread + 1 else 0 end,
    owner_seen_id = case when r = 'owner' then mid else owner_seen_id end, visitor_seen_id = case when r = 'visitor' then mid else visitor_seen_id end
    where id = t.id;
  -- tell the other side (one notification per unread streak, so a fast chat does not flood the bell)
  other := case when r = 'visitor' then own else t.visitor_id end;
  if was_unread = 0 and other is not null then
    nm := public._chat_name(uid);
    if r = 'visitor' then
      perform public._notify(other, false, 'chat_message', 'New message about ' || coalesce(co.name, 'your company'), 'নতুন বার্তা — ' || coalesce(co.name_bn, co.name, 'আপনার কোম্পানি'),
        nm || ': ' || left(prev, 100), nm || ': ' || left(prev, 100), '/account#messages/' || t.id, jsonb_build_object('thread', t.id, 'company', t.company_id));
    else
      perform public._notify(other, false, 'chat_message', 'Reply from ' || coalesce(co.name, 'the company'), coalesce(co.name_bn, co.name, 'কোম্পানি') || '-এর উত্তর',
        left(prev, 120), left(prev, 120), '/account#messages/' || t.id, jsonb_build_object('thread', t.id, 'company', t.company_id));
    end if;
  end if;
  if first and r = 'visitor' then
    perform public._notify(null, true, 'chat_new', 'New company message → ' || coalesce(co.name, ''), 'কোম্পানিতে নতুন বার্তা → ' || coalesce(co.name_bn, co.name, ''),
      public._chat_name(uid) || ': ' || left(prev, 100), public._chat_name(uid) || ': ' || left(prev, 100), '/admin#/company-messages', jsonb_build_object('thread', t.id, 'company', t.company_id));
  end if;
  return jsonb_build_object('id', mid, 'thread', t.id);
end $fn$;

-- my conversations (as visitor and as company owner)
create or replace function public.chat_threads_mine()
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  return coalesce((select jsonb_agg(x order by (x ->> 'last_msg_at') desc) from (
    select jsonb_build_object('id', t.id, 'role', case when t.visitor_id = uid then 'visitor' else 'owner' end,
      'company_id', c.id, 'company_name', c.name, 'company_name_bn', c.name_bn, 'company_slug', c.slug, 'company_logo', c.logo_url,
      'other_name', case when t.visitor_id = uid then null else public._chat_name(t.visitor_id) end,
      'other_avatar', case when t.visitor_id = uid then null else (select p.avatar_url from public.profiles p where p.id = t.visitor_id) end,
      'last_msg_at', t.last_msg_at, 'last_sender', t.last_sender, 'last_preview', t.last_preview,
      'unread', case when t.visitor_id = uid then t.visitor_unread else t.owner_unread end, 'blocked_by', t.blocked_by) x
    from public.chat_threads t join public.companies c on c.id = t.company_id
    left join public.company_private cp on cp.company_id = t.company_id
    where t.msg_count > 0 and (t.visitor_id = uid or cp.owner_id = uid)
    order by t.last_msg_at desc limit 100) q), '[]'::jsonb);
end $fn$;

create or replace function public.chat_unread_total()
returns int language plpgsql stable security definer set search_path = public as $fn$
declare uid uuid := auth.uid();
begin
  if uid is null then return 0; end if;
  return coalesce((select sum(case when t.visitor_id = uid then t.visitor_unread else t.owner_unread end)::int
    from public.chat_threads t left join public.company_private cp on cp.company_id = t.company_id
    where t.msg_count > 0 and (t.visitor_id = uid or cp.owner_id = uid)), 0);
end $fn$;

-- one conversation; returns messages after p_after (0 = all, newest 200) and marks them as read for me
create or replace function public.chat_get(p_thread uuid, p_after bigint default 0)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); t public.chat_threads; c public.companies; own uuid; r text; mx bigint; msgs jsonb;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('chat_get', 600, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into t from public.chat_threads where id = p_thread;
  if not found then raise exception 'Conversation not found'; end if;
  own := public._chat_owner(t.company_id);
  r := case when uid = t.visitor_id then 'visitor' when uid = own then 'owner' end;
  if r is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into c from public.companies where id = t.company_id;
  select coalesce(jsonb_agg(m order by m.id), '[]'::jsonb) into msgs from (
    select x.id, x.sender_role as role, case when x.deleted_at is null then x.body else '' end as body, case when x.deleted_at is null then x.att_path end as att_path,
           case when x.deleted_at is null then x.att_name end as att_name, case when x.deleted_at is null then x.att_type end as att_type,
           case when x.deleted_at is null then x.att_size end as att_size, x.created_at as at, (x.deleted_at is not null) as removed
    from public.chat_messages x where x.thread_id = t.id and x.id > greatest(coalesce(p_after, 0), 0) order by x.id desc limit 200) m;
  select max(id) into mx from public.chat_messages where thread_id = t.id;
  if mx is not null then
    if r = 'visitor' and (t.visitor_unread > 0 or t.visitor_seen_id < mx) then update public.chat_threads set visitor_unread = 0, visitor_seen_id = mx where id = t.id; t.visitor_seen_id := mx; end if;
    if r = 'owner' and (t.owner_unread > 0 or t.owner_seen_id < mx) then update public.chat_threads set owner_unread = 0, owner_seen_id = mx where id = t.id; t.owner_seen_id := mx; end if;
  end if;
  return jsonb_build_object('role', r, 'messages', msgs,
    'company', jsonb_build_object('id', c.id, 'name', c.name, 'name_bn', c.name_bn, 'slug', c.slug, 'logo', c.logo_url, 'available', c.status = 'published' and c.deleted_at is null),
    'other', case when r = 'visitor' then null else jsonb_build_object('name', public._chat_name(t.visitor_id), 'avatar', (select p.avatar_url from public.profiles p where p.id = t.visitor_id), 'type', (select p.user_type from public.profiles p where p.id = t.visitor_id)) end,
    'other_seen', case when r = 'visitor' then t.owner_seen_id else t.visitor_seen_id end,
    'blocked_by', t.blocked_by, 'reported', t.reported_at is not null);
end $fn$;

-- the company owner closes / reopens a conversation (a closure by VOSB cannot be changed by the owner)
create or replace function public.chat_set_blocked(p_thread uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); t public.chat_threads;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  select * into t from public.chat_threads where id = p_thread;
  if not found or public._chat_owner(t.company_id) is distinct from uid then raise exception 'Not allowed' using errcode = '42501'; end if;
  if t.blocked_by = 'admin' then raise exception 'This conversation was closed by VOSB'; end if;
  update public.chat_threads set blocked_by = case when p_blocked then 'owner' end, blocked_at = case when p_blocked then now() end where id = t.id;
end $fn$;

create or replace function public.chat_report(p_thread uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $fn$
declare uid uuid := auth.uid(); t public.chat_threads; co public.companies; rs text := public._txt(p_reason, 300);
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('chat_report', 10, 3600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into t from public.chat_threads where id = p_thread;
  if not found or (uid <> t.visitor_id and public._chat_owner(t.company_id) is distinct from uid) then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.chat_threads set reported_at = now(), reported_by = uid, report_reason = coalesce(rs, 'No reason given') where id = t.id;
  select * into co from public.companies where id = t.company_id;
  perform public._notify(null, true, 'chat_report', 'Message reported → ' || coalesce(co.name, ''), 'বার্তা রিপোর্ট → ' || coalesce(co.name_bn, co.name, ''), coalesce(rs, 'No reason given'), coalesce(rs, 'কারণ দেওয়া হয়নি'), '/admin#/company-messages', jsonb_build_object('thread', t.id));
end $fn$;

-- ---------- admin: every conversation, company by company ----------
create or replace function public.admin_chat_overview(p_q text default null, p_limit int default 60, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'totals', jsonb_build_object('threads', (select count(*) from public.chat_threads where msg_count > 0), 'messages', (select count(*) from public.chat_messages),
      'companies', (select count(distinct company_id) from public.chat_threads where msg_count > 0),
      'reported', (select count(*) from public.chat_threads where reported_at is not null), 'closed', (select count(*) from public.chat_threads where blocked_by is not null)),
    'companies', coalesce((select jsonb_agg(x order by (x ->> 'last_at') desc) from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'logo', c.logo_url, 'status', c.status,
        'owner_name', coalesce(cp.owner_name, public._chat_name(cp.owner_id)), 'owner_email', coalesce(cp.owner_email, (select p.email from public.profiles p where p.id = cp.owner_id)),
        'threads', count(*), 'messages', sum(t.msg_count), 'last_at', max(t.last_msg_at),
        'owner_unread', sum(t.owner_unread), 'reported', count(*) filter (where t.reported_at is not null), 'closed', count(*) filter (where t.blocked_by is not null)) x
      from public.chat_threads t join public.companies c on c.id = t.company_id left join public.company_private cp on cp.company_id = c.id
      where t.msg_count > 0 and (q is null or c.name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%' or exists (select 1 from public.profiles pv where pv.id = t.visitor_id and (pv.full_name ilike '%' || replace(replace(q, '%', ''), '_', '') || '%' or pv.email ilike '%' || replace(replace(q, '%', ''), '_', '') || '%')))
      group by c.id, c.name, c.slug, c.logo_url, c.status, cp.owner_name, cp.owner_email, cp.owner_id
      order by max(t.last_msg_at) desc limit least(greatest(coalesce(p_limit, 60), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) s), '[]'::jsonb));
end $fn$;

create or replace function public.admin_chat_threads(p_company uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'company', (select jsonb_build_object('id', c.id, 'name', c.name, 'slug', c.slug, 'logo', c.logo_url, 'status', c.status,
        'owner_name', coalesce(cp.owner_name, public._chat_name(cp.owner_id)), 'owner_email', coalesce(cp.owner_email, (select p.email from public.profiles p where p.id = cp.owner_id)))
      from public.companies c left join public.company_private cp on cp.company_id = c.id where c.id = p_company),
    'threads', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'visitor_id', t.visitor_id, 'visitor_name', public._chat_name(t.visitor_id),
        'visitor_email', (select p.email from public.profiles p where p.id = t.visitor_id), 'visitor_type', (select p.user_type from public.profiles p where p.id = t.visitor_id),
        'msg_count', t.msg_count, 'last_msg_at', t.last_msg_at, 'last_sender', t.last_sender, 'last_preview', t.last_preview, 'created_at', t.created_at,
        'owner_unread', t.owner_unread, 'visitor_unread', t.visitor_unread, 'blocked_by', t.blocked_by, 'reported_at', t.reported_at, 'report_reason', t.report_reason) order by t.last_msg_at desc)
      from public.chat_threads t where t.company_id = p_company and t.msg_count > 0), '[]'::jsonb));
end $fn$;

create or replace function public.admin_chat_messages(p_thread uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
declare t public.chat_threads;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from public.chat_threads where id = p_thread;
  if not found then raise exception 'Conversation not found'; end if;
  return jsonb_build_object(
    'thread', jsonb_build_object('id', t.id, 'company_id', t.company_id, 'company_name', (select c.name from public.companies c where c.id = t.company_id),
      'visitor_id', t.visitor_id, 'visitor_name', public._chat_name(t.visitor_id), 'visitor_email', (select p.email from public.profiles p where p.id = t.visitor_id),
      'owner_name', public._chat_name(public._chat_owner(t.company_id)), 'blocked_by', t.blocked_by, 'reported_at', t.reported_at, 'report_reason', t.report_reason,
      'created_at', t.created_at, 'msg_count', t.msg_count),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'role', m.sender_role, 'body', m.body, 'att_path', m.att_path, 'att_name', m.att_name, 'att_type', m.att_type,
        'att_size', m.att_size, 'at', m.created_at, 'removed', m.deleted_at is not null) order by m.id) from public.chat_messages m where m.thread_id = t.id), '[]'::jsonb));
end $fn$;

create or replace function public.admin_chat_hide_message(p_id bigint, p_hidden boolean default true)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.chat_messages set deleted_at = case when coalesce(p_hidden, true) then now() end, deleted_by = case when coalesce(p_hidden, true) then auth.uid() end where id = p_id;
end $fn$;

create or replace function public.admin_chat_set_blocked(p_thread uuid, p_blocked boolean)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.chat_threads set blocked_by = case when p_blocked then 'admin' end, blocked_at = case when p_blocked then now() end where id = p_thread;
end $fn$;

create or replace function public.admin_chat_clear_report(p_thread uuid)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.chat_threads set reported_at = null, reported_by = null, report_reason = null where id = p_thread;
end $fn$;

-- grants: only what the browser needs
revoke all on function public.chat_company_state(uuid), public.chat_open(uuid), public.chat_send(uuid, text, text, text), public.chat_threads_mine(), public.chat_unread_total(),
  public.chat_get(uuid, bigint), public.chat_set_blocked(uuid, boolean), public.chat_report(uuid, text),
  public.admin_chat_overview(text, int, int), public.admin_chat_threads(uuid), public.admin_chat_messages(uuid), public.admin_chat_hide_message(bigint, boolean),
  public.admin_chat_set_blocked(uuid, boolean), public.admin_chat_clear_report(uuid) from public, anon, authenticated;
grant execute on function public.chat_company_state(uuid) to anon, authenticated;
grant execute on function public.chat_open(uuid), public.chat_send(uuid, text, text, text), public.chat_threads_mine(), public.chat_unread_total(),
  public.chat_get(uuid, bigint), public.chat_set_blocked(uuid, boolean), public.chat_report(uuid, text),
  public.admin_chat_overview(text, int, int), public.admin_chat_threads(uuid), public.admin_chat_messages(uuid), public.admin_chat_hide_message(bigint, boolean),
  public.admin_chat_set_blocked(uuid, boolean), public.admin_chat_clear_report(uuid) to authenticated;
