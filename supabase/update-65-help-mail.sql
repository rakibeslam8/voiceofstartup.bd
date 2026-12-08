-- update-65: every reply the team writes in the Help desk is ALSO e-mailed to the visitor
--  * address used: the e-mail the visitor left in the chat, else the e-mail of the signed-in account
--  * queue table (nobody can read it from the browser), trigger on admin replies, 1-minute cron, edge function help-mail
--  * Admin → Help desk shows which address a reply will go to, and the status of the last e-mail

create table if not exists public.help_mail_outbox (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.help_threads(id) on delete cascade,
  message_id bigint,
  to_email text not null,
  lang text not null default 'bn',
  page text,
  question text,
  body text not null,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists help_mail_outbox_queue_idx on public.help_mail_outbox (status, created_at);
create index if not exists help_mail_outbox_thread_idx on public.help_mail_outbox (thread_id, created_at desc);
alter table public.help_mail_outbox enable row level security;   -- no policies, no grants: only the functions touch it

create or replace function public._help_mail_target(p_thread uuid)
returns text language plpgsql stable security definer set search_path = public as $fn$
declare t public.help_threads; em text;
begin
  select * into t from public.help_threads where id = p_thread;
  if not found then return null; end if;
  if t.contact ~* '^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$' then return lower(t.contact); end if;
  if t.user_id is not null then
    select lower(p.email) into em from public.profiles p where p.id = t.user_id;
    if em ~* '^[^@\s]{1,64}@[^@\s]{1,120}\.[a-z]{2,}$' then return em; end if;
  end if;
  return null;
end $fn$;
revoke all on function public._help_mail_target(uuid) from public, anon, authenticated;

create or replace function public._help_mail_enqueue()
returns trigger language plpgsql security definer set search_path = public as $fn$
declare t public.help_threads; em text; q text;
begin
  if new.sender <> 'admin' then return new; end if;
  em := public._help_mail_target(new.thread_id);
  if em is null then return new; end if;
  if (select count(*) from public.help_mail_outbox where to_email = em and created_at > now() - interval '1 day') >= 20 then return new; end if;
  select * into t from public.help_threads where id = new.thread_id;
  select m.body into q from public.help_messages m where m.thread_id = new.thread_id and m.sender = 'user' and m.id < new.id order by m.id desc limit 1;
  insert into public.help_mail_outbox (thread_id, message_id, to_email, lang, page, question, body)
    values (new.thread_id, new.id, em, case when t.lang = 'en' then 'en' else 'bn' end, t.page, left(q, 300), left(new.body, 2000));
  return new;
end $fn$;
revoke all on function public._help_mail_enqueue() from public, anon, authenticated;


create or replace trigger help_mail_enqueue after insert on public.help_messages for each row when (new.sender = 'admin') execute function public._help_mail_enqueue();

create or replace function public.help_mail_tick()
returns void language plpgsql security definer set search_path = public, vault as $fn$
declare sec text;
begin
  update public.help_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  if exists (select 1 from public.help_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/help-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $fn$;
revoke all on function public.help_mail_tick() from public, anon, authenticated;

select cron.schedule('vosb-help-mail', '* * * * *', 'select public.help_mail_tick()')
 where not exists (select 1 from cron.job where jobname = 'vosb-help-mail');

-- Admin thread screen: which address will the reply go to, and did the last e-mail go out?
do $do$
declare d text;
begin
  select pg_get_functiondef('public.admin_help_thread'::regproc) into d;
  if d not like '%mail_to%' then
    d := replace(d, $$'admin_note', t.admin_note,$$, $$'admin_note', t.admin_note, 'mail_to', public._help_mail_target(t.id),
    'mail_last', (select jsonb_build_object('status', o.status, 'at', coalesce(o.sent_at, o.created_at), 'error', o.error) from public.help_mail_outbox o where o.thread_id = t.id order by o.created_at desc limit 1),$$);
    if d not like '%mail_to%' then raise exception 'patch failed'; end if;
    execute d;
  end if;
end $do$;

-- (the queue is a short-lived outbox, so it is not part of the weekly backup; the replies themselves are in help_messages)
