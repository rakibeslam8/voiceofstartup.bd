-- update-216: English e-paper. Same issue (same stories), English headline / English hand-written summaries / English article text,
-- its own PDF and page pictures (<date>-en.pdf, <date>-en-pN.jpg). Bangla is unchanged.
-- 1) English summaries (written every morning by the second scheduled task, same rules as the Bangla ones)
create table if not exists public.epaper_summaries_en (
  post_id uuid primary key references public.posts(id) on delete cascade,
  summary text not null check (char_length(summary) between 150 and 4000),
  updated_at timestamptz not null default now()
);
alter table public.epaper_summaries_en enable row level security;   -- no policies, no grants: only the closed helper and the reader RPC touch it
revoke all on public.epaper_summaries_en from anon, authenticated;

alter table public.epaper_editions add column if not exists pdf_en_at timestamptz, add column if not exists imgs_en_n integer;

-- a remake of the Bangla files (pdf_at = null, done by summaries, ads, admin edits) also remakes the English files
create or replace function public._epaper_en_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.pdf_at is null and old.pdf_at is not null then new.pdf_en_at := null; end if;
  return new;
end $$;
revoke all on function public._epaper_en_follow() from public, anon, authenticated;
drop trigger if exists trg_epaper_en_follow on public.epaper_editions;
create trigger trg_epaper_en_follow before update on public.epaper_editions for each row execute function public._epaper_en_follow();

create or replace function public._epaper_summary_en_save(p_post uuid, p_text text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := btrim(regexp_replace(coalesce(p_text, ''), E'\r', '', 'g'));
begin
  if p_post is null or char_length(t) < 150 or char_length(t) > 4000 then return false; end if;
  if t ~ '[ঀ-৿]' then return false; end if;   -- an English summary must not contain Bangla letters
  if not exists (select 1 from public.posts where id = p_post and status = 'published') then return false; end if;
  insert into public.epaper_summaries_en(post_id, summary, updated_at) values (p_post, t, now())
  on conflict (post_id) do update set summary = excluded.summary, updated_at = now();
  update public.epaper_editions e set pdf_en_at = null
   where e.edition_date >= (now() at time zone 'Asia/Dhaka')::date - 2 and e.pdf_en_at is not null
     and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = p_post::text);
  return true;
end $$;
revoke all on function public._epaper_summary_en_save(uuid, text) from public, anon, authenticated;

create or replace function public._epaper_files_mark_en(p_date date, p_pdf boolean, p_imgs integer)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.epaper_editions set pdf_en_at = case when p_pdf then now() else pdf_en_at end,
         imgs_en_n = case when p_imgs is not null then least(greatest(p_imgs, 0), 8) else imgs_en_n end where edition_date = p_date;
end $$;
revoke all on function public._epaper_files_mark_en(date, boolean, integer) from public, anon, authenticated;

create or replace function public._epaper_files_prune(p_cutoff date)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.epaper_editions set pdf_at = null, imgs_n = null, pdf_en_at = null, imgs_en_n = null
   where edition_date < p_cutoff and (pdf_at is not null or imgs_n is not null or pdf_en_at is not null or imgs_en_n is not null);
end $$;
revoke all on function public._epaper_files_prune(date) from public, anon, authenticated;

-- 2) reader RPCs (anon, rate limited, VOLATILE): language parameter, English headlines
drop function if exists public.epaper_bodies(date, integer, integer);
create or replace function public.epaper_bodies(p_date date default null, p_page integer default null, p_max integer default 6000, p_lang text default 'bn')
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb; mx int := greatest(300, least(coalesce(p_max, 6000), 6000)); en boolean := p_lang = 'en';
begin
  if not public.rl_hit('epaper_bodies', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return '{}'::jsonb; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return '{}'::jsonb; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(x.id::text, x.b), '{}'::jsonb) into out
    from (
      select distinct on (po.id) po.id,
             case when length(case when en then po.body_en else po.body_bn end) > mx
                  then regexp_replace(left(case when en then po.body_en else po.body_bn end, mx), E'\\n\\n[^\\n]*$', '')
                  else case when en then po.body_en else po.body_bn end end as b
        from jsonb_array_elements(e.pages) with ordinality as pp(pg, n),
             lateral jsonb_array_elements(coalesce(pp.pg -> 'items', '[]'::jsonb)) as it(i)
        join public.posts po on po.id::text = it.i ->> 'id'
       where po.status = 'published' and (p_page is null or pp.n = p_page)
         and coalesce(case when en then po.body_en else po.body_bn end, '') <> ''
    ) x;
  return out;
end $$;
grant execute on function public.epaper_bodies(date, integer, integer, text) to anon, authenticated;

drop function if exists public.epaper_summaries(date);
create or replace function public.epaper_summaries(p_date date default null, p_lang text default 'bn')
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb;
begin
  if not public.rl_hit('epaper_summaries', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return '{}'::jsonb; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return '{}'::jsonb; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return '{}'::jsonb; end if;
  if p_lang = 'en' then
    select coalesce(jsonb_object_agg(s.post_id::text, s.summary), '{}'::jsonb) into out from public.epaper_summaries_en s
     where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = s.post_id::text);
  else
    select coalesce(jsonb_object_agg(s.post_id::text, s.summary), '{}'::jsonb) into out from public.epaper_summaries s
     where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = s.post_id::text);
  end if;
  return out;
end $$;
grant execute on function public.epaper_summaries(date, text) to anon, authenticated;

-- English headline + intro of every story of the issue: { post_id: {t, x} }
create or replace function public.epaper_titles(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; out jsonb;
begin
  if not public.rl_hit('epaper_titles', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return '{}'::jsonb; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return '{}'::jsonb; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(x.id::text, jsonb_build_object('t', x.t, 'x', x.x)), '{}'::jsonb) into out from (
    select distinct on (po.id) po.id, po.title_en as t, coalesce(po.excerpt_en, '') as x
      from jsonb_array_elements(e.pages) pp, jsonb_array_elements(coalesce(pp -> 'items', '[]'::jsonb)) it
      join public.posts po on po.id::text = it ->> 'id'
     where po.status = 'published' and po.title_en ~ '[A-Za-z]') x;
  return out;
end $$;
grant execute on function public.epaper_titles(date) to anon, authenticated;

-- the issue itself also tells whether the English files exist
create or replace function public.epaper_get(p_date date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; prev_d date; next_d date;
begin
  if not public.rl_hit('epaper_get', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return jsonb_build_object('none', true); end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return jsonb_build_object('none', true, 'date', d); end if;
  select max(edition_date) into prev_d from public.epaper_editions where status = 'live' and edition_date < d;
  select min(edition_date) into next_d from public.epaper_editions where status = 'live' and edition_date > d and edition_date <= today;
  if e.edition_date < today - 30 and auth.uid() is null then
    return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', true, 'prev', prev_d, 'next', next_d);
  end if;
  return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', false, 'pages', e.pages, 'editorial', e.editorial, 'prev', prev_d, 'next', next_d,
                            'pdf', e.pdf_at is not null, 'imgs', coalesce(e.imgs_n, 0), 'pdf_en', e.pdf_en_at is not null, 'imgs_en', coalesce(e.imgs_en_n, 0));
end $$;

-- 3) the file job: per language
drop function if exists public._epaper_files_data(date);
create or replace function public._epaper_files_data(p_date date, p_lang text default 'bn')
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; g jsonb; b jsonb; s jsonb; ti jsonb := '{}'::jsonb; nxt int; en boolean := p_lang = 'en';
begin
  select * into e from public.epaper_editions where edition_date = p_date and status in ('draft', 'live');
  if not found then return null; end if;
  select coalesce(max(issue_no), 0) + 1 into nxt from public.epaper_editions;
  g := jsonb_build_object('date', e.edition_date, 'issue_no', coalesce(e.issue_no, nxt), 'locked', false, 'pages', e.pages, 'editorial', e.editorial,
                          'prev', null, 'next', null, 'pdf', false, 'imgs', 0, 'pdf_en', false, 'imgs_en', 0);
  select coalesce(jsonb_object_agg(x.id::text, x.b), '{}'::jsonb) into b from (
    select distinct on (po.id) po.id,
           case when length(case when en then po.body_en else po.body_bn end) > 6000
                then regexp_replace(left(case when en then po.body_en else po.body_bn end, 6000), E'\\n\\n[^\\n]*$', '')
                else case when en then po.body_en else po.body_bn end end as b
      from jsonb_array_elements(e.pages) pp, jsonb_array_elements(coalesce(pp -> 'items', '[]'::jsonb)) it
      join public.posts po on po.id::text = it ->> 'id'
     where po.status = 'published' and coalesce(case when en then po.body_en else po.body_bn end, '') <> '') x;
  if en then
    select coalesce(jsonb_object_agg(sm.post_id::text, sm.summary), '{}'::jsonb) into s from public.epaper_summaries_en sm
     where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text);
    select coalesce(jsonb_object_agg(x.id::text, jsonb_build_object('t', x.t, 'x', x.x)), '{}'::jsonb) into ti from (
      select distinct on (po.id) po.id, po.title_en as t, coalesce(po.excerpt_en, '') as x
        from jsonb_array_elements(e.pages) pp, jsonb_array_elements(coalesce(pp -> 'items', '[]'::jsonb)) it
        join public.posts po on po.id::text = it ->> 'id' where po.status = 'published' and po.title_en ~ '[A-Za-z]') x;
  else
    select coalesce(jsonb_object_agg(sm.post_id::text, sm.summary), '{}'::jsonb) into s from public.epaper_summaries sm
     where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text);
  end if;
  return jsonb_build_object('get', g, 'bodies', b, 'sums', s, 'titles', ti);
end $$;
revoke all on function public._epaper_files_data(date, text) from public, anon, authenticated;

drop function if exists public._epaper_files_todo();
create or replace function public._epaper_files_todo(p_lang text default 'bn')
returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time;
begin
  if p_lang = 'en' then
    return coalesce((select jsonb_agg(to_char(e.edition_date, 'YYYY-MM-DD') order by e.edition_date desc)
      from public.epaper_editions e
     where e.edition_date between today - 30 and today
       and (e.pdf_en_at is null or coalesce(e.imgs_en_n, 0) < 8 or e.pdf_en_at < greatest(e.built_at, coalesce(e.edited_at, e.built_at)))
       and (e.status = 'live'
            or (e.status = 'draft' and e.edition_date = today and t >= time '06:00'
                and (t >= time '07:10' or not exists (
                      select 1 from public.epaper_summaries_en sm
                       where sm.updated_at > now() - interval '10 minutes'
                         and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text)))))), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(to_char(e.edition_date, 'YYYY-MM-DD') order by e.edition_date desc)
    from public.epaper_editions e
   where e.edition_date between today - 30 and today
     and (e.pdf_at is null or coalesce(e.imgs_n, 0) < 8 or e.pdf_at < greatest(e.built_at, coalesce(e.edited_at, e.built_at)))
     and (e.status = 'live'
          or (e.status = 'draft' and e.edition_date = today and t >= time '06:00'
              and (t >= time '07:10' or not exists (
                    select 1 from public.epaper_summaries sm
                     where sm.updated_at > now() - interval '10 minutes'
                       and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text)))))), '[]'::jsonb);
end $$;
revoke all on function public._epaper_files_todo(text) from public, anon, authenticated;

-- 4) readiness: also the English edition (its own line in the 07:30 alert; it never blocks the Bangla one)
create or replace function public._epaper_state(p_date date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; n int; need int; ok int; need_en int; ok_en int;
begin
  select * into e from public.epaper_editions where edition_date = p_date;
  if not found then return jsonb_build_object('exists', false, 'ready', false); end if;
  with st as (select distinct it ->> 'id' as pid from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it)
  select count(*), count(*) filter (where char_length(coalesce(po.body_bn, '')) >= 150),
         count(*) filter (where char_length(coalesce(po.body_bn, '')) >= 150 and sm.post_id is not null
                            and char_length(sm.summary) >= least(0.7 * char_length(po.body_bn), 2800) * 0.85),
         count(*) filter (where char_length(coalesce(po.body_en, '')) >= 150),
         count(*) filter (where char_length(coalesce(po.body_en, '')) >= 150 and se.post_id is not null
                            and char_length(se.summary) >= least(0.7 * char_length(po.body_en), 2800) * 0.85)
    into n, need, ok, need_en, ok_en
    from st join public.posts po on po.id::text = st.pid
         left join public.epaper_summaries sm on sm.post_id = po.id
         left join public.epaper_summaries_en se on se.post_id = po.id;
  return jsonb_build_object('exists', true, 'status', e.status, 'hold', e.hold, 'stories', n, 'need_summary', need, 'summaries_ok', ok,
    'pdf', e.pdf_at is not null, 'imgs', coalesce(e.imgs_n, 0),
    'files_fresh', e.pdf_at is not null and e.pdf_at >= greatest(e.built_at, coalesce(e.edited_at, e.built_at)),
    'ready', n >= 30 and ok >= need * 0.9 and e.pdf_at is not null and coalesce(e.imgs_n, 0) >= 8
             and e.pdf_at >= greatest(e.built_at, coalesce(e.edited_at, e.built_at)),
    'need_summary_en', need_en, 'summaries_en_ok', ok_en, 'pdf_en', e.pdf_en_at is not null, 'imgs_en', coalesce(e.imgs_en_n, 0),
    'ready_en', ok_en >= need_en * 0.9 and e.pdf_en_at is not null and coalesce(e.imgs_en_n, 0) >= 8
             and e.pdf_en_at >= greatest(e.built_at, coalesce(e.edited_at, e.built_at)));
end $$;
revoke all on function public._epaper_state(date) from public, anon, authenticated;

create or replace function public.epaper_ready_check()
returns jsonb language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; s jsonb; why text := '';
begin
  s := public._epaper_state(d);
  if not (s ->> 'exists')::boolean then
    begin perform public.epaper_build(d, false); exception when others then null; end;
    perform public._epaper_alert('E-paper: today''s issue was missing at 7:30', 'ই-পেপার: আজকের সংখ্যা ৭:৩০-এ তৈরি ছিল না', 'The issue had not been built yet. It was built just now; the summaries and the PDF will follow. It still goes live at 8:00.');
    return public._epaper_state(d);
  end if;
  if not (s ->> 'ready')::boolean then
    if (s ->> 'stories')::int < 30 then why := why || 'Only ' || (s ->> 'stories') || ' stories. '; end if;
    if (s ->> 'summaries_ok')::int < (s ->> 'need_summary')::int * 0.9 then why := why || 'Summaries ' || (s ->> 'summaries_ok') || ' of ' || (s ->> 'need_summary') || ' written. '; end if;
    if not (s ->> 'pdf')::boolean or (s ->> 'imgs')::int < 8 or not (s ->> 'files_fresh')::boolean then why := why || 'PDF / page pictures not ready (' || (s ->> 'imgs') || ' of 8 pictures). '; end if;
    perform public._epaper_alert('E-paper not fully ready at 7:30', 'ই-পেপার ৭:৩০-এ পুরো প্রস্তুত নয়', why || 'It still goes live at 8:00 with what it has; the rest is added as soon as it is made.' || case when (s ->> 'hold')::boolean and s ->> 'status' = 'draft' then ' NOTE: the issue is on HOLD, it will not go live by itself.' else '' end);
  end if;
  if not (s ->> 'ready_en')::boolean then
    perform public._epaper_alert('English e-paper not fully ready at 7:30', 'ইংরেজি ই-পেপার ৭:৩০-এ পুরো প্রস্তুত নয়',
      'English summaries ' || (s ->> 'summaries_en_ok') || ' of ' || (s ->> 'need_summary_en') || ' written; English PDF ' || case when (s ->> 'pdf_en')::boolean then 'made' else 'not made' end || ', pictures ' || (s ->> 'imgs_en') || ' of 8. The Bangla edition is not affected.');
  end if;
  return s;
end $$;
revoke all on function public.epaper_ready_check() from public, anon, authenticated;
