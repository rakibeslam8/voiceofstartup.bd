-- update-147: admin can see, per newsletter, WHO got it, who is still WAITING, who is SKIPPED and who FAILED.
-- Read-only. Admin only (public.is_admin() inside). No e-mail addresses are stored in this file.

-- internal helper: active subscribers who match the newsletter's audience and have not been mailed yet.
-- KEEP IN SYNC with campaign_next_batch (same eligibility rules); `suppressed` = on the do-not-mail list (bounced/blocked/unsubscribed).
create or replace function public._campaign_eligible(p_campaign uuid)
 returns table(id uuid, email text, created_at timestamptz, suppressed boolean)
 language sql stable security definer set search_path to 'public'
as $function$
  select s.id, s.email, s.created_at,
         exists (select 1 from public.mail_suppressions m where lower(btrim(m.email)) = lower(btrim(s.email)))
    from public.subscribers s
    join public.campaigns c on c.id = p_campaign
   where s.status = 'active'
     and (c.audience = 'all' or s.lang = c.audience)
     and (c.source_only is null or s.source = any(string_to_array(c.source_only, ',')))
     and (not c.members_only or exists (
            select 1 from public.profiles p join auth.users u on u.id = p.id
             where lower(btrim(u.email)) = s.email and u.email_confirmed_at is not null and p.disabled_at is null))
     and (c.skip_sent_in is null or not exists (
            select 1 from public.campaign_sends y where y.campaign_id = c.skip_sent_in and y.subscriber_id = s.id and y.status = 'sent'))
     and not exists (select 1 from public.campaign_sends x where x.campaign_id = c.id and x.subscriber_id = s.id)
$function$;
revoke all on function public._campaign_eligible(uuid) from public, anon, authenticated;

create or replace function public.admin_campaign_recipient_counts(p_campaign uuid)
 returns jsonb
 language plpgsql stable security definer set search_path to 'public'
as $function$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.campaigns where id = p_campaign) then return null; end if;
  return jsonb_build_object(
    'sent',    (select count(*) from public.campaign_sends where campaign_id = p_campaign and status = 'sent'),
    'failed',  (select count(*) from public.campaign_sends where campaign_id = p_campaign and status = 'failed'),
    'waiting', (select count(*) from public._campaign_eligible(p_campaign) e where not e.suppressed),
    'skipped', (select count(*) from public._campaign_eligible(p_campaign) e where e.suppressed));
end $function$;

create or replace function public.admin_campaign_recipients(p_campaign uuid, p_which text, p_q text default null, p_limit integer default 100, p_offset integer default 0)
 returns table(r_email text, r_at timestamptz, r_note text, r_total bigint)
 language plpgsql stable security definer set search_path to 'public'
as $function$
declare
  lim int := greatest(1, least(coalesce(p_limit, 100), 500));
  off int := greatest(0, coalesce(p_offset, 0));
  q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_which is null or p_which not in ('sent', 'failed', 'waiting', 'skipped') then raise exception 'bad list' using errcode = '22023'; end if;
  if q is not null then q := '%' || replace(replace(replace(left(lower(q), 100), '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  if p_which in ('sent', 'failed') then
    return query
      select s.email, x.sent_at, case when p_which = 'failed' then left(coalesce(x.error, ''), 200) end, count(*) over ()
        from public.campaign_sends x join public.subscribers s on s.id = x.subscriber_id
       where x.campaign_id = p_campaign and x.status = p_which and (q is null or lower(s.email) like q escape '\')
       order by x.sent_at desc nulls last, s.email
       limit lim offset off;
  else
    return query
      select e.email, null::timestamptz,
             case when e.suppressed then 'Bounced or blocked before - will not be mailed' end, count(*) over ()
        from public._campaign_eligible(p_campaign) e
       where e.suppressed = (p_which = 'skipped') and (q is null or lower(e.email) like q escape '\')
       order by e.created_at, e.email
       limit lim offset off;
  end if;
end $function$;

revoke all on function public.admin_campaign_recipient_counts(uuid) from public, anon;
revoke all on function public.admin_campaign_recipients(uuid, text, text, integer, integer) from public, anon;
grant execute on function public.admin_campaign_recipient_counts(uuid) to authenticated;
grant execute on function public.admin_campaign_recipients(uuid, text, text, integer, integer) to authenticated;
