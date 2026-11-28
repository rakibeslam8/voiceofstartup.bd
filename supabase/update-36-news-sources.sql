-- Update 36 — news sources the OWNER can add from Admin (any website that has an RSS/Atom feed or a sitemap), plus a default topic per source.
-- Run once in Supabase → SQL Editor (already applied to the live project). Safe to run again.
-- The three Prothom Alo sections keep their special "quintype" reader; every other source uses "feed" (RSS/Atom) or "sitemap".

alter table public.news_sources
  add column if not exists method text not null default 'quintype',
  add column if not exists host text,
  add column if not exists feed_url text,
  add column if not exists path_prefix text not null default '',
  add column if not exists topic text,
  add column if not exists last_checked_at timestamptz,
  add column if not exists last_found int,
  add column if not exists last_error text,
  add column if not exists added_by text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'news_sources_method_check') then
    alter table public.news_sources add constraint news_sources_method_check check (method in ('quintype','feed','sitemap'));
  end if;
end $$;

update public.news_sources set host = 'www.prothomalo.com' where host is null and site = 'prothomalo.com';
update public.news_sources set topic = case section when 'business' then 'business' when 'chakri' then 'opportunity' when 'lifestyle' then 'lifestyle' else topic end where topic is null;

-- add a source (owner only). Nothing is fetched here; the schedule picks it up within 30 minutes (or press "Check now").
-- method "quintype" (more sections of a website that is already read that way, e.g. prothomalo.com/technology) is only accepted for hosts that already have such a source.
create or replace function public.news_source_add(
  p_host text, p_method text, p_feed_url text, p_path_prefix text, p_label_en text, p_label_bn text, p_topic text
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_site text; v_slug text; v_section text; v_id uuid; v_host text := lower(trim(coalesce(p_host, ''))); v_prefix text; v_feed text := p_feed_url;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if v_host !~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' or length(v_host) > 120 then raise exception 'That website address does not look right.'; end if;
  if v_host ~ '^[0-9.]+$' or v_host in ('localhost') or v_host like '%.local' or v_host like '%.internal' then raise exception 'That website address is not allowed.'; end if;
  if p_method not in ('feed','sitemap','quintype') then raise exception 'Unknown reading method.'; end if;
  if (select count(*) from public.news_sources) >= 40 then raise exception 'Too many sources. Switch some off or ask the developer.'; end if;
  v_site := regexp_replace(v_host, '^www\.', '');
  v_prefix := case when coalesce(p_path_prefix, '') in ('', '/') then '' else '/' || trim(both '/' from p_path_prefix) end;
  if p_method = 'quintype' then
    select feed_url, host into v_feed, v_host from public.news_sources where method = 'quintype' and regexp_replace(host, '^www\.', '') = v_site limit 1;
    if v_host is null then raise exception 'This website is not read that way.'; end if;
    v_slug := lower(split_part(trim(both '/' from v_prefix), '/', 1));
    if v_slug = '' or v_slug !~ '^[a-z0-9-]+$' then raise exception 'Paste a section address, for example https://%/technology', v_host; end if;
    v_section := v_slug; v_prefix := '';
  else
    if v_feed is null or v_feed !~ '^https://' or length(v_feed) > 500 then raise exception 'The feed or sitemap address must start with https://'; end if;
    v_slug := trim(both '-' from regexp_replace(lower(coalesce(nullif(trim(both '/' from v_prefix), ''), 'all')), '[^a-z0-9]+', '-', 'g'));
    if v_slug = '' then v_slug := 'all'; end if;
    v_section := left(regexp_replace(split_part(v_site, '.', 1), '[^a-z0-9]+', '', 'g') || '-' || v_slug, 60);
  end if;
  insert into public.news_sources (site, section, label_en, label_bn, active, method, host, feed_url, path_prefix, topic, added_by)
  values (v_site, v_section, nullif(left(trim(coalesce(p_label_en, '')), 80), ''), nullif(left(trim(coalesce(p_label_bn, '')), 80), ''), true, p_method, v_host, v_feed, v_prefix, nullif(trim(coalesce(p_topic, '')), ''), 'owner')
  on conflict (site, section) do update set active = true, method = excluded.method, feed_url = excluded.feed_url, host = excluded.host, label_en = coalesce(excluded.label_en, public.news_sources.label_en),
          label_bn = coalesce(excluded.label_bn, public.news_sources.label_bn), topic = coalesce(excluded.topic, public.news_sources.topic), path_prefix = excluded.path_prefix
  returning id into v_id;
  return v_id;
end $$;

-- rename a source / change its default topic (owner only)
create or replace function public.news_source_edit(p_id uuid, p_label_en text, p_topic text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  update public.news_sources set label_en = coalesce(nullif(left(trim(coalesce(p_label_en, '')), 80), ''), label_en), topic = nullif(trim(coalesce(p_topic, '')), '') where id = p_id;
end $$;

revoke all on function public.news_source_add(text, text, text, text, text, text, text) from public, anon;
revoke all on function public.news_source_edit(uuid, text, text) from public, anon;
grant execute on function public.news_source_add(text, text, text, text, text, text, text) to authenticated;
grant execute on function public.news_source_edit(uuid, text, text) to authenticated;
