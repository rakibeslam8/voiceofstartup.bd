-- update-70: a published batch opens for applications by itself when its apply start time arrives.
-- Before this, the stage ("Coming soon") was changed only by hand, so a batch whose apply time had
-- already come still showed "Coming soon". Only announced -> applying is automatic; every later stage stays manual.
create or replace function public.comp_auto_open() returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with u as (
    update public.comp_batches b set stage = 'applying'
     where b.stage = 'announced' and b.published and not b.is_sample and b.deleted_at is null
       and b.apply_start is not null and b.apply_start <= now()
       and (b.apply_end is null or b.apply_end > now())
    returning 1)
  select count(*) into n from u;
  return n;
end $$;
revoke all on function public.comp_auto_open() from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from cron.job where jobname = 'vosb-comp-auto-open') then
    perform cron.schedule('vosb-comp-auto-open', '* * * * *', 'select public.comp_auto_open()');
  end if;
end $$;

select public.comp_auto_open();   -- catch up any batch that is already late
