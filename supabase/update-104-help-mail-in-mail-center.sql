-- update-104: help-desk reply e-mails are managed from Admin -> Mail center like every other mail.
--  * owner can edit / cancel / send again a reply e-mail that has not gone out
--  * owner can switch help-desk reply e-mails off, and change the subject/heading and the footer note (kind 'help_reply' in mail_overrides)
--  * "Send a preview to me" works for help-desk replies; queued reply mails older than 14 days expire
--  * the Mail center list shows "Reply: <text>" for help-desk e-mails

alter table public.help_mail_outbox drop constraint if exists help_mail_outbox_status_check;
alter table public.help_mail_outbox add constraint help_mail_outbox_status_check check (status in ('queued','sending','sent','failed','cancelled','expired'));
alter table public.help_mail_outbox alter column thread_id drop not null;   -- preview mails have no chat

-- the switch: no e-mail copy when the owner turned help-desk replies off (the chat reply itself is unchanged)
do $$
declare d text; d2 text;
begin
  select pg_get_functiondef('public._help_mail_enqueue()'::regprocedure) into d;
  if position('help_reply' in d) = 0 then
    d2 := replace(d, $a$if em is null then return new; end if;$a$,
      $b$if em is null then return new; end if;
  if exists (select 1 from public.mail_overrides where kind = 'help_reply' and not enabled) then return new; end if;$b$);
    if d2 = d then raise exception 'help enqueue text changed - patch not applied'; end if;
    execute d2;
  end if;
end $$;
revoke all on function public._help_mail_enqueue() from public, anon, authenticated;

create or replace function public.help_mail_tick()
returns void language plpgsql security definer set search_path = public, vault as $fn$
declare sec text;
begin
  update public.help_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  update public.help_mail_outbox set status = 'expired', error = 'Too old to send (more than 14 days waiting)' where status = 'queued' and created_at < now() - interval '14 days';
  if exists (select 1 from public.help_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/help-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $fn$;
revoke all on function public.help_mail_tick() from public, anon, authenticated;

-- owner functions for a help-desk e-mail that has not gone out
create or replace function public.admin_help_mail_edit(p_id uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare b text := public._txt(p_body, 2000);
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if b is null then raise exception 'Write the reply text'; end if;
  update public.help_mail_outbox set body = b where id = p_id and status in ('queued', 'failed', 'cancelled', 'expired');
  if not found then raise exception 'This e-mail has already been sent or is being sent, so it cannot be edited'; end if;
end $$;

create or replace function public.admin_help_mail_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.help_mail_outbox set status = 'cancelled', error = 'Cancelled by the owner' where id = p_id and status = 'queued';
  if not found then raise exception 'Only e-mails that are still waiting can be cancelled'; end if;
end $$;

create or replace function public.admin_help_mail_retry(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.help_mail_outbox set status = 'queued', attempts = 0, error = null, created_at = now() where id = p_id and status in ('failed', 'expired', 'cancelled');
  if not found then raise exception 'Only failed, expired or cancelled e-mails can be sent again'; end if;
end $$;

-- Mail center list + detail: nicer text for help-desk rows; the kind list gets "help_reply"
do $$
declare d text; d2 text;
begin
  select pg_get_functiondef('public.admin_mail_log(text,text,text,int,int)'::regprocedure) into d;
  if position('''Reply: ''' in d) = 0 then
    d2 := replace(d, $a$left(coalesce(h.question, 'Help-desk reply'), 120)$a$, $b$'Reply: ' || left(coalesce(h.body, ''), 110)$b$);
    if d2 = d then raise exception 'log text changed - patch not applied'; end if;
    execute d2;
  end if;
  select pg_get_functiondef('public.admin_mail_get(text,uuid)'::regprocedure) into d;
  if position('Reply to: ' in d) = 0 then
    d2 := replace(d, 'h.question subject_en', $b$('Reply to: ' || coalesce(h.question, 'a visitor')) subject_en$b$);
    if d2 = d then raise exception 'get text changed - patch not applied'; end if;
    execute d2;
  end if;
  select pg_get_functiondef('public._mail_kind_defs()'::regprocedure) into d;
  if position('help_reply' in d) = 0 then
    d2 := replace(d, $a$('invest_toggle', 'Investment status changed', 'company')$a$,
      $b$('invest_toggle', 'Investment status changed', 'company'), ('help_reply', 'Help-desk reply (e-mail copy of your chat reply)', 'help')$b$);
    if d2 = d then raise exception 'defs text changed - patch not applied'; end if;
    execute d2;
  end if;
  select pg_get_functiondef('public.admin_mail_kinds()'::regprocedure) into d;
  if position('help_mail_outbox' in d) = 0 then
    d2 := replace(d, $a$(select count(*) from public.comp_mail_outbox m where m.notif_kind = d.kind and m.created_at > now() - interval '30 days') mails_30d$a$,
      $b$(case when d.kind = 'help_reply' then (select count(*) from public.help_mail_outbox m where m.created_at > now() - interval '30 days')
        else (select count(*) from public.comp_mail_outbox m where m.notif_kind = d.kind and m.created_at > now() - interval '30 days') end) mails_30d$b$);
    if d2 = d then raise exception 'kinds text changed - patch not applied'; end if;
    execute d2;
  end if;
  -- preview to the owner for help-desk replies
  select pg_get_functiondef('public.admin_mail_test(text)'::regprocedure) into d;
  if position('help_mail_outbox' in d) = 0 then
    d2 := replace(d, $a$if em is null then raise exception 'No e-mail address on your account'; end if;$a$,
      $b$if em is null then raise exception 'No e-mail address on your account'; end if;
  if p_kind = 'help_reply' then
    insert into public.help_mail_outbox (thread_id, to_email, lang, page, question, body)
    values (null, em, 'en', 'contact', 'Preview of a help-desk reply', 'This is how a reply from the VOSB team looks in an e-mail.');
    return;
  end if;$b$);
    if d2 = d then raise exception 'test text changed - patch not applied'; end if;
    execute d2;
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_help_mail_edit(uuid,text)', 'admin_help_mail_cancel(uuid)', 'admin_help_mail_retry(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function public._mail_kind_defs() from public, anon, authenticated;
end $$;
