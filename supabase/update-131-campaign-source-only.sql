-- update-131: a campaign can be limited to subscribers from certain sources (e.g. 'home,member' = people who signed up themselves).
-- NULL (default) = no limit, so every existing campaign behaves exactly as before.
alter table public.campaigns add column if not exists source_only text;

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
     and not exists (select 1 from public.campaign_sends x where x.campaign_id = c.id and x.subscriber_id = s.id)
   order by s.created_at
   limit greatest(1, least(coalesce(p_limit, 50), 500));
$function$;
