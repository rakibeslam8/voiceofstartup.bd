-- update-169 (24 Dec 2026): instant admin alert when the e-mail provider (Brevo) fails to send.
-- Owner: "if Brevo fails to send anything, update the admin instantly".
--
-- How it works (no new e-mail is needed, so it still works while Brevo is down):
--   * public.mail_health            one private row: since when mail is failing, last error, when the last alert was raised.
--   * public.mail_provider_failed() raises ONE admin alert (in-app Alerts inbox + phone push) and then at most one more every 30 minutes while it keeps failing.
--   * public.mail_provider_ok()     when mail works again, raises one "working again" alert (only if a failure alert was raised) and clears the state.
--   * trigger trg_mail_provider_watch on comp_mail_outbox and help_mail_outbox: a row that comes back from "sending" with a provider error
--     (brevo/resend 5xx, 429, 401, 403) = failure; a row that becomes "sent" = ok. The newsletter sender (edge function send-newsletter) reports directly.
-- Not an alert: a normal 4xx for one bad address (that is the recipient's problem, not the provider's).
-- Nothing here is callable by the browser: execute is granted to service_role only; the table has RLS on and no policy.

create table if not exists public.mail_health (
  id int primary key check (id = 1),
  down_since timestamptz,
  last_fail_at timestamptz,
  last_source text,
  last_error text,
  fail_count int not null default 0,
  last_alert_at timestamptz
);
alter table public.mail_health enable row level security;
revoke all on table public.mail_health from public, anon, authenticated;
insert into public.mail_health (id) values (1) on conflict (id) do nothing;

create or replace function public.mail_provider_failed(p_source text, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text := left(coalesce(nullif(p_source, ''), 'mail'), 40);
  err text := left(coalesce(p_error, ''), 160);
  since timestamptz; fired boolean := false; lbl text; lbl_bn text; t text;
begin
  insert into public.mail_health (id) values (1) on conflict (id) do nothing;
  update public.mail_health
     set down_since = coalesce(down_since, now()), last_fail_at = now(), last_source = src, last_error = err, fail_count = fail_count + 1
   where id = 1
  returning down_since into since;
  -- one alert now, then at most one every 30 minutes (the update is atomic, so two failures at once raise only one alert)
  update public.mail_health set last_alert_at = now()
   where id = 1 and (last_alert_at is null or last_alert_at < now() - interval '30 minutes');
  fired := found;
  if not fired then return; end if;
  lbl := case src when 'newsletter' then 'the newsletter'
                  when 'test' then 'a test or sample mail'
                  when 'help_mail_outbox' then 'help-desk replies'
                  when 'comp_mail_outbox' then 'site e-mails (orders, invoices, competition, alerts)'
                  else 'e-mail' end;
  lbl_bn := case src when 'newsletter' then 'নিউজলেটার'
                     when 'test' then 'টেস্ট/স্যাম্পল মেইল'
                     when 'help_mail_outbox' then 'হেল্প-ডেস্কের উত্তর'
                     when 'comp_mail_outbox' then 'সাইটের ই-মেইল (অর্ডার, ইনভয়েস, প্রতিযোগিতা, অ্যালার্ট)'
                     else 'ই-মেইল' end;
  t := to_char(timezone('Asia/Dhaka', since), 'HH24:MI');
  perform public._notify(null, true, 'mail_provider_down',
    'E-mail is not going out: the sender (Brevo) is failing',
    'ই-মেইল যাচ্ছে না: সেন্ডার (Brevo) ব্যর্থ হচ্ছে',
    'Sending ' || lbl || ' failed' || case when err <> '' then ' (' || err || ')' else '' end || '. Failing since ' || t || ' (Dhaka time). Nothing is lost: waiting mail is kept and goes out by itself when the sender works again; you get another alert then. Check status.brevo.com and your Brevo account (Logs).',
    lbl_bn || ' পাঠানো ব্যর্থ হয়েছে। ' || t || ' থেকে সমস্যা চলছে। কিছু হারাবে না: অপেক্ষার মেইল জমা থাকে এবং সেন্ডার ঠিক হলে নিজে থেকেই যাবে, তখন আবার জানানো হবে। status.brevo.com ও Brevo অ্যাকাউন্ট (Logs) দেখুন।',
    '/admin#/mail', jsonb_build_object('source', src));
end $$;

create or replace function public.mail_provider_ok(p_source text) returns void
language plpgsql security definer set search_path = public as $$
declare ds timestamptz; al timestamptz; mins int;
begin
  select down_since, last_alert_at into ds, al from public.mail_health where id = 1;
  if ds is null then return; end if;
  update public.mail_health set down_since = null, fail_count = 0, last_alert_at = null where id = 1 and down_since = ds;
  if not found then return; end if;     -- another call already handled the recovery
  if al is null then return; end if;    -- no failure alert was raised, so no "working again" alert either
  mins := greatest(1, round(extract(epoch from (now() - ds)) / 60));
  perform public._notify(null, true, 'mail_provider_ok',
    'E-mail sender is working again',
    'ই-মেইল সেন্ডার আবার কাজ করছে',
    'Mail is going out normally again after about ' || mins || ' minute' || case when mins = 1 then '' else 's' end || '. Waiting mail is being sent.',
    'প্রায় ' || mins || ' মিনিট পর ই-মেইল আবার স্বাভাবিকভাবে যাচ্ছে। অপেক্ষার মেইল পাঠানো হচ্ছে।',
    '/admin#/mail', jsonb_build_object('source', left(coalesce(p_source, ''), 40)));
end $$;

revoke all on function public.mail_provider_failed(text, text) from public, anon, authenticated;
revoke all on function public.mail_provider_ok(text) from public, anon, authenticated;
grant execute on function public.mail_provider_failed(text, text) to service_role;
grant execute on function public.mail_provider_ok(text) to service_role;

-- trigger function calls the closed helpers above, so it must be security definer with a fixed search_path
create or replace function public.trg_mail_provider_watch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'sending' and new.status in ('queued', 'failed')
     and new.error ~ '^(brevo|resend) (5[0-9][0-9]|429|401|403)([^0-9]|$)' then
    perform public.mail_provider_failed(tg_table_name, new.error);
  elsif new.status = 'sent' and old.status is distinct from 'sent' then
    perform public.mail_provider_ok(tg_table_name);
  end if;
  return new;
end $$;
revoke all on function public.trg_mail_provider_watch() from public, anon, authenticated;

create or replace trigger trg_mail_provider_watch after update on public.comp_mail_outbox
  for each row when (old.status is distinct from new.status) execute function public.trg_mail_provider_watch();
create or replace trigger trg_mail_provider_watch after update on public.help_mail_outbox
  for each row when (old.status is distinct from new.status) execute function public.trg_mail_provider_watch();

-- where a tap on the push opens (fallback when the alert has no link of its own)
do $$
declare v text;
begin
  select pg_get_functiondef('public._push_admin_url(text)'::regprocedure) into v;
  if position('mail_provider_down' in v) = 0 then
    v := replace(v, $a$when 'mail_key_expiry' then '#/mail'$a$, $a$when 'mail_key_expiry' then '#/mail' when 'mail_provider_down' then '#/mail' when 'mail_provider_ok' then '#/mail'$a$);
    if position('mail_provider_down' in v) = 0 then raise exception '_push_admin_url patch did not apply'; end if;
    execute v;
  end if;
end $$;
