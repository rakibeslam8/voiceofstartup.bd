-- update-69: company messaging — friendly error when the same file is sent twice + admin CSV export of conversations
do $do$
declare d text;
begin
  select pg_get_functiondef('public.chat_send(uuid,text,text,text)'::regprocedure) into d;
  if d not like '%already sent%' then
    d := replace(d, $$  insert into public.chat_messages (thread_id, sender_id, sender_role, body, att_path, att_name, att_type, att_size)
  values (t.id, uid, r, b, ap, an, at, asz) returning id into mid;$$, $$  begin
    insert into public.chat_messages (thread_id, sender_id, sender_role, body, att_path, att_name, att_type, att_size)
    values (t.id, uid, r, b, ap, an, at, asz) returning id into mid;
  exception when unique_violation then
    raise exception 'This file was already sent';
  end;$$);
    if d not like '%already sent%' then raise exception 'patch failed'; end if;
    execute d;
  end if;
end $do$;

create or replace function public.admin_chat_export()
returns jsonb language plpgsql stable security definer set search_path = public as $fn$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('company', c.name, 'company_slug', c.slug, 'owner_name', coalesce(cp.owner_name, public._chat_name(cp.owner_id)),
      'owner_email', coalesce(cp.owner_email, (select p.email from public.profiles p where p.id = cp.owner_id)),
      'visitor_name', public._chat_name(t.visitor_id), 'visitor_email', (select p.email from public.profiles p where p.id = t.visitor_id),
      'visitor_type', (select p.user_type from public.profiles p where p.id = t.visitor_id), 'messages', t.msg_count, 'started', t.created_at, 'last_message', t.last_msg_at,
      'closed_by', t.blocked_by, 'reported', t.reported_at is not null, 'report_reason', t.report_reason) order by t.last_msg_at desc)
    from (select * from public.chat_threads where msg_count > 0 order by last_msg_at desc limit 5000) t
    join public.companies c on c.id = t.company_id left join public.company_private cp on cp.company_id = c.id), '[]'::jsonb);
end $fn$;
revoke all on function public.admin_chat_export() from public, anon, authenticated;
grant execute on function public.admin_chat_export() to authenticated;
