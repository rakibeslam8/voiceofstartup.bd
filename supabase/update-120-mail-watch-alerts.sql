-- update-120: three admin alerts that watch the mail system itself (bell + phone + e-mail to rakib@, each editable / switchable in Mail center → Admin alerts):
--   adm_mail_limit       sent 24 h reached 80% of the daily limit (once a day)
--   adm_mail_stuck       important mail waiting 30+ minutes although the limit is not reached, or 3+ failed mails in 24 h (once a day)
--   adm_mail_key_expiry  the e-mail sender key is close to its expiry date (30, 14, 7, 3, 1 days before, then every day after)
-- Runs every 30 minutes (cron vosb-mail-watch). The key expiry date is site_settings key brevo_key_expires (default 2027-12-15, the date the current Brevo key expires).
-- Because the alert is also a bell + phone alert, it still reaches the owner when the e-mail sender itself is the problem.

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

select pg_temp._patch('_mail_kind_defs', $a$('adm_admin_daily', 'Daily reminder (08:30)', 'admin')$a$, $a$('adm_admin_daily', 'Daily reminder (08:30)', 'admin'), ('adm_mail_limit', 'E-mail daily limit almost reached', 'admin'), ('adm_mail_stuck', 'E-mails not going out / failing', 'admin'), ('adm_mail_key_expiry', 'E-mail sender key about to expire', 'admin')$a$);
select pg_temp._patch('_mail_default', $a$) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$, $a$,
    ($q$adm_mail_limit$q$, $q$Admin alert: {title}$q$, $q$Admin alert: {title}$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, null, null),
    ($q$adm_mail_stuck$q$, $q$Admin alert: {title}$q$, $q$Admin alert: {title}$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, null, null),
    ($q$adm_mail_key_expiry$q$, $q$Admin alert: {title}$q$, $q$Admin alert: {title}$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, $q${title}

{body}

This is for your information. Open the admin panel with the button below.$q$, null, null)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$);
select pg_temp._patch('_mail_samples', $a$) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$, $a$,
    (94, $q$adm_mail_limit$q$, $q$E-mail limit almost reached: 245 of 300 used$q$, null, $q$38 e-mails are waiting. Important mail (invoices, payments, help replies, alerts) still goes first; reminders and group updates wait. Room frees up as older e-mails pass 24 hours.$q$, null, $q$/admin#/mail$q$),
    (95, $q$adm_mail_stuck$q$, $q$E-mails are not going out$q$, null, $q$2 important e-mails have waited more than 30 minutes although the daily limit is not reached. The sender may be down or its key may have a problem: check the Brevo account and the key, then look at Mail center → Sent & waiting. 4 e-mails also failed in the last 24 hours: open Sent & waiting, filter Failed, read the error and use Send again.$q$, null, $q$/admin#/mail$q$),
    (96, $q$adm_mail_key_expiry$q$, $q$The e-mail sender key expires in 7 days$q$, null, $q$The Brevo key used for sending expires on 15 Dec 2027. Create a new key in Brevo before that date, enter it yourself in Supabase (Edge Functions → Secrets → BREVO_API_KEY) and delete the old key. Never paste a key in chat. Then tell Claude the new expiry date so this reminder moves.$q$, null, $q$/admin#/mail$q$)
  ) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$);
select pg_temp._patch('_push_admin_url', $a$else '' end$a$, $a$when 'mail_limit' then '#/mail' when 'mail_stuck' then '#/mail' when 'mail_key_expiry' then '#/mail'
    else '' end$a$);

create or replace function public.mail_watch_tick() returns int
language plpgsql security definer set search_path = public as $$
declare lim int := public._mail_daily_limit(); s24 int := public.mail_sent_24h(); w int; n int := 0; stuck int; failed int; parts text := ''; parts_bn text := '';
  exp date; days int; ttl text;
begin
  -- 1) daily limit almost reached
  if s24 >= ceil(lim * 0.8) and not exists (select 1 from public.notifications where for_admin and kind = 'mail_limit' and created_at > now() - interval '20 hours') then
    select (select count(*) from public.comp_mail_outbox where status in ('queued', 'later', 'sending')) + (select count(*) from public.help_mail_outbox where status in ('queued', 'sending')) into w;
    perform public._notify(null, true, 'mail_limit', 'E-mail limit almost reached: ' || s24 || ' of ' || lim || ' used', 'ই-মেইল সীমা প্রায় শেষ: ' || s24 || '/' || lim,
      w || ' e-mails are waiting. Important mail (invoices, payments, help replies, alerts) still goes first; reminders and group updates wait. Room frees up as older e-mails pass 24 hours.',
      w || 'টি ই-মেইল অপেক্ষায়। গুরুত্বপূর্ণ মেইল আগে যায়; রিমাইন্ডার ও গ্রুপ আপডেট অপেক্ষা করে।', '/admin#/mail', '{}'::jsonb);
    n := n + 1;
  end if;
  -- 2) important mail waiting although the limit is not reached, or several failures
  select (select count(*) from public.comp_mail_outbox where status = 'queued' and lane = 1 and created_at < now() - interval '30 minutes')
       + (select count(*) from public.help_mail_outbox where status = 'queued' and created_at < now() - interval '30 minutes') into stuck;
  select (select count(*) from public.comp_mail_outbox where status = 'failed' and created_at > now() - interval '24 hours')
       + (select count(*) from public.help_mail_outbox where status = 'failed' and created_at > now() - interval '24 hours') into failed;
  if stuck > 0 and s24 < lim - 5 then
    parts := stuck || ' important e-mail' || case when stuck = 1 then ' has' else 's have' end || ' waited more than 30 minutes although the daily limit is not reached. The sender may be down or its key may have a problem: check the Brevo account and the key, then look at Mail center → Sent & waiting. ';
    parts_bn := stuck || 'টি গুরুত্বপূর্ণ ই-মেইল ৩০ মিনিটের বেশি অপেক্ষায়, অথচ দৈনিক সীমা শেষ হয়নি। ';
  end if;
  if failed >= 3 then
    parts := parts || failed || ' e-mails failed in the last 24 hours: open Mail center → Sent & waiting, filter Failed, read the error and use Send again.';
    parts_bn := parts_bn || 'গত ২৪ ঘণ্টায় ' || failed || 'টি ই-মেইল ব্যর্থ হয়েছে।';
  end if;
  if parts <> '' and not exists (select 1 from public.notifications where for_admin and kind = 'mail_stuck' and created_at > now() - interval '20 hours') then
    perform public._notify(null, true, 'mail_stuck', case when stuck > 0 and s24 < lim - 5 then 'E-mails are not going out' else 'E-mails are failing' end, case when stuck > 0 and s24 < lim - 5 then 'ই-মেইল যাচ্ছে না' else 'ই-মেইল ব্যর্থ হচ্ছে' end,
      trim(parts), trim(parts_bn), '/admin#/mail', '{}'::jsonb);
    n := n + 1;
  end if;
  -- 3) sender key close to its expiry date
  select coalesce((select (value #>> '{}')::date from public.site_settings where key = 'brevo_key_expires' and (value #>> '{}') ~ '^\d{4}-\d{2}-\d{2}$'), date '2027-12-15') into exp;
  days := exp - (now() at time zone 'Asia/Dhaka')::date;
  if (days in (30, 14, 7, 3, 1) or days <= 0) and not exists (select 1 from public.notifications where for_admin and kind = 'mail_key_expiry' and created_at > now() - interval '20 hours') then
    ttl := case when days <= 0 then 'The e-mail sender key has expired or expires today' else 'The e-mail sender key expires in ' || days || case when days = 1 then ' day' else ' days' end end;
    perform public._notify(null, true, 'mail_key_expiry', ttl, case when days <= 0 then 'ই-মেইল সেন্ডার কী-এর মেয়াদ শেষ' else 'ই-মেইল সেন্ডার কী-এর মেয়াদ শেষ হতে ' || days || ' দিন বাকি' end,
      'The Brevo key used for sending expires on ' || to_char(exp, 'DD Mon YYYY') || '. Create a new key in Brevo before that date, enter it yourself in Supabase (Edge Functions → Secrets → BREVO_API_KEY) and delete the old key. Never paste a key in chat. Then tell Claude the new expiry date so this reminder moves.',
      'নতুন Brevo কী তৈরি করে Supabase-এ নিজে বসান এবং পুরনোটি মুছুন। কী কখনো চ্যাটে দেবেন না।', '/admin#/mail', '{}'::jsonb);
    n := n + 1;
  end if;
  return n;
end $$;
revoke all on function public.mail_watch_tick() from public, anon, authenticated;

select cron.schedule('vosb-mail-watch', '*/30 * * * *', 'select public.mail_watch_tick()');
