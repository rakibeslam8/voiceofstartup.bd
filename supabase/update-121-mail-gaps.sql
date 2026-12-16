-- update-121: closes the remaining automatic-mail gaps (new events from now on, nothing old is sent):
--  * account deleted by the member -> one confirmation e-mail (address and text are scrubbed from the mail log after 7 days)
--  * competition "applications close within 48 hours" reminder for a saved (draft) application
--  * a reply to a member's comment (company page or article) -> bell + e-mail (max 3 e-mails per person per day, the rest bell only); own category "community"
--  * Brevo delivery events (bounce / blocked / spam / invalid / unsubscribed / delivered): edge function brevo-events -> mail_event_record();
--    bad addresses are remembered in mail_suppressions and later mail to them is skipped (status 'skipped'); the Mail center shows "Bounced" and lets the owner allow an address again
--  * the daily limit can be changed by the owner in Mail center (must match the DAILY_LIMIT secret in Supabase)

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

-- ---------- delivery tracking + suppression ----------
alter table public.comp_mail_outbox add column if not exists delivery text;
create table if not exists public.mail_suppressions (
  email text primary key,
  reason text not null,
  reason_text text,
  hits int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
alter table public.mail_suppressions enable row level security;
revoke all on public.mail_suppressions from public, anon, authenticated;

create or replace function public._mail_suppressed(p_email text, p_lane int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mail_suppressions s where s.email = lower(coalesce(p_email, ''))
    and (s.reason in ('hard_bounce', 'blocked', 'spam', 'invalid_email') or (s.reason = 'unsubscribed' and p_lane > 1))) $$;
revoke all on function public._mail_suppressed(text, int) from public, anon, authenticated;

create or replace function public.trg_comp_mail_lane() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.lane := public._mail_lane(new.kind, new.notif_kind, new.broadcast_id, new.cert_ids, new.subject_en);
  if new.status in ('queued', 'waiting') and public._mail_suppressed(new.to_email, new.lane) then
    new.status := 'skipped'; new.error := 'This address bounced, was blocked, marked spam or unsubscribed, so it was not sent';
  elsif new.lane > 1 and new.status = 'queued' then new.status := 'later'; end if;
  return new;
end $$;

create or replace function public.mail_event_record(p_email text, p_event text, p_reason text default null) returns int
language plpgsql security definer set search_path = public as $$
declare em text := lower(btrim(coalesce(p_email, ''))); ev text := regexp_replace(lower(coalesce(p_event, '')), '[^a-z]', '', 'g'); d text; n int := 0;
begin
  if length(em) > 200 or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return 0; end if;
  d := case ev when 'hardbounce' then 'hard_bounce' when 'softbounce' then 'soft_bounce' when 'blocked' then 'blocked' when 'spam' then 'spam' when 'complaint' then 'spam'
    when 'invalid' then 'invalid_email' when 'invalidemail' then 'invalid_email' when 'unsubscribed' then 'unsubscribed' when 'delivered' then 'delivered' else null end;
  if d is null then return 0; end if;
  if d = 'delivered' then
    update public.comp_mail_outbox set delivery = 'delivered' where lower(to_email) = em and status = 'sent' and sent_at > now() - interval '3 days' and delivery is null;
    get diagnostics n = row_count; return n;
  end if;
  update public.comp_mail_outbox set delivery = d where lower(to_email) = em and status = 'sent' and sent_at > now() - interval '3 days' and (delivery is null or delivery in ('delivered', 'soft_bounce'));
  get diagnostics n = row_count;
  if d <> 'soft_bounce' then
    insert into public.mail_suppressions (email, reason, reason_text, hits, last_at) values (em, d, left(p_reason, 200), 1, now())
    on conflict (email) do update set reason = excluded.reason, reason_text = excluded.reason_text, hits = public.mail_suppressions.hits + 1, last_at = now();
  end if;
  return n;
end $$;
revoke all on function public.mail_event_record(text, text, text) from public, anon, authenticated;
grant execute on function public.mail_event_record(text, text, text) to service_role;

create or replace function public.admin_mail_suppressions() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.last_at desc) from (select email, reason, reason_text, hits, last_at from public.mail_suppressions order by last_at desc limit 100) x), '[]'::jsonb);
end $$;
revoke all on function public.admin_mail_suppressions() from public, anon;
grant execute on function public.admin_mail_suppressions() to authenticated;

create or replace function public.admin_mail_suppression_clear(p_email text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.mail_suppressions where email = lower(btrim(coalesce(p_email, '')));
end $$;
revoke all on function public.admin_mail_suppression_clear(text) from public, anon;
grant execute on function public.admin_mail_suppression_clear(text) to authenticated;

select pg_temp._patch('admin_mail_log', $a$o.sent_at, o.broadcast_id$a$, $a$o.sent_at, o.broadcast_id, o.delivery$a$);
select pg_temp._patch('admin_mail_log', $a$h.sent_at, null$a$, $a$h.sent_at, null, null::text$a$);

-- ---------- daily limit (owner) ----------
create or replace function public.admin_mail_limit_set(p_limit int) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_limit is null or p_limit < 20 or p_limit > 20000 then raise exception 'The limit must be between 20 and 20000'; end if;
  insert into public.site_settings (key, value, updated_at) values ('mail_daily_limit', to_jsonb(p_limit), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return p_limit;
end $$;
revoke all on function public.admin_mail_limit_set(int) from public, anon;
grant execute on function public.admin_mail_limit_set(int) to authenticated;

-- ---------- category "community" + new kinds ----------
select pg_temp._patch('_user_mail_cat', $a$else null end$a$, $a$when k = 'comment_reply' then 'community' else null end$a$);
select pg_temp._patch('_user_mail_cat', $a$'nudge_investor_waiting') then 'company'$a$, $a$'nudge_investor_waiting','account_deleted_self','nudge_comp_closing') then 'company'$a$);
select pg_temp._patch('admin_user_mail_set', $a$('welcome', 'orders', 'company', 'admin')$a$, $a$('welcome', 'orders', 'company', 'community', 'admin')$a$);
select pg_temp._patch('admin_user_mail_status', $a$'company', public._user_mail_on('company'),$a$, $a$'company', public._user_mail_on('company'), 'community', public._user_mail_on('community'),$a$);
select pg_temp._patch('_mail_lane', $a$when p_kind in ('invoice', 'admin') then 1$a$, $a$when coalesce(p_notif, '') = 'comment_reply' then 2
    when p_kind in ('invoice', 'admin') then 1$a$);
select pg_temp._patch('_mail_kind_defs', $a$('adm_mail_key_expiry', 'E-mail sender key about to expire', 'admin')$a$, $a$('adm_mail_key_expiry', 'E-mail sender key about to expire', 'admin'), ('comment_reply', 'Reply to your comment', 'community'), ('account_deleted_self', 'Account deleted (confirmation to the member)', 'company'), ('nudge_comp_closing', 'Reminder: competition applications close soon', 'company')$a$);
select pg_temp._patch('_mail_default', $a$) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$, $a$,
    ($q$comment_reply$q$, $q$New reply to your comment$q$, $q$আপনার মন্তব্যের উত্তর এসেছে$q$, $q${body}

Open the page to read the reply and answer.$q$, $q${body}

পেজটি খুলে উত্তর পড়ুন ও জবাব দিন।$q$, $q$Community$q$, $q$কমিউনিটি$q$),
    ($q$account_deleted_self$q$, $q$Your VOSB account has been deleted$q$, $q$আপনার VOSB অ্যাকাউন্ট মুছে ফেলা হয়েছে$q$, $q$Your Voice of Startup Bangladesh account has been deleted at your request. Your sign-in and profile are gone, and you will not get more account e-mails from us.

Some records we must keep, such as payment and invoice records, stay with us. If you did not ask for this, or you want to come back one day, write to editor@voiceofstartup.bd.

We wish you well.$q$, $q$আপনার অনুরোধে Voice of Startup Bangladesh-এ আপনার অ্যাকাউন্ট মুছে ফেলা হয়েছে। আপনার সাইন-ইন ও প্রোফাইল নেই, আর অ্যাকাউন্টের ই-মেইল পাবেন না।

পেমেন্ট ও ইনভয়েসের মতো যে রেকর্ড রাখা বাধ্যতামূলক তা থাকবে। আপনি না চেয়ে থাকলে বা ফিরে আসতে চাইলে editor@voiceofstartup.bd-এ লিখুন।$q$, $q$Account$q$, $q$অ্যাকাউন্ট$q$),
    ($q$nudge_comp_closing$q$, $q$Applications close soon: your application is not submitted$q$, $q$আবেদন শীঘ্রই বন্ধ হচ্ছে: আপনার আবেদন জমা হয়নি$q$, $q$Applications for the National Startup Competition close soon, and your application is still not submitted.

{body}

Open My competition and submit before the deadline. Applications that are not submitted are not reviewed.$q$, $q$জাতীয় স্টার্টআপ প্রতিযোগিতার আবেদন শীঘ্রই বন্ধ হচ্ছে, কিন্তু আপনার আবেদন এখনও জমা হয়নি।

{body}

সময়ের মধ্যে ‘আমার প্রতিযোগিতা’ খুলে জমা দিন। জমা না দিলে আবেদন পর্যালোচনা হয় না।$q$, $q$Competition$q$, $q$প্রতিযোগিতা$q$)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$);
select pg_temp._patch('_mail_samples', $a$) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$, $a$,
    (97, $q$account_deleted_self$q$, $q$Your account has been deleted$q$, $q$আপনার অ্যাকাউন্ট মুছে ফেলা হয়েছে$q$, '', '', $q$/$q$),
    (98, $q$nudge_comp_closing$q$, $q$Applications close soon: Sample Foods$q$, $q$আবেদন শীঘ্রই বন্ধ হচ্ছে: Sample Foods$q$, $q$Sample Foods · National Startup Competition · closes 18 Dec, 11:59 PM$q$, $q$Sample Foods · জাতীয় স্টার্টআপ প্রতিযোগিতা · বন্ধ ১৮ ডিসেম্বর, রাত ১১:৫৯$q$, $q$/competition#/my$q$),
    (99, $q$comment_reply$q$, $q$New reply to your comment$q$, $q$আপনার মন্তব্যের উত্তর এসেছে$q$, $q$Rina Akter replied on Sample Foods Ltd: “Thank you, we ship nationwide.”$q$, $q$Rina Akter উত্তর দিয়েছেন: “Thank you, we ship nationwide.”$q$, $q$/company/sample-foods$q$)
  ) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$);

-- ---------- comment replies ----------
create or replace function public.trg_reply_notify_company() returns trigger language plpgsql security definer set search_path = public as $$
declare pu uuid; cs text; cn text; recent int;
begin
  if new.parent_id is null or new.status <> 'published' or new.user_id is null then return null; end if;
  select user_id into pu from public.company_comments where id = new.parent_id;
  if pu is null or pu = new.user_id then return null; end if;
  select slug, name into cs, cn from public.companies where id = new.company_id;
  select count(*) into recent from public.notifications where user_id = pu and kind = 'comment_reply' and created_at > now() - interval '24 hours';
  perform public._notify(pu, false, 'comment_reply', 'New reply to your comment', 'আপনার মন্তব্যের উত্তর এসেছে',
    coalesce(nullif(new.author_name, ''), 'Someone') || ' replied on ' || coalesce(cn, 'a company page') || ': “' || left(coalesce(new.body, ''), 140) || '”',
    coalesce(nullif(new.author_name, ''), 'কেউ') || ' উত্তর দিয়েছেন: “' || left(coalesce(new.body, ''), 140) || '”',
    coalesce('/company/' || cs, '/'), case when recent >= 3 then jsonb_build_object('email', false) else '{}'::jsonb end);
  return null;
end $$;
revoke all on function public.trg_reply_notify_company() from public, anon, authenticated;
create or replace trigger trg_reply_notify_company after insert on public.company_comments for each row execute function public.trg_reply_notify_company();

create or replace function public.trg_reply_notify_post() returns trigger language plpgsql security definer set search_path = public as $$
declare pu uuid; ps text; pt text; recent int;
begin
  if new.parent_id is null or new.status <> 'published' or new.user_id is null then return null; end if;
  select user_id into pu from public.post_comments where id = new.parent_id;
  if pu is null or pu = new.user_id then return null; end if;
  select slug, coalesce(nullif(title_en, ''), title_bn) into ps, pt from public.posts where id = new.post_id;
  select count(*) into recent from public.notifications where user_id = pu and kind = 'comment_reply' and created_at > now() - interval '24 hours';
  perform public._notify(pu, false, 'comment_reply', 'New reply to your comment', 'আপনার মন্তব্যের উত্তর এসেছে',
    coalesce(nullif(new.author_name, ''), 'Someone') || ' replied on “' || left(coalesce(pt, 'an article'), 70) || '”: “' || left(coalesce(new.body, ''), 140) || '”',
    coalesce(nullif(new.author_name, ''), 'কেউ') || ' উত্তর দিয়েছেন: “' || left(coalesce(new.body, ''), 140) || '”',
    coalesce('/read/' || ps, '/'), case when recent >= 3 then jsonb_build_object('email', false) else '{}'::jsonb end);
  return null;
end $$;
revoke all on function public.trg_reply_notify_post() from public, anon, authenticated;
create or replace trigger trg_reply_notify_post after insert on public.post_comments for each row execute function public.trg_reply_notify_post();

-- ---------- account deleted: confirmation mail ----------
select pg_temp._patch('delete_my_account', $a$  delete from auth.users where id = uid;$a$, $a$  perform public._notify(uid, false, 'account_deleted_self', 'Your account has been deleted', 'আপনার অ্যাকাউন্ট মুছে ফেলা হয়েছে', '', '', '/', jsonb_build_object('deleted', true));
  delete from auth.users where id = uid;$a$);

-- ---------- competition closing soon (draft application, applications close within 48 hours) ----------
select pg_temp._patch('member_nudge_more', $a$  return n;$a$, $a$  for r in select a.id, a.user_id uid, coalesce(a.startup_name, 'your startup') nm, coalesce(b.name_en, 'National Startup Competition') bname, b.apply_end
           from public.comp_applications a join public.comp_batches b on b.id = a.batch_id
           where a.status = 'draft' and a.user_id is not null and coalesce(a.hidden, false) = false and b.deleted_at is null and b.published
             and (b.apply_start is null or b.apply_start <= now()) and b.apply_end > now() and b.apply_end <= now() + interval '48 hours' order by b.apply_end loop
    exit when n >= cap;
    d8 := to_char(r.apply_end at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM');
    if public._nudge_step('nudge_comp_closing', r.id, r.uid, p_seed, 1, w,
        'Applications close soon: ' || r.nm, 'আবেদন শীঘ্রই বন্ধ হচ্ছে: ' || r.nm,
        r.nm || ' · ' || r.bname || ' · closes ' || d8, r.nm || ' · ' || r.bname || ' · বন্ধ ' || d8,
        '/competition#/my', jsonb_build_object('application', r.id)) then n := n + 1; end if;
  end loop;
  return n;$a$);

-- ---------- watch tick: count bounces, scrub deleted-account mails after 7 days ----------
select pg_temp._patch('mail_watch_tick', $a$status = 'failed' and created_at > now() - interval '24 hours')
       + (select count(*) from public.help_mail_outbox$a$, $a$(status = 'failed' or delivery in ('hard_bounce', 'blocked', 'spam', 'invalid_email')) and created_at > now() - interval '24 hours')
       + (select count(*) from public.help_mail_outbox$a$);
select pg_temp._patch('mail_watch_tick', $a$e-mails failed in the last 24 hours:$a$, $a$e-mails failed or bounced in the last 24 hours:$a$);
select pg_temp._patch('mail_watch_tick', $a$  return n;$a$, $a$  update public.comp_mail_outbox set to_email = 'deleted-account@invalid', user_id = null, subject_en = 'Account deleted', subject_bn = 'Account deleted', body_en = '(removed after account deletion)', body_bn = '(removed after account deletion)'
    where notif_kind = 'account_deleted_self' and status in ('sent', 'failed', 'expired', 'skipped') and created_at < now() - interval '7 days' and to_email <> 'deleted-account@invalid';
  return n;$a$);
