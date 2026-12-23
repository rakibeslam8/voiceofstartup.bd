-- update-144: the newsletter sender skips any address that has bounced / been blocked / marked spam / unsubscribed
-- (rows in mail_suppressions, filled by the Brevo webhook), and a private restore log for list clean-ups.
-- Data changes (which people were unsubscribed) are NOT stored here: no e-mail addresses in the public repo.

-- 1) private log so a clean-up can be undone (RLS on, no policies, no browser grants)
create table if not exists public.subscriber_cleanup_log (
  subscriber_id uuid primary key,
  grp text not null,
  prev_status text not null,
  cleaned_at timestamptz not null default now()
);
alter table public.subscriber_cleanup_log enable row level security;
revoke all on public.subscriber_cleanup_log from public, anon, authenticated;

-- 2) who gets the next batch: same rules as before + not in mail_suppressions
create or replace function public.campaign_next_batch(p_campaign uuid, p_limit integer)
 returns table(id uuid, email text, token uuid, lang text)
 language sql security definer set search_path to 'public'
as $function$
  select s.id, s.email, s.token, s.lang
    from public.subscribers s
    join public.campaigns c on c.id = p_campaign
   where s.status = 'active'
     and not exists (select 1 from public.mail_suppressions m where lower(btrim(m.email)) = lower(btrim(s.email)))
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

-- 3) the audience count (shown before sending) uses the same rule
create or replace function public.campaign_audience_count(p_audience text)
 returns integer
 language plpgsql security definer set search_path to 'public'
as $function$
begin
  if not (public.is_admin() or coalesce(auth.jwt() ->> 'role', '') = 'service_role') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return (select count(*)::int from public.subscribers s
          where s.status = 'active'
            and not exists (select 1 from public.mail_suppressions m where lower(btrim(m.email)) = lower(btrim(s.email)))
            and (p_audience = 'all' or s.lang = p_audience));
end $function$;
