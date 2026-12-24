-- update-175: PR posts that must go out TODAY — three reminders a day (11:00, 15:00, 19:00 Dhaka) to the admin,
-- by e-mail AND in the admin Alerts inbox (+ phone push when the admin device is registered),
-- for as long as any order booked for today (or an earlier day) is not yet Delivered / Cancelled / Rejected.
-- The existing 08:30 daily reminder stays as it is.

-- 1) the reminder (closed to browser roles; run by pg_cron only)
create or replace function public.admin_pr_due_tick(p_round int default 1) returns text
language plpgsql security definer set search_path = public, auth as $$
declare
  d date := (now() at time zone 'Asia/Dhaka')::date;
  r int := least(greatest(coalesce(p_round, 1), 1), 3);
  n int := 0; nl int := 0; lst text := ''; ids text := ''; x record;
  subj text; body text; sub_bn text; short_en text; short_bn text; pre text;
begin
  -- one message per round per day, even if the job is run twice
  if exists (select 1 from public.notifications where for_admin and kind = 'admin_pr_due' and data ->> 'day' = d::text and data ->> 'round' = r::text) then
    return 'round ' || r || ' already sent today';
  end if;
  for x in
    select o.order_no, coalesce(o.service_name_en, 'PR service') svc, coalesce(nullif(btrim(p.full_name), ''), o.user_email, '') cust,
           min(b.day) due, o.status, o.pay_status
      from public.pr_bookings b
      join public.pr_orders o on o.id = b.order_id
      left join public.profiles p on p.id = o.user_id
     where o.deleted_at is null and o.status not in ('delivered', 'cancelled', 'rejected') and b.day <= d
     group by o.id, o.order_no, o.service_name_en, p.full_name, o.user_email, o.status, o.pay_status
     order by min(b.day), o.order_no loop
    n := n + 1;
    if x.due < d then nl := nl + 1; end if;
    if n <= 20 then
      lst := lst || '• ' || x.order_no || ' - ' || x.svc || case when x.cust <> '' then ' - ' || x.cust else '' end || ' - ' ||
             case when x.due < d then 'LATE by ' || (d - x.due) || case when d - x.due = 1 then ' day' else ' days' end else 'due today' end ||
             ' - status: ' || x.status || case when x.pay_status <> 'verified' then ' - payment NOT confirmed yet' else '' end || E'\n';
    end if;
    if n <= 3 then ids := ids || case when ids = '' then '' else ', ' end || x.order_no; end if;
  end loop;
  if n = 0 then return 'nothing due'; end if;
  if n > 20 then lst := lst || '• ...and ' || (n - 20) || E' more\n'; end if;

  pre := case r when 1 then 'Reminder 1 of 3: ' when 2 then 'Reminder 2 of 3 (still not done): ' else 'LAST reminder (3 of 3): ' end;
  subj := pre || n || case when n = 1 then ' PR post' else ' PR posts' end || ' to publish today';
  sub_bn := case r when 1 then 'রিমাইন্ডার ১/৩: ' when 2 then 'রিমাইন্ডার ২/৩ (এখনও বাকি): ' else 'শেষ রিমাইন্ডার (৩/৩): ' end || 'আজ ' || translate(n::text, '0123456789', '০১২৩৪৫৬৭৮৯') || 'টি PR পোস্ট করতে হবে';
  body := 'Hello,' || E'\n\n' ||
          n || case when n = 1 then ' PR post must' else ' PR posts must' end || ' be published today (' || to_char(d, 'DD Mon YYYY') || ')' ||
          case when nl > 0 then ' - ' || nl || ' of them ' || case when nl = 1 then 'is' else 'are' end || ' late from earlier days' else '' end || '.' || E'\n\n' ||
          'Still to do:' || E'\n' || lst || E'\n' ||
          'Open Admin > Ads & PR > PR orders and press "Today". Publish each post, then set the order to Delivered and add the published link. Delivered orders are not listed in the next reminder.' || E'\n\n' ||
          'You get up to 3 reminders a day (11:00, 15:00, 19:00) while anything due is still not delivered.';
  short_en := n || case when n = 1 then ' PR post' else ' PR posts' end || ' to publish today: ' || ids || case when n > 3 then ' ...' else '' end;
  short_bn := 'আজ ' || translate(n::text, '0123456789', '০১২৩৪৫৬৭৮৯') || 'টি PR পোস্ট বাকি: ' || ids || case when n > 3 then ' ...' else '' end;

  perform public._admin_alert_mail('admin_pr_due', subj, body, '/admin#/pr', null);
  perform public._notify(null, true, 'admin_pr_due', subj, sub_bn, short_en, short_bn, '/admin#/pr', jsonb_build_object('day', d, 'round', r));
  return subj;
end $$;
revoke all on function public.admin_pr_due_tick(int) from public, anon, authenticated;

-- 2) phone push opens the PR page
create or replace function public._push_admin_url(p_kind text) returns text
language sql immutable set search_path = public as $$
  select '/admin' || case p_kind
    when 'pr_order' then '#/pr' when 'pr_payment' then '#/pr' when 'admin_pr_due' then '#/pr'
    when 'payment_submitted' then '#/payments'
    when 'application_submitted' then '#/companies' when 'delete_request' then '#/companies' when 'valuation_request' then '#/valuations'
    when 'investor_interest' then '#/interests' when 'investment_proposed' then '#/deals' when 'investment_confirmed' then '#/deals'
    when 'new_member' then '#/users' when 'account_deleted' then '#/deletions'
    when 'new_subscriber' then '#/subscribers'
    when 'new_review' then '#/reviews' when 'new_comment' then '#/reviews' when 'post_comment' then '#/reviews'
    when 'chat_report' then '#/company-messages' when 'chat_new' then '#/company-messages'
    when 'help_new' then '#/help' when 'comp_submitted' then '#/comp'
    when 'app_installed' then '#/dashboard' when 'pr_cancelled' then '#/pr' when 'sub_cancelled' then '#/subs' when 'investment_cancelled' then '#/deals'
    when 'mail_limit' then '#/mail' when 'mail_stuck' then '#/mail' when 'mail_key_expiry' then '#/mail' when 'mail_provider_down' then '#/mail' when 'mail_provider_ok' then '#/mail'
    else '' end $$;

-- 3) show the new mail type in Mail center (edit / switch off) and stop _notify from also sending its own short mail for it
do $$
declare def text; new_def text;
begin
  select pg_get_functiondef('public._mail_kind_defs()'::regprocedure) into def;
  if def not like '%adm_admin_pr_due%' then
    new_def := replace(def, '(''adm_admin_daily'', ''Daily reminder (08:30)'', ''admin''),',
                            '(''adm_admin_daily'', ''Daily reminder (08:30)'', ''admin''), (''adm_admin_pr_due'', ''PR posts due today - 3 reminders (11:00, 15:00, 19:00)'', ''admin''),');
    if new_def = def then raise exception 'mail kind list not patched'; end if;
    execute new_def;
  end if;
  select pg_get_functiondef('public._notify(uuid,boolean,text,text,text,text,text,text,jsonb)'::regprocedure) into def;
  if def not like '%admin_pr_due%' then
    new_def := replace(def, 'p_kind <> ''admin_daily''', 'p_kind not in (''admin_daily'', ''admin_pr_due'')');
    if new_def = def then raise exception '_notify not patched'; end if;
    execute new_def;
  end if;
end $$;

-- 4) the three daily runs (UTC = Dhaka - 6 h): 11:00, 15:00, 19:00 Dhaka
select cron.schedule('vosb-pr-due-1', '0 5 * * *',  $$ select public.admin_pr_due_tick(1) $$);
select cron.schedule('vosb-pr-due-2', '0 9 * * *',  $$ select public.admin_pr_due_tick(2) $$);
select cron.schedule('vosb-pr-due-3', '0 13 * * *', $$ select public.admin_pr_due_tick(3) $$);

-- 5) mail text template for the new admin mail type (same plain {title}/{body} layout as the 08:30 daily reminder)
do $$
declare def text; new_def text;
  old_row constant text := '($q$adm_admin_daily$q$, $q${title}$q$, $q${title}$q$, $q${body}$q$, $q${body}$q$, null, null)';
begin
  select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = '_mail_default' and p.pronamespace = 'public'::regnamespace;
  if def not like '%adm_admin_pr_due%' then
    new_def := replace(def, old_row, old_row || E',\n    ' || replace(old_row, 'adm_admin_daily', 'adm_admin_pr_due'));
    if new_def = def then raise exception 'mail default not patched'; end if;
    execute new_def;
  end if;
end $$;
