-- update-112: Mail center overview + "who got what" filter, correct mail counts, admin e-mails and daily admin reminders (16 Dec 2026).
-- No paid service. Same outbox (comp_mail_outbox) and comp-mail sender as all other mail.

------------------------------------------------------------------ 1. admin switch (stored with the other mail switches; default ON)
create or replace function public.admin_user_mail_set(p_cat text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare cur jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_cat not in ('welcome', 'orders', 'company', 'admin') then raise exception 'unknown group'; end if;
  select value into cur from public.site_settings where key = 'user_mail';
  insert into public.site_settings (key, value, updated_at) values ('user_mail', coalesce(cur, '{}'::jsonb) || jsonb_build_object(p_cat, coalesce(p_on, true)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create or replace function public.admin_user_mail_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('welcome', public._user_mail_on('welcome'), 'orders', public._user_mail_on('orders'), 'company', public._user_mail_on('company'),
    'admin', public._user_mail_on('admin'), 'comp', public._comp_mail_on(), 'sub', public._sub_mail_on(),
    'waiting', (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending')),
    'unconfirmed', (select count(*) from public.comp_mail_outbox where status = 'waiting'),
    'failed', (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'sent_7d', (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at > now() - interval '7 days'));
end $$;

------------------------------------------------------------------ 2. one honest set of mail numbers (members + help desk + newsletter)
create or replace function public.admin_mail_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  with u as (
    select 'member'::text src, o.kind, o.status, o.to_email, o.created_at, o.sent_at from public.comp_mail_outbox o
    union all select 'help', 'help', h.status, h.to_email, h.created_at, h.sent_at from public.help_mail_outbox h
  ), k as (
    select kind, src,
      count(*) filter (where status = 'sent' and sent_at > now() - interval '24 hours') sent_24h,
      count(*) filter (where status = 'sent' and sent_at > now() - interval '7 days') sent_7d,
      count(*) filter (where status = 'sent') sent_total,
      count(*) filter (where status in ('queued', 'sending', 'waiting')) waiting,
      count(*) filter (where status = 'failed') failed,
      count(distinct to_email) filter (where status = 'sent' and sent_at > now() - interval '7 days') people_7d,
      max(coalesce(sent_at, created_at)) last_at
    from u group by kind, src
  )
  select jsonb_build_object(
    'sent_24h', public.mail_sent_24h(),
    'newsletter_24h', (select count(*) from public.campaign_sends where status = 'sent' and sent_at > now() - interval '24 hours'),
    'member_24h', (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours'),
    'help_24h', (select count(*) from public.help_mail_outbox where status = 'sent' and sent_at > now() - interval '24 hours'),
    'sent_7d', (select count(*) from u where status = 'sent' and sent_at > now() - interval '7 days'),
    'waiting', (select count(*) from u where status in ('queued', 'sending', 'waiting')),
    'failed', (select count(*) from u where status = 'failed'),
    'by_kind', coalesce((select jsonb_agg(to_jsonb(k) order by k.last_at desc nulls last) from k), '[]'::jsonb)) into r;
  return r;
end $$;

-- admin_mail_log gets a "type" filter (p_kind) so the owner can open one section and see every person who got it
drop function if exists public.admin_mail_log(text, text, text, integer, integer);
create or replace function public.admin_mail_log(p_q text default null, p_status text default null, p_src text default 'all', p_limit integer default 50, p_offset integer default 0, p_kind text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare q text; lim int := least(greatest(coalesce(p_limit, 50), 1), 100); off int := greatest(coalesce(p_offset, 0), 0); tot int; rows jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  q := nullif(btrim(coalesce(p_q, '')), '');
  if q is not null then q := '%' || replace(replace(replace(left(q, 80), '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  if p_status is not null and p_status not in ('queued','sending','sent','failed','skipped','waiting','expired','cancelled') then raise exception 'Bad status'; end if;
  if p_src not in ('all', 'member', 'help') then raise exception 'Bad source'; end if;
  if p_kind is not null and p_kind !~ '^[a-z_]{1,30}$' then raise exception 'Bad type'; end if;
  with m as (
    select o.id, 'member'::text src, o.to_email, p.full_name, o.kind, o.notif_kind, coalesce(o.subject_en, o.subject_bn, '') subject, o.status, o.error, o.attempts, o.created_at, o.sent_at, o.broadcast_id
    from public.comp_mail_outbox o left join public.profiles p on p.id = o.user_id
    where p_src in ('all', 'member')
    union all
    select h.id, 'help', h.to_email, null, 'help', null, 'Reply: ' || left(coalesce(h.body, ''), 110), h.status, h.error, h.attempts, h.created_at, h.sent_at, null
    from public.help_mail_outbox h where p_src in ('all', 'help')
  ), f as (
    select * from m where (p_status is null or status = p_status) and (p_kind is null or kind = p_kind)
      and (q is null or to_email ilike q or coalesce(full_name, '') ilike q or subject ilike q or kind ilike q)
  )
  select (select count(*) from f), coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
  into tot, rows from (select * from f order by created_at desc limit lim offset off) x;
  return jsonb_build_object('total', tot, 'rows', rows);
end $$;
revoke all on function public.admin_mail_log(text, text, text, integer, integer, text), public.admin_mail_overview() from public, anon;
grant execute on function public.admin_mail_log(text, text, text, integer, integer, text), public.admin_mail_overview() to authenticated;

-- Today card: failed / waiting now count member mail AND help-desk mail
do $$
declare v text; v2 text;
begin
  v := pg_get_functiondef('public.admin_today()'::regprocedure);
  v2 := replace(v, '(select count(*) from public.comp_mail_outbox where status = ''failed'')',
                   '((select count(*) from public.comp_mail_outbox where status = ''failed'') + (select count(*) from public.help_mail_outbox where status = ''failed''))');
  v2 := replace(v2, '(select count(*) from public.comp_mail_outbox where status in (''queued'',''sending'') and created_at < now() - interval ''15 minutes'')',
                    '((select count(*) from public.comp_mail_outbox where status in (''queued'',''sending'') and created_at < now() - interval ''15 minutes'') + (select count(*) from public.help_mail_outbox where status in (''queued'',''sending'') and created_at < now() - interval ''15 minutes''))');
  if v2 = v then raise exception 'admin_today was not changed'; end if;
  execute v2;
end $$;

------------------------------------------------------------------ 3. admin e-mails (to the owner)
create or replace function public._admin_mail(p_subject text, p_body text, p_link text, p_dedupe text default null) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; em text;
begin
  begin
    if not public._user_mail_on('admin') then return false; end if;
    select id, lower(email) into uid, em from auth.users where lower(email) = 'rakib@voiceofstartup.bd';
    if uid is null then return false; end if;
    if p_dedupe is not null and exists (select 1 from public.comp_mail_outbox where kind = 'admin' and notif_kind = p_dedupe and created_at > now() - interval '20 hours') then return false; end if;
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
    values (uid, em, left(p_subject, 190), left(p_subject, 190), p_body, p_body, left(p_link, 200), 'admin', 'queued', left(coalesce(p_dedupe, 'admin'), 60));
    return true;
  exception when others then raise warning 'admin mail: %', sqlerrm; return false;
  end;
end $$;

-- _notify: the admin notices that need action are also mailed to the owner (one mail per event)
create or replace function public._notify(p_user uuid, p_admin boolean, p_kind text, p_t_en text, p_t_bn text, p_b_en text, p_b_bn text, p_link text, p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare adm uuid; cfg jsonb := public._push_cfg(); tbn text; ten text; recent int; cap int := case when p_kind = 'site_update' then 2000 else 500 end;
begin
  if p_user is null and not coalesce(p_admin, false) then return; end if;
  insert into public.notifications (user_id, for_admin, kind, title_en, title_bn, body_en, body_bn, link, data)
  values (p_user, coalesce(p_admin, false), p_kind, left(p_t_en, 160), left(p_t_bn, 160), left(p_b_en, cap), left(p_b_bn, cap), left(p_link, 200), coalesce(p_data, '{}'::jsonb));
  tbn := coalesce(nullif(left(p_t_bn, 120), ''), left(p_t_en, 120), 'VOSB');
  ten := coalesce(nullif(left(p_t_en, 120), ''), left(p_t_bn, 120), 'VOSB');
  if p_user is not null and coalesce((cfg ->> 'auto_members')::boolean, true)
     and exists (select 1 from public.push_subscriptions where user_id = p_user and disabled_at is null) then
    insert into public.push_outbox (kind, audience, user_id, title_bn, title_en, body_bn, body_en, url)
    values ('user', 'user', p_user, tbn, ten, left(p_b_bn, 180), left(p_b_en, 180),
            coalesce(nullif(case when p_link ~ '^/' and p_link !~ '^/admin' then left(p_link, 300) end, ''), '/account'));
  end if;
  if coalesce(p_admin, false) and coalesce((cfg ->> 'auto_admin')::boolean, true)
     and not coalesce((cfg -> 'admin_off') ? public._push_admin_cat(p_kind), false) then
    select count(*) into recent from public.push_outbox where kind = 'admin' and created_at > now() - interval '5 minutes';
    if recent < 15 then
      for adm in select s.user_id from public.push_subscriptions s join auth.users u on u.id = s.user_id
                 where s.disabled_at is null and lower(u.email) = 'rakib@voiceofstartup.bd' group by s.user_id loop
        insert into public.push_outbox (kind, audience, user_id, title_bn, title_en, body_bn, body_en, url)
        values ('admin', 'user', adm, tbn, ten, left(p_b_bn, 180), left(p_b_en, 180), public._push_admin_url(p_kind));
      end loop;
    end if;
  end if;
  if coalesce(p_admin, false) and p_kind in ('payment_submitted', 'pr_payment', 'pr_order', 'comp_submitted', 'application_submitted', 'valuation_request', 'delete_request', 'investor_interest', 'investment_proposed', 'investment_confirmed', 'chat_report', 'account_deleted', 'help_new') then
    perform public._admin_mail('Admin alert: ' || left(coalesce(p_t_en, p_kind), 150),
      'Hello,' || E'\n\n' || coalesce(p_t_en, p_kind) || case when coalesce(p_b_en, '') <> '' then E'\n\n' || p_b_en else '' end || E'\n\nOpen the admin panel to take action.',
      coalesce(nullif(public._push_admin_url(p_kind), '/admin'), '/admin'));
  end if;
end $function$;
revoke all on function public._notify(uuid, boolean, text, text, text, text, text, text, jsonb), public._admin_mail(text, text, text, text) from public, anon, authenticated;

------------------------------------------------------------------ 4. daily reminder: payments waiting + PR items to publish (mail + bell + phone push), every morning until done
create or replace function public.admin_daily_tick() returns text
language plpgsql security definer set search_path = public, auth as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; pay text := ''; pr text := ''; np int := 0; nr int := 0; x record; subj text; body text; shortb text;
begin
  select count(*) into np from (
    select 1 from public.pr_orders where deleted_at is null and pay_status = 'pending'
    union all select 1 from public.listing_payments where status = 'pending'
    union all select 1 from public.pr_sub_periods where pay_status = 'pending'
    union all select 1 from public.comp_applications where pay_status = 'pending' and not hidden) q;
  for x in
    select 'PR order ' || o.order_no || ' - ' || coalesce(o.service_name_en, 'PR service') || ' - BDT ' || coalesce(o.amount, 0)::text || ' - waiting ' || greatest(extract(epoch from now() - o.created_at) / 3600, 0)::int || ' h' l, o.created_at t
      from public.pr_orders o where o.deleted_at is null and o.pay_status = 'pending'
    union all select 'Company listing ' || lp.invoice_no || ' - BDT ' || coalesce(lp.amount, 0)::text || ' - waiting ' || greatest(extract(epoch from now() - lp.created_at) / 3600, 0)::int || ' h', lp.created_at
      from public.listing_payments lp where lp.status = 'pending'
    union all select 'Monthly plan payment - BDT ' || coalesce(sp.price, 0)::text || ' - waiting ' || greatest(extract(epoch from now() - sp.updated_at) / 3600, 0)::int || ' h', sp.updated_at
      from public.pr_sub_periods sp where sp.pay_status = 'pending'
    union all select 'Competition entry fee - ' || coalesce(a.startup_name, '') || ' - BDT ' || coalesce(a.pay_amount, 0)::text || ' - waiting ' || greatest(extract(epoch from now() - coalesce(a.pay_at, a.updated_at)) / 3600, 0)::int || ' h', coalesce(a.pay_at, a.updated_at)
      from public.comp_applications a where a.pay_status = 'pending' and not a.hidden
    order by 2 limit 20 loop
    pay := pay || '• ' || x.l || E'\n';
  end loop;
  if np > 20 then pay := pay || '• ...and ' || (np - 20) || E' more\n'; end if;

  select count(*) into nr from (select 1 from public.pr_bookings b join public.pr_orders o on o.id = b.order_id
     where o.deleted_at is null and o.status not in ('delivered', 'cancelled', 'rejected') and b.day <= d + 3 group by o.id) q;
  for x in
    select o.order_no, coalesce(o.service_name_en, 'PR service') svc, coalesce(nullif(btrim(p.full_name), ''), o.user_email, '') cust, min(b.day) due
      from public.pr_bookings b join public.pr_orders o on o.id = b.order_id left join public.profiles p on p.id = o.user_id
     where o.deleted_at is null and o.status not in ('delivered', 'cancelled', 'rejected') and b.day <= d + 3
     group by o.id, o.order_no, o.service_name_en, p.full_name, o.user_email order by min(b.day), o.order_no limit 25 loop
    pr := pr || '• ' || x.order_no || ' - ' || x.svc || case when x.cust <> '' then ' - ' || x.cust else '' end || ' - ' ||
      case when x.due < d then 'OVERDUE by ' || (d - x.due) || case when d - x.due = 1 then ' day' else ' days' end || ' (was ' || to_char(x.due, 'DD Mon') || ')'
           when x.due = d then 'DUE TODAY' else 'due ' || to_char(x.due, 'DD Mon') || ' (in ' || (x.due - d) || case when x.due - d = 1 then ' day)' else ' days)' end end || E'\n';
  end loop;
  if nr > 25 then pr := pr || '• ...and ' || (nr - 25) || E' more\n'; end if;
  if nr = 0 and np = 0 then return 'nothing to remind'; end if;

  subj := 'Daily reminder: ' || concat_ws(', ', case when np > 0 then np || case when np = 1 then ' payment to check' else ' payments to check' end end,
                                              case when nr > 0 then nr || case when nr = 1 then ' PR item to publish' else ' PR items to publish' end end);
  body := 'Good morning,' || E'\n\nHere is what needs you today (' || to_char(d, 'DD Mon YYYY') || E').\n\n' ||
          case when np > 0 then 'Payments waiting for your check (' || np || E'):\n' || pay || E'\n' else '' end ||
          case when nr > 0 then 'PR items to publish - due within 3 days or late (' || nr || E'):\n' || pr || E'\n' else '' end ||
          'This reminder comes every morning until each item is done.';
  perform public._admin_mail(subj, body, '/admin#/today', 'daily:' || d::text);
  shortb := concat_ws(' · ', case when np > 0 then np || ' payment(s) waiting' end, case when nr > 0 then nr || ' PR to publish' end);
  perform public._notify(null, true, 'admin_daily', subj, 'আজকের অ্যাডমিন রিমাইন্ডার: ' || shortb, shortb, shortb, '/admin#/today');
  return subj;
end $$;
revoke all on function public.admin_daily_tick() from public, anon, authenticated;

select cron.unschedule('vosb-admin-daily') where exists (select 1 from cron.job where jobname = 'vosb-admin-daily');
select cron.schedule('vosb-admin-daily', '30 2 * * *', 'select public.admin_daily_tick()');   -- 08:30 Dhaka
