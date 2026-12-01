-- Topic notifications (1 Dec 2026): a reader who picks "Topics you follow" in the profile gets NEWS only from those topics.
-- Applies to: the 🔔 bell list, the set-time push (one digest per distinct topic choice) and the instant push of hand-published articles.
-- Unchanged: orders/payments/member alerts, admin alerts, announcements from the Push page (everyone), readers who picked no topic (they get all news).

-- 1) each push device remembers the topics of the signed-in reader (null = no choice = all news; signed-out devices = null)
alter table public.push_subscriptions add column if not exists topics text[];

create or replace function public._topics_of(u uuid) returns text[] language sql stable security definer set search_path = public as $$
  select (select array_agg(distinct i order by i) from unnest(p.interests) i where i ~ '^[a-z]+$') from public.profiles p where p.id = u
$$;
revoke all on function public._topics_of(uuid) from public, anon, authenticated;

create or replace function public.trg_sub_topics() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.topics := case when new.user_id is null then null else public._topics_of(new.user_id) end;
  return new;
end $$;
revoke all on function public.trg_sub_topics() from public, anon, authenticated;
drop trigger if exists trg_sub_topics on public.push_subscriptions;
create trigger trg_sub_topics before insert or update on public.push_subscriptions for each row execute function public.trg_sub_topics();

create or replace function public.trg_profile_topics() returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.push_subscriptions s set topics = public._topics_of(new.id) where s.user_id = new.id and s.topics is distinct from public._topics_of(new.id);
  return null;
end $$;
revoke all on function public.trg_profile_topics() from public, anon, authenticated;
drop trigger if exists trg_profile_topics on public.profiles;
create trigger trg_profile_topics after insert or update of interests on public.profiles for each row execute function public.trg_profile_topics();

update public.push_subscriptions s set topics = case when s.user_id is null then null else public._topics_of(s.user_id) end;

-- 2) allowed push audiences: everyone, members, one user, devices without a topic choice, devices with exactly this topic choice, devices following a category (or with no choice)
alter table public.push_outbox drop constraint if exists push_outbox_audience_check;
alter table public.push_outbox add constraint push_outbox_audience_check
  check (audience in ('all', 'members', 'user', 'untopic') or audience ~ '^topics:[a-z]+(,[a-z]+)*$' or audience ~ '^cat:[a-z]+$');

-- 3) bell list: news lines only for the topics the reader follows (no topic chosen = all news). Announcements and personal notifications unchanged.
create or replace function public.my_notifications(p_limit integer default 30, p_news boolean default false)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); adm boolean := public.is_admin(); st public.notif_state; lim int := least(greatest(coalesce(p_limit, 30), 1), 100);
        news jsonb := '[]'::jsonb; nun int := 0; tp text[];
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if coalesce(p_news, false) then
    select * into st from public.notif_state where user_id = uid;
    if not found then st.seen_at := now() - interval '1 day'; st.read_ids := '{}'; end if;
    tp := public._topics_of(uid);
    select coalesce(jsonb_agg(x order by (x ->> 'created_at') desc), '[]'::jsonb) into news from (
      select x from (
        (select jsonb_build_object('id', p.id, 'kind', 'news',
               'title_en', coalesce(nullif(p.title_en, ''), p.title_bn), 'title_bn', coalesce(nullif(p.title_bn, ''), p.title_en),
               'body_en', nullif(left(coalesce(nullif(p.excerpt_en, ''), p.excerpt_bn, ''), 180), ''), 'body_bn', nullif(left(coalesce(nullif(p.excerpt_bn, ''), p.excerpt_en, ''), 180), ''),
               'link', '/read/' || p.slug, 'data', jsonb_build_object('image', p.image_url),
               'read_at', case when p.publish_at <= st.seen_at or p.id = any(st.read_ids) then to_jsonb(coalesce(st.seen_at, now())) else null end,
               'created_at', p.publish_at, 'for_admin', false) x
         from public.posts p
         where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '7 days'
           and (tp is null or p.category = any(tp))
         order by p.publish_at desc limit lim)
        union all
        (select jsonb_build_object('id', o.id, 'kind', 'announce',
               'title_en', o.title_en, 'title_bn', o.title_bn, 'body_en', o.body_en, 'body_bn', o.body_bn, 'link', o.url,
               'data', jsonb_build_object('image', o.image),
               'read_at', case when o.created_at <= st.seen_at or o.id = any(st.read_ids) then to_jsonb(coalesce(st.seen_at, now())) else null end,
               'created_at', o.created_at, 'for_admin', false) x
         from public.push_outbox o
         where o.kind = 'announce' and o.status in ('sent', 'sending') and o.created_at > now() - interval '7 days'
         order by o.created_at desc limit lim)
      ) u order by (x ->> 'created_at') desc limit lim) s;
    select count(*) into nun from jsonb_array_elements(news) e where e ->> 'read_at' is null;
  end if;
  return jsonb_build_object(
    'unread', (select count(*) from public.notifications n where n.read_at is null and (n.user_id = uid or (adm and n.for_admin))) + nun,
    'items', (select coalesce(jsonb_agg(i order by (i ->> 'created_at') desc), '[]'::jsonb) from (
        select i from (
          select to_jsonb(x) i from (
            select n.id, n.kind, n.title_en, n.title_bn, n.body_en, n.body_bn, n.link, n.data, n.read_at, n.created_at, n.for_admin
            from public.notifications n where n.user_id = uid or (adm and n.for_admin)
            order by n.created_at desc limit lim) x
          union all select e from jsonb_array_elements(news) e) u
        order by (i ->> 'created_at') desc limit lim) t));
end $function$;

-- 4) set-time push: one digest per distinct topic choice (+ one for devices without a choice); each one only counts the articles of those topics
create or replace function public._push_digest_row(aud text, ids uuid[]) returns void language plpgsql security definer set search_path = public as $$
declare lead record; n integer := coalesce(array_length(ids, 1), 0);
begin
  if n = 0 then return; end if;
  select p.id, p.slug, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.image_url into lead from public.posts p
   where p.id = any (ids) order by p.featured desc, (p.image_url is not null) desc, p.publish_at desc limit 1;
  insert into public.push_outbox (kind, audience, title_bn, title_en, body_bn, body_en, url, image, post_id)
  values ('article', aud,
    coalesce(nullif(left(lead.title_bn, 140), ''), left(lead.title_en, 140)), coalesce(nullif(left(lead.title_en, 140), ''), left(lead.title_bn, 140)),
    case when n > 1 then 'আরও ' || public._bn_digits(n - 1) || 'টি নতুন খবর — পড়তে ট্যাপ করুন' else nullif(left(coalesce(lead.excerpt_bn, ''), 180), '') end,
    case when n > 1 then (n - 1) || ' more new ' || case when n = 2 then 'story' else 'stories' end || ' — tap to read' else nullif(left(coalesce(lead.excerpt_en, ''), 180), '') end,
    '/read/' || lead.slug, lead.image_url, lead.id);
end $$;
revoke all on function public._push_digest_row(text, uuid[]) from public, anon, authenticated;

create or replace function public._push_slot_send(k text) returns integer language plpgsql security definer set search_path = public as $$
declare st public.push_slot_state; n integer := 0; ids uuid[]; tnow timestamptz := now(); subs boolean; g record; mine uuid[]; groups integer := 0;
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
    -- devices without a topic choice (and signed-out devices): all new articles
    if exists (select 1 from public.push_subscriptions where disabled_at is null and topics is null) then
      perform public._push_digest_row('untopic', ids); groups := groups + 1;
    end if;
    -- readers who follow topics: one notification per distinct topic choice, only with articles of those topics
    for g in select distinct s.topics from public.push_subscriptions s where s.disabled_at is null and s.topics is not null loop
      select array_agg(p.id) into mine from public.posts p where p.id = any (ids) and p.category = any (g.topics);
      if coalesce(array_length(mine, 1), 0) > 0 then
        perform public._push_digest_row('topics:' || array_to_string(g.topics, ','), mine); groups := groups + 1;
      end if;
    end loop;
  end if;
  if k = 'manual' and n > 0 then update public.posts set push_sent_at = tnow where id = any (ids); end if;
  update public.push_slot_state set last_run_at = tnow, last_sent_at = case when n > 0 and subs then tnow else last_sent_at end,
         last_n = case when n > 0 and subs then n else last_n end,
         last_note = case when n = 0 then 'Nothing new to send' when not subs then 'No device has notifications on'
                          when groups <= 1 then n || ' article(s) in one notification' else n || ' article(s) in ' || groups || ' notifications (by reader topics)' end
   where kind = k;
  return case when subs then n else 0 end;
end $$;
revoke all on function public._push_slot_send(text) from public, anon, authenticated;

-- 5) instant push of hand-published articles: only devices with no topic choice or following that article's topic
create or replace function public.push_tick() returns void language plpgsql security definer set search_path = public as $$
declare r record; cfg jsonb := public._push_cfg(); sec text; m jsonb := public._push_art('manual');
begin
  perform public._push_slots();
  if not ((m ->> 'on')::boolean and (m ->> 'mode') = 'times') then
    for r in select p.id, p.slug, p.category, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.image_url, p.publish_at from public.posts p
              where p.status = 'published' and p.publish_at <= now() and p.push_sent_at is null order by p.publish_at limit 20 loop
      update public.posts set push_sent_at = now() where id = r.id;
      if (m ->> 'on')::boolean and r.publish_at > now() - interval '6 hours' and exists (select 1 from public.push_subscriptions where disabled_at is null) then
        insert into public.push_outbox (kind, audience, title_bn, title_en, body_bn, body_en, url, image, post_id)
        values ('article', case when coalesce(r.category, '') ~ '^[a-z]+$' then 'cat:' || r.category else 'all' end,
                coalesce(nullif(left(r.title_bn, 140), ''), left(r.title_en, 140)), coalesce(nullif(left(r.title_en, 140), ''), left(r.title_bn, 140)),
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
