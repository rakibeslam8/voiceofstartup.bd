-- update-198: the Admin "company contacts" CSV also shows the e-mail of the ACCOUNT that listed the company
-- (many listings had no e-mail typed in the private contact form, so the owner_email column came out empty).
-- Only the 'company_contacts' branch changes (new column account_email); all other lists are identical to before.
create or replace function public.admin_export_contacts(p_kind text, p_active_only boolean default false) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_kind = 'members' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.joined desc) from (
      select u.email, p.full_name as name, p.phone, p.user_type as role, p.organization, p.division, p.district, p.heard_from, p.marketing_ok,
        (u.email_confirmed_at is not null) as email_confirmed, u.created_at as joined, coalesce(greatest(p.last_seen_at, u.last_sign_in_at), u.last_sign_in_at) as last_active
      from auth.users u left join public.profiles p on p.id = u.id
      where (not p_active_only) or (u.email_confirmed_at is not null and p.disabled_at is null and coalesce(greatest(p.last_seen_at, u.last_sign_in_at), u.last_sign_in_at, u.created_at) > now() - interval '30 days')) x), '[]'::jsonb);
  elsif p_kind = 'subscribers' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.joined desc) from (
      select email, lang, source, status, created_at as joined from public.subscribers where (not p_active_only) or status = 'active') x), '[]'::jsonb);
  elsif p_kind = 'company_contacts' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.company) from (
      select c.name as company, c.status, cp.owner_name, cp.owner_email, u.email as account_email, cp.owner_phone, cp.contact_email, cp.contact_phone, cp.address
      from public.companies c join public.company_private cp on cp.company_id = c.id
      left join auth.users u on u.id = cp.owner_id
      where c.deleted_at is null and ((not p_active_only) or c.status in ('published','submitted','in_review','changes_requested'))) x), '[]'::jsonb);
  elsif p_kind = 'investors' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select i.investor_name as name, i.investor_email as email, i.investor_phone as phone, i.investor_type, i.ticket_min, i.ticket_max, c.name as company, i.status, i.share_contact, i.created_at as at
      from public.company_interests i left join public.companies c on c.id = i.company_id where (not p_active_only) or i.status <> 'closed') x), '[]'::jsonb);
  elsif p_kind = 'payers' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select p.user_email as email, p.sender_msisdn as phone, p.method, p.amount, p.trx_id, p.status, c.name as company, p.created_at as at
      from public.listing_payments p left join public.companies c on c.id = p.company_id where (not p_active_only) or p.status = 'verified') x), '[]'::jsonb);
  elsif p_kind = 'pr_clients' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select o.user_email as account_email, o.brief ->> 'name' as name, o.brief ->> 'email' as email, o.brief ->> 'phone' as phone, o.brief ->> 'brand' as brand, o.service_name_en as service, o.qty, o.amount, o.pay_status, o.status, o.order_no, o.created_at as at
      from public.pr_orders o where o.deleted_at is null and ((not p_active_only) or o.status not in ('cancelled','rejected'))) x), '[]'::jsonb);
  elsif p_kind = 'pr_drafts' then
    return coalesce((select jsonb_agg(to_jsonb(x) order by x.at desc) from (
      select d.user_email as account_email, d.brief ->> 'name' as name, d.brief ->> 'email' as email, d.brief ->> 'phone' as phone, d.brief ->> 'brand' as brand, d.service_name_en as service, d.qty, left(d.brief ->> 'what', 300) as what, d.updated_at as at
      from public.pr_order_drafts d where d.submitted_at is null and d.deleted_at is null) x), '[]'::jsonb);
  end if;
  raise exception 'Unknown list';
end $function$;
