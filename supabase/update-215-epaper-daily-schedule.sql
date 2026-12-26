-- update-215: the e-paper is built early, made ready by 07:30 and goes live at exactly 08:00 Dhaka, every day, by itself.
--   05:45  tick builds the issue (draft)          06:00  the summaries task starts (about 40 minutes)
--   ~06:30 PDF + page pictures are made from the DRAFT (the file job now reads drafts through the edge function)
--   07:30  readiness check: if anything is missing the owner gets an admin alert (and a missing issue is built then)
--   08:00:00 the issue goes live (own cron job, so it is on the minute, not up to 5 minutes late)
-- 1) closed helpers for the file job (called only by the edge function epaper-upload with the service role)
create or replace function public._epaper_files_data(p_date date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; g jsonb; b jsonb; s jsonb; nxt int;
begin
  select * into e from public.epaper_editions where edition_date = p_date and status in ('draft', 'live');
  if not found then return null; end if;
  select coalesce(max(issue_no), 0) + 1 into nxt from public.epaper_editions;
  g := jsonb_build_object('date', e.edition_date, 'issue_no', coalesce(e.issue_no, nxt), 'locked', false, 'pages', e.pages, 'editorial', e.editorial,
                          'prev', null, 'next', null, 'pdf', false, 'imgs', 0);
  select coalesce(jsonb_object_agg(x.id::text, x.b), '{}'::jsonb) into b from (
    select distinct on (po.id) po.id,
           case when length(po.body_bn) > 6000 then regexp_replace(left(po.body_bn, 6000), E'\\n\\n[^\\n]*$', '') else po.body_bn end as b
      from jsonb_array_elements(e.pages) pp, jsonb_array_elements(coalesce(pp -> 'items', '[]'::jsonb)) it
      join public.posts po on po.id::text = it ->> 'id'
     where po.status = 'published' and coalesce(po.body_bn, '') <> '') x;
  select coalesce(jsonb_object_agg(sm.post_id::text, sm.summary), '{}'::jsonb) into s from public.epaper_summaries sm
   where exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text);
  return jsonb_build_object('get', g, 'bodies', b, 'sums', s);
end $$;
revoke all on function public._epaper_files_data(date) from public, anon, authenticated;

-- issues that need their PDF / page pictures: live ones (as before) and TODAY's draft once the summaries have settled (no new summary for 10 minutes, or it is 07:10 or later)
create or replace function public._epaper_files_todo()
returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time;
begin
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
revoke all on function public._epaper_files_todo() from public, anon, authenticated;

-- 2) the public issue list: going live no longer counts as an "edit" (the files made from the draft stay valid)
create or replace function public.epaper_list()
returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; guest boolean := auth.uid() is null;
begin
  if not public.rl_hit('epaper_list', 60, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('d', edition_date, 'n', issue_no, 'lock', guest and edition_date < today - 30,
                        'pdf', pdf_at is not null, 'imgs', coalesce(imgs_n, 0),
                        'ver', extract(epoch from greatest(coalesce(edited_at, built_at), built_at))::bigint,
                        'made', case when pdf_at is null then 0 else extract(epoch from pdf_at)::bigint end) order by edition_date desc)
                     from (select * from public.epaper_editions where status = 'live' and edition_date <= today order by edition_date desc limit 800) x), '[]'::jsonb);
end $$;

-- 3) readiness of one issue (used by the 07:30 check)
create or replace function public._epaper_state(p_date date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; n int; need int; ok int;
begin
  select * into e from public.epaper_editions where edition_date = p_date;
  if not found then return jsonb_build_object('exists', false, 'ready', false); end if;
  with st as (select distinct it ->> 'id' as pid from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it)
  select count(*), count(*) filter (where char_length(coalesce(po.body_bn, '')) >= 150),
         count(*) filter (where char_length(coalesce(po.body_bn, '')) >= 150 and sm.post_id is not null
                            and char_length(sm.summary) >= least(0.7 * char_length(po.body_bn), 2800) * 0.85)
    into n, need, ok
    from st join public.posts po on po.id::text = st.pid left join public.epaper_summaries sm on sm.post_id = po.id;
  return jsonb_build_object('exists', true, 'status', e.status, 'hold', e.hold, 'stories', n, 'need_summary', need, 'summaries_ok', ok,
    'pdf', e.pdf_at is not null, 'imgs', coalesce(e.imgs_n, 0),
    'files_fresh', e.pdf_at is not null and e.pdf_at >= greatest(e.built_at, coalesce(e.edited_at, e.built_at)),
    'ready', n >= 30 and ok >= need * 0.9 and e.pdf_at is not null and coalesce(e.imgs_n, 0) >= 8
             and e.pdf_at >= greatest(e.built_at, coalesce(e.edited_at, e.built_at)));
end $$;
revoke all on function public._epaper_state(date) from public, anon, authenticated;

create or replace function public._epaper_alert(p_title_en text, p_title_bn text, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.notifications where for_admin and kind = 'admin_epaper' and title_en = left(p_title_en, 160) and created_at > now() - interval '3 hours') then return; end if;
  perform public._notify(null, true, 'admin_epaper', p_title_en, p_title_bn, p_body, p_body, '/admin#/epaper');
end $$;
revoke all on function public._epaper_alert(text, text, text) from public, anon, authenticated;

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
  return s;
end $$;
revoke all on function public.epaper_ready_check() from public, anon, authenticated;

-- 4) the tick: build from 05:45 (retried every 5 minutes, owner told if it keeps failing), go live from 08:00
create or replace function public.epaper_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time; e record; r jsonb := '{}'::jsonb;
begin
  if t >= time '05:45' and not exists (select 1 from public.epaper_editions where edition_date = d) then
    begin
      r := r || jsonb_build_object('build', public.epaper_build(d, false));
    exception when others then
      perform public._epaper_alert('E-paper build failed', 'ই-পেপার তৈরি হয়নি', left(sqlerrm, 200) || ' (it is tried again every 5 minutes)');
    end;
  end if;
  if t >= time '08:00' then
    for e in select id from public.epaper_editions where edition_date = d and status = 'draft' and not hold loop
      perform public._epaper_go_live(e.id); r := r || jsonb_build_object('live', e.id);
    end loop;
  end if;
  return r;
end $$;

-- 5) cron: exact 08:00:00 go-live and the 07:30 readiness check (pg_cron runs in UTC; Dhaka = UTC+6)
select cron.unschedule(jobid) from cron.job where jobname in ('epaper-golive', 'epaper-ready');
select cron.schedule('epaper-golive', '0 2 * * *', 'select public.epaper_tick()');
select cron.schedule('epaper-ready', '30 1 * * *', 'select public.epaper_ready_check()');
