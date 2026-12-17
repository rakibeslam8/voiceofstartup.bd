-- update-132: a campaign can be limited to registered site members (confirmed e-mail, not disabled),
-- and can skip people who already received another campaign. Defaults = no limit, so older/other campaigns behave as before.
alter table public.campaigns add column if not exists members_only boolean not null default false;
alter table public.campaigns add column if not exists skip_sent_in uuid;

create or replace function public.campaign_next_batch(p_campaign uuid, p_limit integer)
returns table(id uuid, email text, token uuid, lang text)
language sql
security definer
set search_path to 'public'
as $function$
  select s.id, s.email, s.token, s.lang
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
   order by s.created_at
   limit greatest(1, least(coalesce(p_limit, 50), 500));
$function$;
