-- update-101: automatic e-mails to members (no paid service; same in-house queue and worker as the competition / subscription e-mails)
--
-- The site already writes an in-app notification for every member event (table notifications). Until now only competition and
-- subscription notices were also e-mailed. From now on these are e-mailed too, automatically, by the same worker (comp-mail):
--   welcome  : once, after a new member's address is confirmed
--   orders   : PR order received / payment received / quote ready / payment confirmed or rejected / publish date changed ...
--   company  : company directory (application received, in review, changes asked, live, rejected, removed/restored, transferred),
--              listing payment received / confirmed / rejected, valuation answers, deletion answers, investor interest and
--              investment notices
--   (unchanged) competition updates and monthly-subscription notices
-- The owner can switch welcome / orders / company on or off (Admin -> Newsletter -> "Automatic e-mails to members").
-- A mail problem can NEVER block what the member was doing: every new trigger swallows its own errors.

-- 1) outbox: two more states
alter table public.comp_mail_outbox drop constraint if exists comp_mail_outbox_status_check;
alter table public.comp_mail_outbox add constraint comp_mail_outbox_status_check
  check (status = any (array['queued','sending','sent','failed','skipped','waiting','expired']));
create unique index if not exists comp_mail_outbox_one_welcome on public.comp_mail_outbox (user_id) where kind = 'welcome';

-- 2) which notification kinds are e-mailed, and the owner's switches
create or replace function public._user_mail_cat(k text) returns text language sql immutable set search_path = public as $$
  select case
    when k = 'welcome' then 'welcome'
    when k in ('pr_received','pr_payment_sent','pr_status','pr_paid','pr_pay_rejected','pr_quote') then 'orders'
    when k in ('application_submitted','company_in_review','company_changes_requested','company_published','company_rejected','company_removed','company_restored','company_transferred',
               'payment_received','payment_verified','payment_rejected','valuation_approved','valuation_rejected','delete_request_sent','delete_approved','delete_rejected',
               'investor_interest','investment_proposed','investment_confirmed','investment_verified','investment_cancelled','invest_toggle') then 'company'
    else null end $$;

create or replace function public._user_mail_on(cat text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> cat)::boolean from public.site_settings where key = 'user_mail'), true) $$;

-- 3) the queue trigger (was: competition + subscription only)
create or replace function public.trg_comp_mail_enqueue() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text; confirmed timestamptz; cat text; k text; st text := 'queued';
begin
  begin
    if new.for_admin or new.user_id is null then return null; end if;
    if new.kind in ('comp_stage', 'comp_update') then k := 'comp';
    elsif new.kind = 'sub_notice' then k := 'sub';
    else
      cat := public._user_mail_cat(new.kind);
      if cat is null then return null; end if;
      k := case cat when 'welcome' then 'welcome' when 'orders' then 'order' else 'company' end;
    end if;
    if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
    if k = 'sub' then if not public._sub_mail_on() then return null; end if;
    elsif k = 'comp' then if not public._comp_mail_on() then return null; end if;
    else if not public._user_mail_on(cat) then return null; end if; end if;
    select lower(email), email_confirmed_at into em, confirmed from auth.users where id = new.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
    if exists (select 1 from public.profiles where id = new.user_id and disabled_at is not null) then return null; end if;
    if k = 'welcome' then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = 'welcome') then return null; end if;
      if confirmed is null then st := 'waiting'; end if;      -- never greet an address that was not confirmed (nobody can sign up a stranger)
    elsif k in ('order', 'company') then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = k and subject_en is not distinct from new.title_en and created_at > now() - interval '10 minutes') then return null; end if;
    end if;
    insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status)
    values (new.id, new.user_id, em, new.title_en, new.title_bn, new.body_en, new.body_bn, new.link, k, st);
  exception when others then
    null;   -- e-mail is a copy; it must never stop the real action
  end;
  return null;
end $$;

-- 4) welcome notification for every NEW member (existing members are not greeted retroactively)
create or replace function public.trg_welcome_member() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if public.is_admin() then return new; end if;
    perform public._notify(new.id, false, 'welcome',
      'Welcome to Voice of Startup Bangladesh', 'ভয়েস অব স্টার্টআপ বাংলাদেশে স্বাগতম',
      'Your account is ready. Read verified startup, business and funding news, list your company in the directory, join the National Startup Competition or promote your brand. Everything about your account, orders and company is in My account.',
      'আপনার অ্যাকাউন্ট তৈরি হয়েছে। যাচাইকৃত স্টার্টআপ, ব্যবসা ও বিনিয়োগের খবর পড়ুন, ডিরেক্টরিতে আপনার কোম্পানি যুক্ত করুন, জাতীয় স্টার্টআপ প্রতিযোগিতায় অংশ নিন বা আপনার ব্র্যান্ড প্রচার করুন। অ্যাকাউন্ট, অর্ডার ও কোম্পানির সব তথ্য “আমার অ্যাকাউন্ট”-এ আছে।',
      '/account');
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists trg_welcome_member on public.profiles;
create trigger trg_welcome_member after insert on public.profiles for each row execute function public.trg_welcome_member();

-- 5) the buyer gets a message for what HE did (order placed / payment sent) — only when the buyer himself acts, never when the admin edits
create or replace function public.trg_pr_buyer_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare ne text; nb text; pay boolean;
begin
  begin
    if new.user_id is null or new.sub_id is not null or auth.uid() is distinct from new.user_id then return null; end if;
    ne := coalesce(nullif(new.service_name_en, ''), 'your order'); nb := coalesce(nullif(new.service_name_bn, ''), ne);
    if tg_op = 'INSERT' then
      pay := new.pay_status = 'pending';
    else
      if not (new.pay_status = 'pending' and old.pay_status is distinct from 'pending') then return null; end if;
      pay := true;
    end if;
    if pay then
      perform public._notify(new.user_id, false, 'pr_payment_sent', 'Payment received: ' || new.order_no, 'পেমেন্ট পেয়েছি: ' || new.order_no,
        'We received your payment details for ' || ne || '. We will match the transaction and confirm it shortly.',
        'আপনার ' || nb || ' অর্ডারের পেমেন্টের তথ্য পেয়েছি। ট্রানজেকশন মিলিয়ে খুব শিগগির নিশ্চিত করা হবে।', '/pr#orders');
    else
      perform public._notify(new.user_id, false, 'pr_received', 'Order received: ' || new.order_no, 'অর্ডার পেয়েছি: ' || new.order_no,
        'We received your order for ' || ne || '. Our team will review it and tell you the next step here and by e-mail.',
        'আপনার ' || nb || ' অর্ডার পেয়েছি। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।', '/pr#orders');
    end if;
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists pr_buyer_notify on public.pr_orders;
create trigger pr_buyer_notify after insert or update of pay_status on public.pr_orders for each row execute function public.trg_pr_buyer_notify();

create or replace function public.trg_sub_period_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare s public.pr_subscriptions;
begin
  begin
    if not (new.pay_status = 'pending' and old.pay_status is distinct from 'pending') then return null; end if;
    select * into s from public.pr_subscriptions where id = new.sub_id;
    if s.user_id is null or auth.uid() is distinct from s.user_id then return null; end if;
    perform public._notify(s.user_id, false, 'sub_notice', 'Payment received: ' || s.sub_no, 'পেমেন্ট পেয়েছি: ' || s.sub_no,
      'We received your monthly subscription payment details. We will confirm it shortly and your month starts right after.',
      'আপনার মাসিক সাবস্ক্রিপশনের পেমেন্টের তথ্য পেয়েছি। খুব শিগগির নিশ্চিত করা হবে, তারপর আপনার মাস শুরু হবে।', '/pr#subs');
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists sub_period_notify on public.pr_sub_periods;
create trigger sub_period_notify after update of pay_status on public.pr_sub_periods for each row execute function public.trg_sub_period_notify();

create or replace function public.trg_listing_payment_notify() returns trigger language plpgsql security definer set search_path = public as $$
declare ce text; cb text;
begin
  begin
    if new.status is distinct from 'pending' or new.user_id is null or auth.uid() is distinct from new.user_id then return null; end if;
    select coalesce(nullif(name_en, ''), nullif(name, ''), 'your company'), coalesce(nullif(name_bn, ''), nullif(name_en, ''), nullif(name, ''), 'আপনার কোম্পানি') into ce, cb from public.companies where id = new.company_id;
    perform public._notify(new.user_id, false, 'payment_received', 'Payment received: ' || coalesce(new.invoice_no, 'listing fee'), 'পেমেন্ট পেয়েছি: ' || coalesce(new.invoice_no, 'লিস্টিং ফি'),
      'We received your listing payment details for ' || coalesce(ce, 'your company') || '. We will verify it shortly.',
      coalesce(cb, 'আপনার কোম্পানির') || ' লিস্টিং পেমেন্টের তথ্য পেয়েছি। খুব শিগগির যাচাই করা হবে।', '/account');
  exception when others then null;
  end;
  return null;
end $$;
drop trigger if exists listing_payment_notify on public.listing_payments;
create trigger listing_payment_notify after insert on public.listing_payments for each row execute function public.trg_listing_payment_notify();

-- 6) the every-minute tick: release welcome mails once the address is confirmed, retire stale ones
create or replace function public.comp_mail_tick() returns void language plpgsql security definer set search_path = public, vault, auth as $$
declare sec text;
begin
  update public.comp_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  update public.comp_mail_outbox o set status = 'queued' where o.status = 'waiting' and exists (select 1 from auth.users u where u.id = o.user_id and u.email_confirmed_at is not null);
  update public.comp_mail_outbox set status = 'expired', error = 'Address was not confirmed within 7 days' where status = 'waiting' and created_at < now() - interval '7 days';
  update public.comp_mail_outbox set status = 'expired', error = 'Too old to send (more than 14 days waiting)' where status = 'queued' and kind in ('welcome', 'order', 'company') and created_at < now() - interval '14 days';
  if exists (select 1 from public.comp_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $$;

-- 7) owner switches
create or replace function public.admin_user_mail_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('welcome', public._user_mail_on('welcome'), 'orders', public._user_mail_on('orders'), 'company', public._user_mail_on('company'),
    'comp', public._comp_mail_on(), 'sub', public._sub_mail_on(),
    'waiting', (select count(*) from public.comp_mail_outbox where status in ('queued', 'sending')),
    'unconfirmed', (select count(*) from public.comp_mail_outbox where status = 'waiting'),
    'failed', (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'sent_7d', (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at > now() - interval '7 days'));
end $$;
create or replace function public.admin_user_mail_set(p_cat text, p_on boolean) returns void language plpgsql security definer set search_path = public as $$
declare cur jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_cat not in ('welcome', 'orders', 'company') then raise exception 'unknown group'; end if;
  select value into cur from public.site_settings where key = 'user_mail';
  insert into public.site_settings (key, value, updated_at) values ('user_mail', coalesce(cur, '{}'::jsonb) || jsonb_build_object(p_cat, coalesce(p_on, true)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- 8) permissions: trigger functions and helpers are internal; only the two owner RPCs are callable by signed-in users (and they check is_admin)
revoke all on function public._user_mail_cat(text) from public, anon, authenticated;
revoke all on function public._user_mail_on(text) from public, anon, authenticated;
revoke all on function public.trg_comp_mail_enqueue() from public, anon, authenticated;
revoke all on function public.trg_welcome_member() from public, anon, authenticated;
revoke all on function public.trg_pr_buyer_notify() from public, anon, authenticated;
revoke all on function public.trg_sub_period_notify() from public, anon, authenticated;
revoke all on function public.trg_listing_payment_notify() from public, anon, authenticated;
revoke all on function public.comp_mail_tick() from public, anon, authenticated;
revoke all on function public.admin_user_mail_status() from public, anon;
revoke all on function public.admin_user_mail_set(text, boolean) from public, anon;
grant execute on function public.admin_user_mail_status() to authenticated;
grant execute on function public.admin_user_mail_set(text, boolean) to authenticated;
