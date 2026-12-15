-- update-99: Admin -> Today also shows the monthly subscriptions that need the owner:
--   sub_pay    = months whose payment is waiting to be checked (same rule as the Ads menu badge)
--   sub_due    = active/paused subscriptions whose paid month ends within "remind_days" (default 5) and who have not renewed yet
-- Owner only (is_admin). Read-only.
create or replace function public.admin_today_more() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; rd int; sp int; sd int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(nullif((value->>'remind_days')::int, 0), 5) into rd from public.site_settings where key = 'pr_subs';
  rd := coalesce(rd, 5);
  select count(*) into sp from public.pr_sub_periods p join public.pr_subscriptions s on s.id = p.sub_id
   where s.deleted_at is null and p.status = 'open' and p.pay_status = 'pending';
  select count(*) into sd from public.pr_subscriptions s
   where s.deleted_at is null and s.status in ('active', 'paused')
     and not exists (select 1 from public.pr_sub_periods p where p.sub_id = s.id and p.status = 'open' and p.pay_status <> 'verified')
     and not exists (select 1 from public.pr_sub_periods p where p.sub_id = s.id and p.status = 'open' and p.pay_status = 'verified' and p.start_day > d)
     and (select max(p.end_day) from public.pr_sub_periods p where p.sub_id = s.id and p.status = 'open' and p.pay_status = 'verified' and p.start_day is not null) - d <= rd;
  return jsonb_build_object('sub_pay', sp, 'sub_due', sd, 'remind_days', rd);
end $$;
revoke all on function public.admin_today_more() from public, anon;
grant execute on function public.admin_today_more() to authenticated;
