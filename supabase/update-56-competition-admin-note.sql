-- update-56: admin-only private note on a competition application (never shown to the applicant)
create or replace function public.admin_comp_note(p_app uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.comp_applications where id = p_app) then raise exception 'Application not found'; end if;
  insert into public.comp_app_notes (application_id, note) values (p_app, public._txt(p_note, 4000))
  on conflict (application_id) do update set note = excluded.note, updated_at = now();
  return jsonb_build_object('id', p_app);
end $$;
revoke all on function public.admin_comp_note(uuid, text) from public, anon;
grant execute on function public.admin_comp_note(uuid, text) to authenticated;
