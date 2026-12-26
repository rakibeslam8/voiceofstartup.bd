-- update-208: hand-written e-paper summaries (written each morning by a scheduled Claude task)
-- Table: one summary per article. Readers get them through epaper_summaries(date); the task writes them through the closed helper.
create table if not exists public.epaper_summaries (
  post_id uuid primary key references public.posts(id) on delete cascade,
  summary text not null check (char_length(summary) between 150 and 2400),
  updated_at timestamptz not null default now()
);
alter table public.epaper_summaries enable row level security;
revoke all on public.epaper_summaries from public, anon, authenticated;

-- INTERNAL: save one summary (called only by the owner-level scheduled task / SQL editor, never by browsers)
create or replace function public._epaper_summary_save(p_post uuid, p_text text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := btrim(regexp_replace(coalesce(p_text, ''), E'\r', '', 'g'));
begin
  if p_post is null or char_length(t) < 150 or char_length(t) > 2400 then return false; end if;
  if not exists (select 1 from public.posts where id = p_post and status = 'published') then return false; end if;
  insert into public.epaper_summaries(post_id, summary, updated_at) values (p_post, t, now())
  on conflict (post_id) do update set summary = excluded.summary, updated_at = now();
  -- the picture/PDF files of recent issues holding this story are made again so they show the new text
  update public.epaper_editions e set pdf_at = null
   where e.edition_date >= (now() at time zone 'Asia/Dhaka')::date - 2 and e.pdf_at is not null
     and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = p_post::text);
  return true;
end $$;
revoke all on function public._epaper_summary_save(uuid, text) from public, anon, authenticated;

-- INTERNAL: the stories of an issue that still have no summary (article text cut to p_max characters)
create or replace function public._epaper_summary_todo(p_date date default null, p_page int default null, p_max int default 3500)
returns table(pg int, post_id uuid, kind text, source text, title text, body text)
language sql security definer set search_path = public as $$
  with e as (
    select * from public.epaper_editions
     where edition_date = coalesce(p_date, (now() at time zone 'Asia/Dhaka')::date)
  )
  select (pp.n)::int, po.id, it.i ->> 'cat', it.i ->> 's', po.title_bn, left(po.body_bn, greatest(500, least(coalesce(p_max, 3500), 6000)))
    from e, jsonb_array_elements(e.pages) with ordinality as pp(pg, n),
         lateral jsonb_array_elements(coalesce(pp.pg -> 'items', '[]'::jsonb)) as it(i)
    join public.posts po on po.id::text = it.i ->> 'id'
   where po.status = 'published' and (p_page is null or pp.n = p_page)
     and not exists (select 1 from public.epaper_summaries s where s.post_id = po.id)
   order by pp.n, it.i ->> 'id';
$$;
revoke all on function public._epaper_summary_todo(date, int, int) from public, anon, authenticated;

-- READERS: {post_id: summary} for the stories of a live issue (same rules as epaper_bodies)
create or replace function public.epaper_summaries(p_date date default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb;
begin
  if not public.rl_hit('epaper_summaries', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return '{}'::jsonb; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return '{}'::jsonb; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(s.post_id::text, s.summary), '{}'::jsonb) into out
    from public.epaper_summaries s
   where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = s.post_id::text);
  return out;
end $$;
revoke all on function public.epaper_summaries(date) from public;
grant execute on function public.epaper_summaries(date) to anon, authenticated;
