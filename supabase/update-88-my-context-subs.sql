-- update-88 (15 Dec 2026): my_context() also returns 'subs' (count of the user's PR subscriptions)
-- so the profile menu and the My account page can show "My subscription".
create or replace function public.my_context()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  return jsonb_build_object(
    'user_type', (select user_type from public.profiles where id = uid),
    'companies', (select count(*) from public.company_private cp join public.companies c on c.id = cp.company_id where cp.owner_id = uid and c.status <> 'deleted'),
    'investing', (select count(*) from public.company_interests where user_id = uid) + (select count(*) from public.company_investments where investor_id = uid),
    'pr_orders', (select count(*) from public.pr_orders where user_id = uid and deleted_at is null),
    'comp_apps', (select count(*) from public.comp_applications where user_id = uid),
    'subs', (select count(*) from public.pr_subscriptions where user_id = uid and deleted_at is null),
    'chats', (select count(*) from public.chat_threads t left join public.company_private cp on cp.company_id = t.company_id
              where t.msg_count > 0 and (t.visitor_id = uid or cp.owner_id = uid)));
end $$;
revoke all on function public.my_context() from public, anon;
grant execute on function public.my_context() to authenticated;
