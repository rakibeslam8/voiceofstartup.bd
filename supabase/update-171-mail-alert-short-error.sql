-- update-171 (24 Dec 2026): the "e-mail is not going out" alert showed the provider's raw error text (a long web address and JSON) that ran off the
-- right edge of the phone screen. The alert now names only the provider and the error number, e.g. "(brevo 522 error)".
-- Also tidies the one alert that was already raised today. (The admin lists also got a CSS fix so long text always wraps: css/admin.css.)
create or replace function public.mail_provider_failed(p_source text, p_error text) returns void
language plpgsql security definer set search_path = public as $$
declare
  src text := left(coalesce(nullif(p_source, ''), 'mail'), 40);
  err text := left(coalesce(p_error, ''), 160);
  disp text := coalesce(substring(coalesce(p_error, '') from '^((?:brevo|resend) [0-9]{3})'), 'provider error');
  since timestamptz; fired boolean := false; lbl text; lbl_bn text; t text;
begin
  insert into public.mail_health (id) values (1) on conflict (id) do nothing;
  update public.mail_health
     set down_since = coalesce(down_since, now()), last_fail_at = now(), last_source = src, last_error = err, fail_count = fail_count + 1
   where id = 1
  returning down_since into since;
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
    'Sending ' || lbl || ' failed (' || disp || ' error). Failing since ' || t || ' (Dhaka time). Nothing is lost: waiting mail is kept and goes out by itself when the sender works again; you get another alert then. Check status.brevo.com.',
    lbl_bn || ' পাঠানো ব্যর্থ হয়েছে। ' || t || ' থেকে সমস্যা চলছে। কিছু হারাবে না: অপেক্ষার মেইল জমা থাকে এবং সেন্ডার ঠিক হলে নিজে থেকেই যাবে, তখন আবার জানানো হবে। status.brevo.com দেখুন।',
    '/admin#/mail', jsonb_build_object('source', src));
end $$;
revoke all on function public.mail_provider_failed(text, text) from public, anon, authenticated;
grant execute on function public.mail_provider_failed(text, text) to service_role;

update public.notifications
   set body_en = regexp_replace(body_en, '\((brevo|resend) ([0-9]{3}): [^)]*\)', '(\1 \2 error)')
 where for_admin and kind = 'mail_provider_down' and body_en ~ '\((brevo|resend) [0-9]{3}: ';
