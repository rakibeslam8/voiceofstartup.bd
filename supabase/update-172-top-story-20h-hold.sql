-- update-172: a top story starred by a person (admin / editor) stays THE homepage top story for 20 hours.
-- After that the automatic rules (auto_pick_top_story, newest starred article) take over again, as before.
-- Automatic picks (cron / edge functions, no signed-in person) never get a hold.

alter table public.posts add column if not exists top_pin_until timestamptz;

-- readable by the site (like the other list columns); nobody can write it from the browser (the trigger sets it)
grant select (top_pin_until) on public.posts to anon, authenticated;

create or replace function public.trg_post_top_pin() returns trigger
language plpgsql set search_path = public as $$
declare
  is_live boolean := coalesce(new.featured, false) and new.status = 'published';
  was_live boolean := false;
begin
  if tg_op = 'UPDATE' then
    was_live := coalesce(old.featured, false) and old.status = 'published';
  end if;
  if not is_live then
    new.top_pin_until := null;                              -- un-starred or not live: no hold
  elsif not was_live and auth.uid() is not null then
    -- a signed-in person just made it a live top story: hold 20 h from the moment it is visible
    new.top_pin_until := greatest(now(), coalesce(new.publish_at, now())) + interval '20 hours';
  elsif tg_op = 'UPDATE' then
    new.top_pin_until := old.top_pin_until;                 -- ordinary edit: keep the same window
  else
    new.top_pin_until := null;
  end if;
  return new;
end $$;

revoke all on function public.trg_post_top_pin() from public, anon, authenticated;

create or replace trigger trg_post_top_pin before insert or update on public.posts
  for each row execute function public.trg_post_top_pin();

-- the PR page card now states the real rule
update public.pr_services
   set desc_bn = 'আপনার আর্টিকেল ২০ ঘণ্টা হোমপেজের টপ স্টোরি হিসেবে দৃশ্যমান।',
       desc_en = 'Your article stays the homepage top story for 20 hours.'
 where key = 'top_story';
