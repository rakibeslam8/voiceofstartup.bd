-- update-165: REAL "seats booked this month" counter for the monthly plans (owner, 24 Dec 2026).
-- booked = number of different subscriptions with a verified, paid (price > 0) plan month that starts in the current Dhaka calendar month.
-- It grows by itself when someone really subscribes or renews, and starts again from 0 each month. Nothing is invented.
-- The line is shown on /pr only when booked >= site_settings.pr_subs.seat_show_from (0 = never show). Default 10.
-- get_pr_plans() returns it as settings.seats = {booked, show_from}.
do $do$
declare v text; a text := '''listing_fee'', fee)'; b text;
begin
  b := $b$'listing_fee', fee, 'seats', jsonb_build_object(
      'booked', (select count(distinct sp.sub_id) from public.pr_sub_periods sp
                   where sp.pay_status = 'verified' and sp.price > 0
                     and sp.start_day >= date_trunc('month', timezone('Asia/Dhaka', now()))::date
                     and sp.start_day < (date_trunc('month', timezone('Asia/Dhaka', now())) + interval '1 month')::date),
      'show_from', coalesce(nullif(cfg ->> 'seat_show_from', '')::int, 0)))$b$;
  select pg_get_functiondef('public.get_pr_plans()'::regprocedure) into v;
  if position('''seats'', jsonb_build_object(' in v) > 0 then return; end if;   -- already patched
  if (length(v) - length(replace(v, a, ''))) / length(a) <> 1 then raise exception 'anchor not found exactly once'; end if;
  execute replace(v, a, b);
  update public.site_settings set value = jsonb_set(value, '{seat_show_from}', '10'::jsonb, true) where key = 'pr_subs' and not (value ? 'seat_show_from');
end $do$;
