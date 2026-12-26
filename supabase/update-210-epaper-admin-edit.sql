-- update 210: the admin can edit every story of an e-paper issue (headline, intro, source, picture, printed summary),
-- and every save asks for the PDF + page pictures to be made again. All functions are admin-only (is_admin()) and closed to anon.

create or replace function public.admin_epaper_summary_get(p_post uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select s.summary, s.updated_at into r from public.epaper_summaries s where s.post_id = p_post;
  return jsonb_build_object('summary', r.summary, 'updated_at', r.updated_at);
end $$;

-- save the printed summary of one story; empty text removes it (the page then prints the article text, cut at sentences)
create or replace function public.admin_epaper_summary_set(p_post uuid, p_text text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := btrim(regexp_replace(coalesce(p_text, ''), E'\\r', '', 'g'));
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_post is null then raise exception 'story missing' using errcode = '22023'; end if;
  if t = '' then
    delete from public.epaper_summaries where post_id = p_post;
  else
    if char_length(t) < 100 or char_length(t) > 2400 then raise exception 'The summary must be 100 to 2400 characters' using errcode = '22023'; end if;
    insert into public.epaper_summaries(post_id, summary, updated_at) values (p_post, t, now())
    on conflict (post_id) do update set summary = excluded.summary, updated_at = now();
  end if;
  update public.epaper_editions e set pdf_at = null
   where e.pdf_at is not null and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = p_post::text);
  return true;
end $$;

-- make the PDF and the page pictures again (the file job picks it up within 20 minutes)
create or replace function public.admin_epaper_files_remake(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.epaper_editions set pdf_at = null where id = p_id;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
end $$;

-- saving an issue also asks for fresh files
create or replace function public.admin_epaper_save(p_id uuid, p_pages jsonb, p_editorial jsonb default null, p_hold boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare ed jsonb := null;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_editorial is not null and jsonb_typeof(p_editorial) = 'object' and coalesce(btrim(p_editorial ->> 'title'), '') <> '' and coalesce(btrim(p_editorial ->> 'body'), '') <> '' then
    ed := jsonb_build_object('title', left(btrim(p_editorial ->> 'title'), 200), 'body', left(btrim(p_editorial ->> 'body'), 4000), 'author', left(btrim(coalesce(p_editorial ->> 'author', 'VOSB Team')), 80));
  end if;
  update public.epaper_editions set pages = public._epaper_clean(p_pages), editorial = ed, hold = coalesce(p_hold, false), edited_at = now(), pdf_at = null where id = p_id;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.admin_epaper_summary_get(uuid), public.admin_epaper_summary_set(uuid, text), public.admin_epaper_files_remake(uuid) from public, anon;
grant execute on function public.admin_epaper_summary_get(uuid), public.admin_epaper_summary_set(uuid, text), public.admin_epaper_files_remake(uuid) to authenticated;
revoke all on function public.admin_epaper_save(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.admin_epaper_save(uuid, jsonb, jsonb, boolean) to authenticated;
