-- update-84 (14 Dec 2026): TEAM upgrade.
--  * A second team role, "support" (Support agent): can open the Help desk (answer visitor chats) and nothing else. Editors stay article-only.
--  * Team list with last sign-in, last action and 30-day action count (from the audit log), plus change-role.
-- Owner-only everywhere: is_admin() = the owner account. Team add/remove/role changes are already written to the Activity log (audit_admin_team trigger).
alter table public.admin_team drop constraint if exists admin_team_role_check;
alter table public.admin_team add constraint admin_team_role_check check (role in ('editor','support'));

create or replace function public.is_support() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.admin_team t where t.user_id = auth.uid() and t.active and t.role = 'support');
$$;

create or replace function public.my_admin_role() returns text
language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then 'owner'
              else (select t.role from public.admin_team t where t.user_id = auth.uid() and t.active limit 1) end;
$$;

create or replace function public.admin_team_add_role(p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare u auth.users;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_role not in ('editor','support') then raise exception 'Unknown role'; end if;
  select * into u from auth.users where lower(email) = lower(btrim(coalesce(p_email, ''))) limit 1;
  if not found then raise exception 'No account with that e-mail. Ask them to sign up on the website first.'; end if;
  if lower(u.email) = 'rakib@voiceofstartup.bd' then raise exception 'That is the owner account.'; end if;
  insert into public.admin_team (user_id, email, role, added_by) values (u.id, u.email, p_role, auth.jwt() ->> 'email')
  on conflict (user_id) do update set active = true, email = excluded.email, role = excluded.role;
end $$;

create or replace function public.admin_team_set_role(p_uid uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_role not in ('editor','support') then raise exception 'Unknown role'; end if;
  update public.admin_team set role = p_role where user_id = p_uid;
  if not found then raise exception 'Team member not found'; end if;
end $$;

create or replace function public.admin_team_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.active desc, x.added_at desc) from (
    select t.user_id, t.email, t.role, t.active, t.added_at, t.added_by, p.full_name as name, u.last_sign_in_at,
           (select max(a.at) from public.admin_audit_log a where a.actor_id = t.user_id) as last_action_at,
           (select count(*) from public.admin_audit_log a where a.actor_id = t.user_id and a.at > now() - interval '30 days') as actions_30d
      from public.admin_team t left join auth.users u on u.id = t.user_id left join public.profiles p on p.id = t.user_id) x), '[]'::jsonb);
end $$;

-- Support agents may use the Help desk conversation functions (not delete, not the automatic-answers/settings tables, not chat export).
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('admin_help_inbox','admin_help_reply','admin_help_set','admin_help_stats','admin_help_thread') loop
    def := pg_get_functiondef(f.oid);
    if position('public.is_admin()' in def) = 0 then raise exception 'unexpected body for %', f.oid::regprocedure; end if;
    execute replace(def, 'public.is_admin()', 'public.is_support()');
  end loop;
end $$;

revoke all on function public.is_support(), public.admin_team_add_role(text, text), public.admin_team_set_role(uuid, text), public.admin_team_list() from public, anon;
grant execute on function public.is_support(), public.admin_team_add_role(text, text), public.admin_team_set_role(uuid, text), public.admin_team_list() to authenticated;
