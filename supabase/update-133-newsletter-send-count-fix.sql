-- update-133: fix "There are no active subscribers for this audience." when the owner presses Send.
-- Cause: campaign_audience_count() checks is_admin() (needs the owner's browser login), but the send-newsletter
-- edge function calls it as the system (service role), so the check failed, the count came back empty and the
-- function reported "no active subscribers". Now the owner OR the system (service role) may count. Anonymous and
-- ordinary members are still refused (no grant to anon, and the check below).
create or replace function public.campaign_audience_count(p_audience text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_admin() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (select count(*)::int from public.subscribers s
          where s.status = 'active' and (p_audience = 'all' or s.lang = p_audience));
end $$;

revoke all on function public.campaign_audience_count(text) from public, anon;
grant execute on function public.campaign_audience_count(text) to authenticated, service_role;
