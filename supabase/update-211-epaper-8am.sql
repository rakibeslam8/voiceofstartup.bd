-- update-211: the daily e-paper goes live at 08:00 Dhaka (was 06:30).
-- The draft is built at 07:00 (was 06:00) so it also holds the stories published early in the morning; the daily summaries task runs at 07:10.
-- Same function, same security (SECURITY DEFINER, search_path = public, closed to browser roles). Only the two times change.
create or replace function public.epaper_tick()
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare d date := (now() at time zone 'Asia/Dhaka')::date; t time := (now() at time zone 'Asia/Dhaka')::time; e record; r jsonb := '{}'::jsonb;
begin
  if t >= time '07:00' and not exists (select 1 from public.epaper_editions where edition_date = d) then
    r := r || jsonb_build_object('build', public.epaper_build(d, false));
  end if;
  if t >= time '08:00' then
    for e in select id from public.epaper_editions where edition_date = d and status = 'draft' and not hold loop
      perform public._epaper_go_live(e.id); r := r || jsonb_build_object('live', e.id);
    end loop;
  end if;
  return r;
end $function$;
revoke all on function public.epaper_tick() from public, anon, authenticated;
