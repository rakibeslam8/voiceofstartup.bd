-- update-234 (29 Dec 2026): no limits of our own on what the admin can mail (owner request).
-- Removed: 100 per "Send urgent", 1000 chosen members, 2000 per send, 4000 waiting letters, 5000 addresses per saved list / 30 lists,
-- the silent cut of very long pasted lists, and the 14-day drop of admin sends that are still waiting for room.
-- NOT changed: only the owner can call these (is_admin), bounced / spam / stopped addresses stay skipped, and the free sender's real
-- limit (300 a day, _mail_daily_limit) still decides how many leave per day; the rest follow by themselves.
do $mig$
declare d text; a text; b text; r record;
begin
  for r in select * from (values
    ('admin_mail_make_urgent', $a$  if (select count(*) from public.comp_mail_outbox where broadcast_id = p_broadcast and status in ('later', 'queued', 'waiting')) > 100 then
    raise exception 'Urgent is for up to 100 people at a time (it goes before invoices and payments). Use the Faster speed for bigger lists.';
  end if;
$a$, ''),
    ('admin_mail_send', $a$  if p_aud = 'selected' and array_length(p_ids, 1) > 1000 then raise exception 'Pick at most 1000 people'; end if;
$a$, ''),
    ('admin_mail_send', $a$  if n > 2000 then raise exception 'That is % people — more than 2000 in one send. Choose a smaller group.', n; end if;
$a$, ''),
    ('admin_outreach_send', $a$  if n > 2000 then raise exception 'That is % addresses — more than 2000 in one send. Paste a smaller list.', n; end if;
$a$, ''),
    ('admin_outreach_send', $a$  select count(*) into waiting from public.comp_mail_outbox where kind in ('outreach', 'outreach_fast') and status in ('later', 'queued', 'sending', 'waiting');
  if waiting + n > 4000 then raise exception 'Too many outreach e-mails are already waiting (%). Let them go out first or cancel some.', waiting; end if;
$a$, ''),
    ('admin_mail_list_save', $a$  if n > 5000 then raise exception 'A list can hold up to 5000 addresses (this has %)', n; end if;
$a$, ''),
    ('admin_mail_list_save', $a$    if (select count(*) from public.mail_lists) >= 30 then raise exception 'You have 30 lists already. Delete one first.'; end if;
$a$, ''),
    ('_outreach_classify', '400000', '20000000'),
    ('admin_outreach_check', '400000', '20000000'),
    ('comp_mail_tick', $a$'update', 'outreach', 'outreach_fast') and created_at < now() - interval '14 days'$a$, $b$'update') and broadcast_id is null and created_at < now() - interval '14 days'$b$)
  ) v(fn, a, b) loop
    select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if d is null or position(r.a in d) = 0 then raise exception 'update-234: text not found in %', r.fn; end if;
    execute replace(d, r.a, r.b);
  end loop;
end $mig$;
-- big lists need more than the default 8 seconds
alter function public.admin_outreach_check(text) set statement_timeout = '60s';
alter function public.admin_outreach_send(text, text, text, text, text, text, boolean, uuid[], text, boolean, timestamptz) set statement_timeout = '60s';
alter function public.admin_mail_make_urgent(uuid) set statement_timeout = '60s';
alter function public.admin_mail_list_save(text, text, uuid) set statement_timeout = '60s';
alter function public.admin_mail_send(text, uuid[], text, text, text, text, text, boolean) set statement_timeout = '60s';
