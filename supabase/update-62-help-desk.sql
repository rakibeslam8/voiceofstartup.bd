-- update-62: Help desk for the Competition, List-your-company and Ads & PR pages (APPLIED live 8 Dec 2026).
-- Parts: 62a tables · 62b public functions (visitor chat) · 62c admin functions · 62d help_contact. The automatic FAQ answers are in update-62b-help-faq-seed.sql.
-- Browser roles never touch help_threads / help_messages directly (no grants, no policies): only the functions below.

-- 8 Dec 2026 — Help desk: pop-up chat on /competition, /list-your-company and /pr only.
-- Visitors (signed in or not) write or tap a question; the bot answers from the FAQ in Bangla or English; anything it cannot answer goes to the admin inbox.
-------------------------------------------------------------------- 62a · tables, rules, starter FAQ
create table if not exists public.help_threads (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid references auth.users (id) on delete set null,
  page text not null check (page in ('competition', 'list-your-company', 'pr')),
  lang text not null default 'bn' check (lang in ('bn', 'en')),
  name text check (char_length(name) <= 80),
  contact text check (char_length(contact) <= 120),
  topic text check (char_length(topic) <= 40),
  status text not null default 'bot' check (status in ('bot', 'needs_admin', 'answered', 'resolved', 'spam')),
  admin_unread boolean not null default false,
  user_unread boolean not null default false,
  admin_note text check (char_length(admin_note) <= 1000),
  rating smallint check (rating in (-1, 1)),
  msg_count int not null default 0,
  created_at timestamptz not null default now(),
  last_msg_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists help_threads_status_idx on public.help_threads (status, last_msg_at desc);
create index if not exists help_threads_user_idx on public.help_threads (user_id) where user_id is not null;
create table if not exists public.help_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.help_threads (id) on delete cascade,
  sender text not null check (sender in ('user', 'bot', 'admin')),
  body text not null check (char_length(body) between 1 and 3000),
  faq_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists help_messages_thread_idx on public.help_messages (thread_id, id);
create table if not exists public.help_faq (
  id uuid primary key default gen_random_uuid(),
  topic text not null check (char_length(topic) between 2 and 40),
  pages text[] not null default '{}',
  q_en text not null check (char_length(q_en) between 3 and 200),
  q_bn text not null check (char_length(q_bn) between 3 and 200),
  a_en text not null check (char_length(a_en) between 3 and 1500),
  a_bn text not null check (char_length(a_bn) between 3 and 1500),
  kw text[] not null default '{}',
  sort int not null default 100,
  show_chip boolean not null default true,
  active boolean not null default true,
  hits int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.help_threads enable row level security;
alter table public.help_messages enable row level security;
alter table public.help_faq enable row level security;
-- no policies and no grants on threads / messages: the browser can only use the functions below. The admin edits FAQs directly.
drop policy if exists help_faq_admin on public.help_faq;
create policy help_faq_admin on public.help_faq for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.help_threads, public.help_messages, public.help_faq from anon, authenticated;
grant select, insert, update, delete on public.help_faq to authenticated;
drop trigger if exists help_faq_touch on public.help_faq;
create trigger help_faq_touch before update on public.help_faq for each row execute function public.touch_updated_at();
insert into public.site_settings (key, value) values ('help_desk', jsonb_build_object('enabled', true, 'pages', jsonb_build_object('competition', true, 'list-your-company', true, 'pr', true))) on conflict (key) do nothing;

-------------------------------------------------------------------- 62b · what the visitor's browser may call
create or replace function public._help_hash(p_token text) returns text
language plpgsql immutable set search_path = public as $$
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9]{24,64}$' then raise exception 'Invalid session'; end if;
  return encode(sha256(convert_to(p_token, 'utf8')), 'hex');
end $$;
revoke all on function public._help_hash(text) from public, anon, authenticated;

create or replace function public.help_config() returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.rl_hit('help_cfg', 120, 600) then return jsonb_build_object('enabled', false); end if;
  select value into v from public.site_settings where key = 'help_desk';
  v := coalesce(v, '{}'::jsonb);
  return jsonb_build_object('enabled', coalesce((v ->> 'enabled')::boolean, true),
    'pages', coalesce(v -> 'pages', jsonb_build_object('competition', true, 'list-your-company', true, 'pr', true)),
    'hours_en', nullif(v ->> 'hours_en', ''), 'hours_bn', nullif(v ->> 'hours_bn', ''));
end $$;
revoke all on function public.help_config() from public;
grant execute on function public.help_config() to anon, authenticated;

create or replace function public.help_faq_list(p_page text) returns table (id uuid, topic text, q_en text, q_bn text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.rl_hit('help_faq', 120, 600) then return; end if;
  return query select f.id, f.topic, f.q_en, f.q_bn from public.help_faq f
    where f.active and f.show_chip and (cardinality(f.pages) = 0 or p_page = any (f.pages)) order by f.sort, f.created_at limit 8;
end $$;
revoke all on function public.help_faq_list(text) from public;
grant execute on function public.help_faq_list(text) to anon, authenticated;

create or replace function public.help_ask(p_token text, p_page text, p_lang text, p_text text default null, p_faq uuid default null, p_human boolean default false, p_name text default null, p_contact text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  h text := public._help_hash(p_token); uid uuid := auth.uid();
  t public.help_threads; f public.help_faq; best public.help_faq; bs int := 0; sc int; k text;
  txt text; lg text; low text; nm text; ct text; reply text; esc boolean := false; human boolean := coalesce(p_human, false);
  convo boolean; was_unread boolean; since bigint; cneed boolean := false; mode text;
begin
  if not public.rl_hit('help_ask', 30, 600) then raise exception 'Too many messages — please wait a few minutes and try again' using errcode = '54000'; end if;
  if p_page is null or p_page not in ('competition', 'list-your-company', 'pr') then raise exception 'Invalid page'; end if;
  txt := left(btrim(regexp_replace(coalesce(p_text, ''), '[\x01-\x08\x0B\x0C\x0E-\x1F]', '', 'g')), 1500);
  lg := case when txt ~ '[ঀ-৿]' then 'bn' when p_lang in ('bn', 'en') then p_lang else 'bn' end;
  nm := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[\x01-\x1F]', '', 'g')), 80), '');
  ct := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '[\s-]', '', 'g'), '');
  if ct is not null then
    if ct ~* '^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$' then ct := lower(ct);
    elsif ct ~ '^(\+?88)?01[3-9][0-9]{8}$' then ct := regexp_replace(ct, '^\+?88', '');
    else raise exception 'Enter a valid email or mobile number (01XXXXXXXXX)'; end if;
  end if;
  if p_faq is not null then
    select * into f from public.help_faq where id = p_faq and active;
    if not found then raise exception 'This question is no longer available'; end if;
    txt := case lg when 'bn' then f.q_bn else f.q_en end;
  end if;
  if txt = '' and human then txt := case lg when 'bn' then 'আমি টিমের সাথে কথা বলতে চাই।' else 'I would like to talk to the team.' end; end if;
  if txt = '' then raise exception 'Please write your message'; end if;

  select * into t from public.help_threads where token_hash = h;
  if not found then
    insert into public.help_threads (token_hash, user_id, page, lang, name, contact) values (h, uid, p_page, lg, nm, ct) returning * into t;
  else
    update public.help_threads set user_id = coalesce(user_id, uid), name = coalesce(nm, name), contact = coalesce(ct, contact), page = p_page, lang = lg where id = t.id returning * into t;
  end if;
  if t.status = 'spam' then return jsonb_build_object('status', 'spam', 'messages', '[]'::jsonb, 'contact_needed', false); end if;
  if (select count(*) from public.help_messages where thread_id = t.id and sender = 'user' and created_at > now() - interval '1 day') >= 60 then
    raise exception 'Too many messages today — please wait or write to us by email' using errcode = '54000'; end if;
  select coalesce(max(id), 0) into since from public.help_messages where thread_id = t.id;
  insert into public.help_messages (thread_id, sender, body, faq_id) values (t.id, 'user', txt, p_faq);
  low := lower(txt);
  was_unread := t.admin_unread;
  convo := t.status in ('needs_admin', 'answered') or (t.status = 'resolved' and exists (select 1 from public.help_messages where thread_id = t.id and sender = 'admin'));
  if not human and p_faq is null and low ~ '(admin|human|real person|a person|an agent|support team|talk to|speak to|call me|phone call|contact you|এডমিন|অ্যাডমিন|এ্যাডমিন|মানুষ|কথা বলতে|কথা বলব|কল করুন|কল দিন|ফোন করুন|যোগাযোগ করতে)' then human := true; end if;

  if p_faq is not null then mode := 'faq';
  elsif human then mode := 'human';
  elsif convo and low ~ '^(thanks|thank you|thx|ty|ধন্যবাদ|শুকরিয়া|ধন্যবাদ।)[ !.।]*$' then mode := 'quiet';
  elsif convo then mode := 'convo';
  elsif low ~ '^(hi|hello|hey|hlw|salam|assalamu alaikum|assalamualaikum|সালাম|আসসালামু আলাইকুম|হ্যালো|হাই|হেলো)[ !.।]*$' then mode := 'hello';
  elsif low ~ '^(thanks|thank you|thx|ty|ok thanks|ধন্যবাদ|শুকরিয়া)[ !.।]*$' then mode := 'thanks';
  else
    mode := 'match';
    for f in select * from public.help_faq where active and (cardinality(pages) = 0 or p_page = any (pages)) loop
      sc := 0;
      foreach k in array f.kw loop
        if k <> '' and position(k in low) > 0 then sc := sc + case when char_length(k) >= 6 then 3 when char_length(k) >= 3 then 2 else 1 end; end if;
      end loop;
      if sc > 0 and cardinality(f.pages) > 0 then sc := sc + 1; end if;
      if sc > bs then bs := sc; best := f; end if;
    end loop;
    if bs < 2 then mode := 'nomatch'; end if;
  end if;

  if mode = 'faq' then
    reply := case lg when 'bn' then f.a_bn else f.a_en end; best := f;
    update public.help_faq set hits = hits + 1 where id = f.id;
  elsif mode = 'match' then
    reply := case lg when 'bn' then best.a_bn else best.a_en end;
    update public.help_faq set hits = hits + 1 where id = best.id;
  elsif mode = 'hello' then
    reply := case lg when 'bn' then 'আসসালামু আলাইকুম! 😊 আমি VOSB সহায়ক। আপনার কী সাহায্য লাগবে? নিচের প্রশ্নগুলো থেকে বেছে নিন বা নিজের কথা লিখুন।' else 'Hello! 😊 I am the VOSB helper. How can I help you? Pick a question below or just write your own.' end;
  elsif mode = 'thanks' then
    reply := case lg when 'bn' then 'আপনাকেও ধন্যবাদ! 😊 আর কিছু লাগলে লিখুন।' else 'You are welcome! 😊 Write again if you need anything else.' end;
  elsif mode in ('human', 'nomatch') then
    esc := true; cneed := t.user_id is null and uid is null and coalesce(ct, t.contact) is null;
    if mode = 'human' then
      reply := case lg when 'bn' then 'ধন্যবাদ! আমি VOSB টিমকে জানিয়ে দিয়েছি — তারা যত দ্রুত সম্ভব এই চ্যাটেই উত্তর দেবেন। 🙏' else 'Thank you! I have told the VOSB team — they will reply right here as soon as they can. 🙏' end;
    else
      reply := case lg when 'bn' then 'আপনার বার্তার জন্য ধন্যবাদ! সঠিক উত্তরটি আমার কাছে নেই, তাই বিষয়টি VOSB টিমকে পাঠিয়ে দিলাম। তারা এই চ্যাটেই উত্তর দেবেন — একটু পরে আবার দেখুন। 🙏' else 'Thanks for your message! I could not find an exact answer, so I have passed it to the VOSB team. They will reply here — please check back soon. 🙏' end;
    end if;
    if cneed then reply := reply || case lg when 'bn' then E'\n\nপেজ ছেড়ে গেলে আপনার ইমেইল বা মোবাইল নম্বর নিচে দিয়ে যান, যাতে আমরা যোগাযোগ করতে পারি।' else E'\n\nIf you leave this page, please add your email or mobile number below so we can reach you.' end; end if;
  elsif mode = 'convo' then
    esc := true;
  end if;

  if reply is not null then insert into public.help_messages (thread_id, sender, body, faq_id) values (t.id, 'bot', reply, case when best.id is not null and mode in ('faq', 'match') then best.id end); end if;
  update public.help_threads set last_msg_at = now(), lang = lg,
    msg_count = msg_count + 1 + (case when reply is not null then 1 else 0 end),
    topic = coalesce(case when mode in ('faq', 'match') then left(best.topic, 40) end, topic, case when esc then 'other' end),
    status = case when esc then 'needs_admin' when status = 'resolved' and not convo then 'bot' else status end,
    resolved_at = case when esc or (status = 'resolved' and not convo) then null else resolved_at end,
    admin_unread = case when esc then true else admin_unread end
    where id = t.id returning * into t;
  if esc and not was_unread then
    perform public._notify(null, true, 'help_new', 'Help request (' || p_page || ')', 'সাহায্যের অনুরোধ (' || p_page || ')', left(txt, 140), left(txt, 140), '/admin#/help', jsonb_build_object('thread', t.id));
  end if;
  return jsonb_build_object('status', t.status, 'contact_needed', cneed,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'at', m.created_at) order by m.id) from public.help_messages m where m.thread_id = t.id and m.id > since), '[]'::jsonb));
end $$;
revoke all on function public.help_ask(text, text, text, text, uuid, boolean, text, text) from public;
grant execute on function public.help_ask(text, text, text, text, uuid, boolean, text, text) to anon, authenticated;

create or replace function public.help_poll(p_token text, p_since bigint default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h text := public._help_hash(p_token); t public.help_threads; ms jsonb;
begin
  if not public.rl_hit('help_poll', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into t from public.help_threads where token_hash = h;
  if not found or t.status = 'spam' then return jsonb_build_object('status', null, 'messages', '[]'::jsonb); end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'at', m.created_at) order by m.id), '[]'::jsonb) into ms
    from public.help_messages m where m.thread_id = t.id and m.id > greatest(coalesce(p_since, 0), 0);
  if t.user_unread and jsonb_array_length(ms) > 0 then update public.help_threads set user_unread = false where id = t.id; end if;
  return jsonb_build_object('status', t.status, 'rating', t.rating, 'unread', t.user_unread, 'messages', ms);
end $$;
revoke all on function public.help_poll(text, bigint) from public;
grant execute on function public.help_poll(text, bigint) to anon, authenticated;

create or replace function public.help_feedback(p_token text, p_good boolean) returns void
language plpgsql security definer set search_path = public as $$
declare h text := public._help_hash(p_token);
begin
  if not public.rl_hit('help_fb', 30, 600) then return; end if;
  update public.help_threads set rating = case when p_good then 1 else -1 end,
    status = case when p_good and status = 'bot' then 'resolved' else status end,
    resolved_at = case when p_good and status = 'bot' then now() else resolved_at end
    where token_hash = h and status <> 'spam';
end $$;
revoke all on function public.help_feedback(text, boolean) from public;
grant execute on function public.help_feedback(text, boolean) to anon, authenticated;

-------------------------------------------------------------------- 62c · admin help desk (all check is_admin())
create or replace function public.admin_help_inbox(p_filter text default 'open', p_q text default null, p_limit int default 40, p_offset int default 0)
returns table (id uuid, status text, page text, lang text, name text, contact text, user_email text, topic text, admin_unread boolean, msg_count int, rating smallint, last_at timestamptz, created_at timestamptz, last_body text, last_sender text, total bigint)
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    with base as (
      select t.*, count(*) over () as tot from public.help_threads t
      where (case coalesce(p_filter, 'open') when 'open' then t.status in ('needs_admin', 'answered') when 'bot' then t.status in ('bot', 'resolved') when 'all' then t.status <> 'spam' else t.status = p_filter end)
        and (q is null or t.name ilike '%' || q || '%' or t.contact ilike '%' || q || '%' or t.topic ilike '%' || q || '%'
             or exists (select 1 from public.profiles p where p.id = t.user_id and (p.email ilike '%' || q || '%' or p.full_name ilike '%' || q || '%'))
             or exists (select 1 from public.help_messages m where m.thread_id = t.id and m.body ilike '%' || q || '%'))
      order by t.admin_unread desc, t.last_msg_at desc limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0))
    select b.id, b.status, b.page, b.lang, coalesce(b.name, p.full_name), coalesce(b.contact, p.email), p.email, b.topic, b.admin_unread, b.msg_count, b.rating, b.last_msg_at, b.created_at, lm.body, lm.sender, b.tot
    from base b left join public.profiles p on p.id = b.user_id
    left join lateral (select m.body, m.sender from public.help_messages m where m.thread_id = b.id order by m.id desc limit 1) lm on true
    order by b.admin_unread desc, b.last_msg_at desc;
end $$;
revoke all on function public.admin_help_inbox(text, text, int, int) from public, anon;
grant execute on function public.admin_help_inbox(text, text, int, int) to authenticated;

create or replace function public.admin_help_thread(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.help_threads; p public.profiles; r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into t from public.help_threads where id = p_id;
  if not found then raise exception 'Conversation not found'; end if;
  if t.admin_unread then update public.help_threads set admin_unread = false where id = t.id; end if;
  select * into p from public.profiles where id = t.user_id;
  r := jsonb_build_object('id', t.id, 'status', t.status, 'page', t.page, 'lang', t.lang, 'topic', t.topic, 'name', coalesce(t.name, p.full_name), 'contact', t.contact, 'email', p.email, 'phone', p.phone,
    'signed_in', t.user_id is not null, 'admin_note', t.admin_note, 'rating', t.rating, 'created_at', t.created_at, 'last_at', t.last_msg_at,
    'comp_apps', case when t.user_id is null then 0 else (select count(*) from public.comp_applications a where a.user_id = t.user_id and a.status <> 'draft') end,
    'comp_pay_pending', case when t.user_id is null then 0 else (select count(*) from public.comp_applications a where a.user_id = t.user_id and a.pay_status = 'pending' and a.status <> 'withdrawn') end,
    'pr_orders', case when t.user_id is null then 0 else (select count(*) from public.pr_orders o where o.user_id = t.user_id and o.deleted_at is null) end,
    'companies', case when t.user_id is null then 0 else (select count(*) from public.company_private c where c.owner_id = t.user_id) end,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'sender', m.sender, 'body', m.body, 'at', m.created_at) order by m.id) from public.help_messages m where m.thread_id = t.id), '[]'::jsonb));
  return r;
end $$;
revoke all on function public.admin_help_thread(uuid) from public, anon;
grant execute on function public.admin_help_thread(uuid) to authenticated;

create or replace function public.admin_help_reply(p_id uuid, p_text text, p_resolve boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.help_threads; txt text := left(btrim(coalesce(p_text, '')), 2000); m public.help_messages;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if txt = '' then raise exception 'Write a reply first'; end if;
  select * into t from public.help_threads where id = p_id;
  if not found then raise exception 'Conversation not found'; end if;
  insert into public.help_messages (thread_id, sender, body) values (t.id, 'admin', txt) returning * into m;
  update public.help_threads set status = case when coalesce(p_resolve, false) then 'resolved' else 'answered' end, resolved_at = case when coalesce(p_resolve, false) then now() else null end,
    admin_unread = false, user_unread = true, last_msg_at = now(), msg_count = msg_count + 1 where id = t.id;
  if t.user_id is not null then
    perform public._notify(t.user_id, false, 'help_reply', 'VOSB team replied to your question', 'VOSB টিম আপনার প্রশ্নের উত্তর দিয়েছে', left(txt, 160), left(txt, 160), '/' || t.page, jsonb_build_object('thread', t.id));
  end if;
  return jsonb_build_object('id', m.id, 'sender', 'admin', 'body', m.body, 'at', m.created_at);
end $$;
revoke all on function public.admin_help_reply(uuid, text, boolean) from public, anon;
grant execute on function public.admin_help_reply(uuid, text, boolean) to authenticated;

create or replace function public.admin_help_set(p_id uuid, p_status text default null, p_note text default null, p_set_note boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status is not null and p_status not in ('bot', 'needs_admin', 'answered', 'resolved', 'spam') then raise exception 'Unknown status'; end if;
  update public.help_threads set status = coalesce(p_status, status),
    resolved_at = case when p_status = 'resolved' then now() when p_status is not null then null else resolved_at end,
    admin_unread = case when p_status in ('resolved', 'spam') then false else admin_unread end,
    admin_note = case when coalesce(p_set_note, false) then nullif(left(btrim(coalesce(p_note, '')), 1000), '') else admin_note end where id = p_id;
  if not found then raise exception 'Conversation not found'; end if;
end $$;
revoke all on function public.admin_help_set(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_help_set(uuid, text, text, boolean) to authenticated;

create or replace function public.admin_help_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.help_threads where id = p_id and status = 'spam';
  if not found then raise exception 'Only conversations marked as spam can be deleted'; end if;
end $$;
revoke all on function public.admin_help_delete(uuid) from public, anon;
grant execute on function public.admin_help_delete(uuid) to authenticated;

create or replace function public.admin_help_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'open', count(*) filter (where status in ('needs_admin', 'answered')),
    'unread', count(*) filter (where admin_unread),
    'waiting', count(*) filter (where status = 'needs_admin'),
    'today', count(*) filter (where created_at > now() - interval '1 day'),
    'month', count(*) filter (where created_at > now() - interval '30 days'),
    'auto_solved', count(*) filter (where status in ('bot', 'resolved') and created_at > now() - interval '30 days' and not exists (select 1 from public.help_messages m where m.thread_id = t.id and m.sender = 'admin')),
    'by_topic', coalesce((select jsonb_object_agg(k, c) from (select coalesce(topic, 'other') k, count(*) c from public.help_threads where created_at > now() - interval '30 days' and status <> 'spam' group by 1) x), '{}'::jsonb),
    'by_page', coalesce((select jsonb_object_agg(k, c) from (select page k, count(*) c from public.help_threads where created_at > now() - interval '30 days' and status <> 'spam' group by 1) x), '{}'::jsonb)) into r
  from public.help_threads t where status <> 'spam';
  return r;
end $$;
revoke all on function public.admin_help_stats() from public, anon;
grant execute on function public.admin_help_stats() to authenticated;

-------------------------------------------------------------------- 62d · save name / contact for a conversation (guests and members)
create or replace function public.help_contact(p_token text, p_page text, p_name text, p_contact text) returns boolean
language plpgsql security definer set search_path = public as $$
declare h text := public._help_hash(p_token); uid uuid := auth.uid(); nm text; ct text; t public.help_threads;
begin
  if not public.rl_hit('help_contact', 20, 600) then raise exception 'Too many attempts — please wait a few minutes' using errcode = '54000'; end if;
  if p_page is null or p_page not in ('competition', 'list-your-company', 'pr') then raise exception 'Invalid page'; end if;
  nm := nullif(left(btrim(regexp_replace(coalesce(p_name, ''), '[\x01-\x1F]', '', 'g')), 80), '');
  ct := nullif(regexp_replace(btrim(coalesce(p_contact, '')), '[\s-]', '', 'g'), '');
  if ct is null and nm is null then return false; end if;
  if ct is not null then
    if ct ~* '^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$' then ct := lower(ct);
    elsif ct ~ '^(\+?88)?01[3-9][0-9]{8}$' then ct := regexp_replace(ct, '^\+?88', '');
    else raise exception 'Enter a valid email or mobile number (01XXXXXXXXX)'; end if;
  end if;
  select * into t from public.help_threads where token_hash = h;
  if not found then
    insert into public.help_threads (token_hash, user_id, page, name, contact) values (h, uid, p_page, nm, ct);
  elsif t.status <> 'spam' then
    update public.help_threads set name = coalesce(nm, name), contact = coalesce(ct, contact), user_id = coalesce(user_id, uid) where id = t.id;
  end if;
  return true;
end $$;
revoke all on function public.help_contact(text, text, text, text) from public;
grant execute on function public.help_contact(text, text, text, text) to anon, authenticated;
