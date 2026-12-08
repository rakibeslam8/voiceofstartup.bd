-- 8 Dec 2026 — my_context also says whether the person has any company conversations,
-- so "Messages" in the profile menu / Settings shows only to people who have chats (same idea as My company / My PR orders).
create or replace function public.my_context() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  return jsonb_build_object(
    'user_type', (select user_type from public.profiles where id = uid),
    'companies', (select count(*) from public.company_private cp join public.companies c on c.id = cp.company_id where cp.owner_id = uid and c.status <> 'deleted'),
    'investing', (select count(*) from public.company_interests where user_id = uid) + (select count(*) from public.company_investments where investor_id = uid),
    'pr_orders', (select count(*) from public.pr_orders where user_id = uid and deleted_at is null),
    'comp_apps', (select count(*) from public.comp_applications where user_id = uid),
    'chats', (select count(*) from public.chat_threads t left join public.company_private cp on cp.company_id = t.company_id
              where t.msg_count > 0 and (t.visitor_id = uid or cp.owner_id = uid)));
end $$;
