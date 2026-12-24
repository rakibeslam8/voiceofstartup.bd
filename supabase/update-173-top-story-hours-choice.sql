-- update-173: the admin chooses how many hours a top story holds the homepage (any 1-720, default 20);
-- customers ordering the "Top story" service can pick at most 20 hours (checked by the order function).

alter table public.posts add column if not exists top_pin_hours integer;
do $$ begin
  alter table public.posts add constraint posts_top_pin_hours_chk check (top_pin_hours is null or top_pin_hours between 1 and 720);
exception when duplicate_object then null; end $$;

create or replace function public.trg_post_top_pin() returns trigger
language plpgsql set search_path = public as $$
declare
  is_live boolean := coalesce(new.featured, false) and new.status = 'published';
  was_live boolean := false;
  h int := coalesce(new.top_pin_hours, 20);
  oh int := 20;
begin
  if tg_op = 'UPDATE' then
    was_live := coalesce(old.featured, false) and old.status = 'published';
    oh := coalesce(old.top_pin_hours, 20);
  end if;
  if not is_live then
    new.top_pin_until := null;                                  -- un-starred or not live: no hold
  elsif auth.uid() is not null and not was_live then
    -- a signed-in person just made it a live top story: hold N hours from the moment it is visible
    new.top_pin_until := greatest(now(), coalesce(new.publish_at, now())) + h * interval '1 hour';
  elsif auth.uid() is not null and old.top_pin_until is not null and h <> oh then
    -- hours changed on a live top story: same start, new length
    new.top_pin_until := (old.top_pin_until - oh * interval '1 hour') + h * interval '1 hour';
  elsif tg_op = 'UPDATE' then
    new.top_pin_until := old.top_pin_until;                     -- ordinary edit: keep the same window
  else
    new.top_pin_until := null;
  end if;
  return new;
end $$;
revoke all on function public.trg_post_top_pin() from public, anon, authenticated;

-- public card: no hours in the text (back to the earlier wording)
update public.pr_services
   set desc_bn = 'আপনার আর্টিকেল হোমপেজের টপ স্টোরি হিসেবে বেশি সময় দৃশ্যমান।',
       desc_en = 'Keep your article visible as a top story on the homepage for longer.'
 where key = 'top_story';

-- order form: required choice 1-20 hours (a select; the order function rejects any other value)
update public.pr_services
   set extra_fields = jsonb_build_array(jsonb_build_object(
         'id', 'hours', 'type', 'select', 'required', true,
         'en', 'How many hours should it stay as the homepage top story? (max 20)',
         'bn', 'কত ঘণ্টা হোমপেজের টপ স্টোরিতে থাকবে? (সর্বোচ্চ ২০)',
         'options', (select jsonb_agg(jsonb_build_object(
                       'en', n || case when n = 1 then ' hour' else ' hours' end,
                       'bn', translate(n::text, '0123456789', '০১২৩৪৫৬৭৮৯') || ' ঘণ্টা') order by n)
                     from generate_series(1, 20) n)))
 where key = 'top_story' and extra_fields = '[]'::jsonb;
