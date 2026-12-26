-- update-214: e-paper summaries may be longer (up to 4000 characters, was 2400) so every printed box can be filled with real text
alter table public.epaper_summaries drop constraint if exists epaper_summaries_summary_check;
alter table public.epaper_summaries add constraint epaper_summaries_summary_check check (char_length(summary) between 150 and 4000);

create or replace function public._epaper_summary_save(p_post uuid, p_text text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := btrim(regexp_replace(coalesce(p_text, ''), E'\r', '', 'g'));
begin
  if p_post is null or char_length(t) < 150 or char_length(t) > 4000 then return false; end if;
  if not exists (select 1 from public.posts where id = p_post and status = 'published') then return false; end if;
  insert into public.epaper_summaries(post_id, summary, updated_at) values (p_post, t, now())
  on conflict (post_id) do update set summary = excluded.summary, updated_at = now();
  update public.epaper_editions e set pdf_at = null
   where e.edition_date >= (now() at time zone 'Asia/Dhaka')::date - 2 and e.pdf_at is not null
     and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = p_post::text);
  return true;
end $$;
revoke all on function public._epaper_summary_save(uuid, text) from public, anon, authenticated;

create or replace function public.admin_epaper_summary_set(p_post uuid, p_text text)
returns boolean language plpgsql security definer set search_path = public as $$
declare t text := btrim(regexp_replace(coalesce(p_text, ''), E'\\r', '', 'g'));
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_post is null then raise exception 'story missing' using errcode = '22023'; end if;
  if t = '' then
    delete from public.epaper_summaries where post_id = p_post;
  else
    if char_length(t) < 100 or char_length(t) > 4000 then raise exception 'The summary must be 100 to 4000 characters' using errcode = '22023'; end if;
    insert into public.epaper_summaries(post_id, summary, updated_at) values (p_post, t, now())
    on conflict (post_id) do update set summary = excluded.summary, updated_at = now();
  end if;
  update public.epaper_editions e set pdf_at = null
   where e.pdf_at is not null and exists (select 1 from jsonb_array_elements(e.pages) pg, jsonb_array_elements(coalesce(pg -> 'items', '[]'::jsonb)) it where it ->> 'id' = p_post::text);
  return true;
end $$;
