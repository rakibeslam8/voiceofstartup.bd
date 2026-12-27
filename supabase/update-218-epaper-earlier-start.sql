-- update-218: start the whole morning chain 45 minutes earlier so that a slow GitHub start cannot delay the 08:00 issue.
-- Before: issue built from 05:45, summaries 06:00 / 06:05, files from 06:00 (forced 07:10).
-- Now:    issue built from 05:00, summaries 05:15 / 05:20, files from 05:15 (forced 06:25). Go-live stays exactly 08:00:00, the 07:30 check stays.
create or replace function public.epaper_tick()
returns jsonb language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time; e record; r jsonb := '{}'::jsonb;
begin
  if t >= time '05:00' and not exists (select 1 from public.epaper_editions where edition_date = d) then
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
            or (e.status = 'draft' and e.edition_date = today and t >= time '05:15'
                and (t >= time '06:25' or not exists (
                      select 1 from public.epaper_summaries_en sm
                       where sm.updated_at > now() - interval '10 minutes'
                         and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text)))))), '[]'::jsonb);
  end if;
  return coalesce((select jsonb_agg(to_char(e.edition_date, 'YYYY-MM-DD') order by e.edition_date desc)
    from public.epaper_editions e
   where e.edition_date between today - 30 and today
     and (e.pdf_at is null or coalesce(e.imgs_n, 0) < 8 or e.pdf_at < greatest(e.built_at, coalesce(e.edited_at, e.built_at)))
     and (e.status = 'live'
          or (e.status = 'draft' and e.edition_date = today and t >= time '05:15'
              and (t >= time '06:25' or not exists (
                    select 1 from public.epaper_summaries sm
                     where sm.updated_at > now() - interval '10 minutes'
                       and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = sm.post_id::text)))))), '[]'::jsonb);
end $$;
