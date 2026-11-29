-- Update 39 — article notifications at set times (29 Nov 2026)
-- Auto-published articles: ONE push at each set time (default 08:00, 13:10, 17:00, 21:00 Dhaka) that covers every
--   auto-published article since the previous push (lead story = top story ★, else newest with a cover; "+N more").
-- Normal (hand-published) articles: either at once (as before) or at the same kind of set times.
-- Everything else (orders, payments, member updates, admin alerts, announcements, tests) is untouched.
-- Settings live in site_settings 'push_cfg':
--   art_auto   = {"on": true,  "mode": "times", "times": ["08:00","13:10","17:00","21:00"]}   (auto-published articles; always "times")
--   art_manual = {"on": true,  "mode": "now"|"times", "times": [...]}                           (normal articles)
--   auto_articles (old key) is kept equal to art_manual.on.
-- State: push_slot_state (one row per kind: when the last set time was handled and what it sent). NEW TABLE -> in the backup list.

create table if not exists public.push_slot_state (
  kind text primary key check (kind in ('auto','manual')),
  last_slot timestamptz,          -- the latest set time that has been handled (sent or skipped)
  last_run_at timestamptz not null default now(),   -- auto: only articles published after this moment are waiting
  last_sent_at timestamptz,
  last_n integer not null default 0,
  last_note text
);
alter table public.push_slot_state enable row level security;     -- no policies on purpose: only the functions below touch it
revoke all on public.push_slot_state from public, anon, authenticated;
insert into public.push_slot_state (kind, last_run_at) values ('auto', now()), ('manual', now()) on conflict (kind) do nothing;

-- normalised settings for one kind ('auto' | 'manual')
create or replace function public._push_art(k text) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb := public._push_cfg(); c jsonb := coalesce(cfg -> ('art_' || k), '{}'::jsonb); tm jsonb; md text;
begin
  tm := case when jsonb_typeof(c -> 'times') = 'array' and jsonb_array_length(c -> 'times') > 0 then c -> 'times' else '["08:00","13:10","17:00","21:00"]'::jsonb end;
  md := case when k = 'auto' then 'times' when c ->> 'mode' = 'times' then 'times' else 'now' end;
  return jsonb_build_object('on', coalesce((c ->> 'on')::boolean, case when k = 'manual' then coalesce((cfg ->> 'auto_articles')::boolean, true) else true end),
                            'mode', md, 'times', tm);
end $$;
revoke all on function public._push_art(text) from public, anon, authenticated;

-- the Bangla digits for "+N more"
create or replace function public._bn_digits(n integer) returns text language sql immutable as $$ select translate(n::text, '0123456789', '০১২৩৪৫৬৭৮৯') $$;
revoke all on function public._bn_digits(integer) from public, anon, authenticated;

-- queue ONE notification for everything that is waiting for this kind; returns how many articles it covers
create or replace function public._push_slot_send(k text) returns integer language plpgsql security definer set search_path = public as $$
declare st public.push_slot_state; lead record; n integer := 0; ids uuid[]; tnow timestamptz := now(); subs boolean;
begin
  select * into st from public.push_slot_state where kind = k for update;
  if not found then insert into public.push_slot_state (kind, last_run_at) values (k, tnow) returning * into st; end if;
  if k = 'auto' then
    select array_agg(p.id) into ids from public.posts p
     where p.status = 'published' and p.publish_at <= tnow and p.publish_at > st.last_run_at and p.publish_at > tnow - interval '48 hours'
       and exists (select 1 from public.news_inbox i where i.auto_post_id = p.id);
  else
    select array_agg(p.id) into ids from public.posts p
     where p.status = 'published' and p.publish_at <= tnow and p.publish_at > tnow - interval '26 hours' and p.push_sent_at is null
       and not exists (select 1 from public.news_inbox i where i.auto_post_id = p.id);
  end if;
  n := coalesce(array_length(ids, 1), 0);
  select exists (select 1 from public.push_subscriptions where disabled_at is null) into subs;
  if n > 0 and subs then
    select p.id, p.slug, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.image_url into lead from public.posts p
     where p.id = any (ids) order by p.featured desc, (p.image_url is not null) desc, p.publish_at desc limit 1;
    insert into public.push_outbox (kind, audience, title_bn, title_en, body_bn, body_en, url, image, post_id)
    values ('article', 'all',
      coalesce(nullif(left(lead.title_bn, 140), ''), left(lead.title_en, 140)), coalesce(nullif(left(lead.title_en, 140), ''), left(lead.title_bn, 140)),
      case when n > 1 then 'আরও ' || public._bn_digits(n - 1) || 'টি নতুন খবর — পড়তে ট্যাপ করুন' else nullif(left(coalesce(lead.excerpt_bn, ''), 180), '') end,
      case when n > 1 then (n - 1) || ' more new ' || case when n = 2 then 'story' else 'stories' end || ' — tap to read' else nullif(left(coalesce(lead.excerpt_en, ''), 180), '') end,
      '/read/' || lead.slug, lead.image_url, lead.id);
  end if;
  if k = 'manual' and n > 0 then update public.posts set push_sent_at = tnow where id = any (ids); end if;
  update public.push_slot_state set last_run_at = tnow, last_sent_at = case when n > 0 and subs then tnow else last_sent_at end,
         last_n = case when n > 0 and subs then n else last_n end,
         last_note = case when n = 0 then 'Nothing new to send' when not subs then 'No device has notifications on' else n || ' article(s) in one notification' end
   where kind = k;
  return case when subs then n else 0 end;
end $$;
revoke all on function public._push_slot_send(text) from public, anon, authenticated;

-- called every minute (from push_tick): handles a set time when it arrives
create or replace function public._push_slots() returns void language plpgsql security definer set search_path = public as $$
declare k text; c jsonb; t text; d integer; slot timestamptz; due timestamptz; st public.push_slot_state; tnow timestamptz := now(); fresh boolean; on_ boolean;
begin
  foreach k in array array['auto', 'manual'] loop
    c := public._push_art(k);
    insert into public.push_slot_state (kind, last_run_at) values (k, tnow) on conflict (kind) do nothing;
    select * into st from public.push_slot_state where kind = k;
    on_ := (c ->> 'on')::boolean and (c ->> 'mode') = 'times';
    due := null;
    for t in select jsonb_array_elements_text(c -> 'times') loop
      if t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then continue; end if;
      for d in 0..1 loop
        slot := ((((tnow at time zone 'Asia/Dhaka')::date - d) + t::time) at time zone 'Asia/Dhaka');
        if slot <= tnow and (due is null or slot > due) then due := slot; end if;
      end loop;
    end loop;
    if due is not null and (st.last_slot is null or due > st.last_slot) then
      fresh := due > tnow - interval '30 minutes';           -- a time that was missed by half an hour is not sent late
      if k = 'auto' and not on_ then
        update public.push_slot_state set last_slot = due, last_run_at = tnow, last_note = 'Switched off' where kind = k;   -- nothing published while off is sent later
      elsif on_ and fresh then
        perform public._push_slot_send(k);
        update public.push_slot_state set last_slot = due where kind = k;
      else
        update public.push_slot_state set last_slot = due where kind = k;
      end if;
    end if;
  end loop;
end $$;
revoke all on function public._push_slots() from public, anon, authenticated;

-- push_tick: same as before, except hand-published articles wait for the set times when that mode is chosen
create or replace function public.push_tick() returns void language plpgsql security definer set search_path = public as $$
declare r record; cfg jsonb := public._push_cfg(); sec text; m jsonb := public._push_art('manual');
begin
  perform public._push_slots();
  if not ((m ->> 'on')::boolean and (m ->> 'mode') = 'times') then
    for r in select p.id, p.slug, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.image_url, p.publish_at from public.posts p
              where p.status = 'published' and p.publish_at <= now() and p.push_sent_at is null order by p.publish_at limit 20 loop
      update public.posts set push_sent_at = now() where id = r.id;
      if (m ->> 'on')::boolean and r.publish_at > now() - interval '6 hours' and exists (select 1 from public.push_subscriptions where disabled_at is null) then
        insert into public.push_outbox (kind, audience, title_bn, title_en, body_bn, body_en, url, image, post_id)
        values ('article', 'all', coalesce(nullif(left(r.title_bn, 140), ''), left(r.title_en, 140)), coalesce(nullif(left(r.title_en, 140), ''), left(r.title_bn, 140)),
                nullif(left(coalesce(r.excerpt_bn, ''), 180), ''), nullif(left(coalesce(r.excerpt_en, ''), 180), ''), '/read/' || r.slug, r.image_url, r.id);
      end if;
    end loop;
  end if;
  if exists (select 1 from public.push_outbox where status = 'pending' or (status = 'sending' and created_at < now() - interval '5 minutes')) then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'push_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/send-push',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $$;

-- admin: save settings (adds the two article blocks; the rest is as before)
create or replace function public.admin_push_set(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare c jsonb := public._push_cfg(); k text; b jsonb; tm jsonb; md text; one text; oldc jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach k in array array['auto', 'manual'] loop
    b := p -> ('art_' || k);
    if jsonb_typeof(b) = 'object' then
      oldc := public._push_art(k);
      tm := oldc -> 'times';
      if b ? 'times' then
        if jsonb_typeof(b -> 'times') <> 'array' then raise exception 'Times must be a list'; end if;
        for one in select jsonb_array_elements_text(b -> 'times') loop
          if one !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Use the time format HH:MM (for example 13:10)'; end if;
        end loop;
        select coalesce(jsonb_agg(x order by x), '[]'::jsonb) into tm from (select distinct jsonb_array_elements_text(b -> 'times') x) s;
        if jsonb_array_length(tm) < 1 then raise exception 'Choose at least one time'; end if;
        if jsonb_array_length(tm) > 8 then raise exception 'At most 8 times a day'; end if;
      end if;
      md := case when k = 'auto' then 'times' when b ->> 'mode' in ('now', 'times') then b ->> 'mode' else oldc ->> 'mode' end;
      c := c || jsonb_build_object('art_' || k, jsonb_build_object('on', coalesce((b ->> 'on')::boolean, (oldc ->> 'on')::boolean), 'mode', md, 'times', tm));
    end if;
  end loop;
  c := c || jsonb_build_object('auto_articles', coalesce((c -> 'art_manual' ->> 'on')::boolean, (p ->> 'auto_articles')::boolean, (c ->> 'auto_articles')::boolean, true),
                               'auto_members', coalesce((p ->> 'auto_members')::boolean, (c ->> 'auto_members')::boolean, true),
                               'auto_admin', coalesce((p ->> 'auto_admin')::boolean, (c ->> 'auto_admin')::boolean, true));
  if jsonb_typeof(p -> 'admin_off') = 'array' then
    c := c || jsonb_build_object('admin_off', coalesce((select jsonb_agg(x) from jsonb_array_elements_text(p -> 'admin_off') x where x in ('orders','payments','companies','investors','members','subscribers','feedback','installs','other')), '[]'::jsonb));
  end if;
  insert into public.site_settings (key, value) values ('push_cfg', c) on conflict (key) do update set value = excluded.value;
  return c;
end $$;

-- admin: what is waiting, when is the next set time, what the last one did
create or replace function public.admin_push_art_plan() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare k text; c jsonb; st public.push_slot_state; out jsonb := '{}'::jsonb; waiting integer; nxt timestamptz; slot timestamptz; t text; d integer; tnow timestamptz := now();
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach k in array array['auto', 'manual'] loop
    c := public._push_art(k);
    select * into st from public.push_slot_state where kind = k;
    if k = 'auto' then
      select count(*) into waiting from public.posts p where p.status = 'published' and p.publish_at <= tnow and p.publish_at > coalesce(st.last_run_at, tnow) and p.publish_at > tnow - interval '48 hours'
        and exists (select 1 from public.news_inbox i where i.auto_post_id = p.id);
    else
      select count(*) into waiting from public.posts p where p.status = 'published' and p.publish_at <= tnow and p.publish_at > tnow - interval '26 hours' and p.push_sent_at is null
        and not exists (select 1 from public.news_inbox i where i.auto_post_id = p.id);
    end if;
    nxt := null;
    for t in select jsonb_array_elements_text(c -> 'times') loop
      for d in 0..1 loop
        slot := ((((tnow at time zone 'Asia/Dhaka')::date + d) + t::time) at time zone 'Asia/Dhaka');
        if slot > tnow and (nxt is null or slot < nxt) then nxt := slot; end if;
      end loop;
    end loop;
    out := out || jsonb_build_object(k, c || jsonb_build_object('waiting', waiting, 'next_at', nxt, 'last_sent_at', st.last_sent_at, 'last_n', coalesce(st.last_n, 0), 'last_note', st.last_note));
  end loop;
  return out;
end $$;

-- admin: send what is waiting right now (one notification), for the kind that is switched on
create or replace function public.admin_push_art_now(k text) returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if k not in ('auto', 'manual') then raise exception 'unknown kind'; end if;
  if not (public._push_art(k) ->> 'on')::boolean then raise exception 'Switch this on first'; end if;
  n := public._push_slot_send(k);
  perform public.push_tick();
  return n;
end $$;

revoke all on function public.admin_push_art_plan(), public.admin_push_art_now(text), public.admin_push_set(jsonb) from public, anon;
grant execute on function public.admin_push_art_plan(), public.admin_push_art_now(text), public.admin_push_set(jsonb) to authenticated;

-- backup: the new table is on the whitelist (also add 'push_slot_state' to TABLES in supabase/functions/backup-export/index.ts)
create or replace function public._backup_table(t text, off integer, lim integer) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ok text[] := array['posts','post_comments','post_likes','companies','company_private','company_financials','company_valuations','company_investments','company_interests','company_reviews','company_comments','company_documents','company_admin_notes','company_delete_requests','valuation_requests','listing_payments','pr_services','pr_campaigns','pr_coupons','pr_slot_groups','pr_blackouts','pr_bookings','pr_orders','pr_order_private','pr_order_drafts','profiles','subscribers','campaigns','campaign_sends','ads','admin_charges','site_settings','admin_crm','admin_crm_notes','admin_team','admin_audit_log','account_deletions','stats_daily','user_activity_daily','social_accounts','social_posts','social_targets','social_log',
    'site_visits','site_visitors','post_views','stats_daily_dim','company_view_days','company_view_stats','app_events','notifications','notif_state','push_subscriptions','push_outbox','admin_meta','admin_field_defs',
    'news_sources','news_inbox','news_run','push_slot_state'];
  r jsonb;
begin
  if not (t = any (ok)) or to_regclass('public.' || t) is null then raise exception 'table not allowed'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I order by 1 offset %s limit %s) x', t, greatest(off, 0), least(greatest(lim, 1), 2000)) into r;
  return r;
end $$;
