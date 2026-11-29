-- Bell list (🔔 in the site header): every new article is shown on its own line, newest first (before: one combined line per push time, "+N more new stories").
-- The phone push messages are unchanged (they still go out at the set times). Announcements from the Push page are still listed as before.
create or replace function public.my_notifications(p_limit integer default 30, p_news boolean default false)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); adm boolean := public.is_admin(); st public.notif_state; lim int := least(greatest(coalesce(p_limit, 30), 1), 100);
        news jsonb := '[]'::jsonb; nun int := 0;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if coalesce(p_news, false) then
    select * into st from public.notif_state where user_id = uid;
    if not found then st.seen_at := now() - interval '1 day'; st.read_ids := '{}'; end if;
    select coalesce(jsonb_agg(x order by (x ->> 'created_at') desc), '[]'::jsonb) into news from (
      select x from (
        -- every published article of the last 7 days, one by one
        (select jsonb_build_object('id', p.id, 'kind', 'news',
               'title_en', coalesce(nullif(p.title_en, ''), p.title_bn), 'title_bn', coalesce(nullif(p.title_bn, ''), p.title_en),
               'body_en', nullif(left(coalesce(nullif(p.excerpt_en, ''), p.excerpt_bn, ''), 180), ''), 'body_bn', nullif(left(coalesce(nullif(p.excerpt_bn, ''), p.excerpt_en, ''), 180), ''),
               'link', '/read/' || p.slug, 'data', jsonb_build_object('image', p.image_url),
               'read_at', case when p.publish_at <= st.seen_at or p.id = any(st.read_ids) then to_jsonb(coalesce(st.seen_at, now())) else null end,
               'created_at', p.publish_at, 'for_admin', false) x
         from public.posts p
         where p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '7 days'
         order by p.publish_at desc limit lim)
        union all
        -- announcements sent from the Push page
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

-- marking one line as read must also work for article lines (their id is the article id)
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare uid uuid := auth.uid(); adm boolean := public.is_admin(); nid uuid[];
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  update public.notifications set read_at = now()
  where read_at is null and (user_id = uid or (adm and for_admin)) and (p_ids is null or id = any(p_ids));
  if p_ids is null then
    insert into public.notif_state (user_id, seen_at, read_ids) values (uid, now(), '{}')
    on conflict (user_id) do update set seen_at = now(), read_ids = '{}';
  else
    select coalesce(array_agg(z), '{}') into nid from (
      select o.id z from public.push_outbox o where o.id = any(p_ids) and o.kind in ('article', 'announce')
      union select p.id from public.posts p where p.id = any(p_ids) and p.status = 'published') q;
    if array_length(nid, 1) is not null then
      insert into public.notif_state (user_id, read_ids) values (uid, nid[1:200])
      on conflict (user_id) do update set read_ids = (select coalesce(array_agg(z), '{}') from (select distinct unnest(public.notif_state.read_ids || nid) z limit 200) q);
    end if;
  end if;
end $function$;
