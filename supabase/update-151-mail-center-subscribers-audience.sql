-- update-151: Mail center "Send an update" can target the newsletter subscribers (owner, 24 Dec 2026).
-- admin_mail_audiences() now also returns the live number of subscribers who can be mailed right now:
--   subscribers = active and not on the do-not-mail list (same rule as campaign_audience_count / campaign_next_batch)
--   subs_bn / subs_en = the same, by language.
-- Sending itself uses the normal newsletter campaign + sender (daily cap, skip bounced, no double sends, Recipients panel).
create or replace function public.admin_mail_audiences() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb := '{}'::jsonb; a text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach a in array array['all','marketing','founder','investor','reader','other','company_owners','competition','buyers'] loop
    r := r || jsonb_build_object(a, (select count(*) from public._mail_audience(a, null)));
  end loop;
  r := r || jsonb_build_object(
    'subscribers', public.campaign_audience_count('all'),
    'subs_bn', public.campaign_audience_count('bn'),
    'subs_en', public.campaign_audience_count('en'));
  return r;
end $$;
