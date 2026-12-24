-- update-166: bookings confirmed outside the site (e-mail / WhatsApp) can be added by the owner to the real "seats booked this month" count.
-- Stored in site_settings.pr_subs.seat_manual = {"month":"YYYY-MM","n":N} (Dhaka month). It only counts while the month matches the current Dhaka month, so it goes back to 0 by itself next month.
-- get_pr_plans().settings.seats.booked = on-site paid bookings + seat_manual.n (current month only).
do $do$
declare v text; a text := E'::date),\n      ''show_from''';
  b text := E'::date)\n        + coalesce(case when cfg #>> ''{seat_manual,month}'' = to_char(timezone(''Asia/Dhaka'', now()), ''YYYY-MM'') then nullif(cfg #>> ''{seat_manual,n}'', '''')::int end, 0),\n      ''show_from''';
begin
  select pg_get_functiondef('public.get_pr_plans()'::regprocedure) into v;
  if position('seat_manual' in v) > 0 then return; end if;   -- already patched
  if (length(v) - length(replace(v, a, ''))) / length(a) <> 1 then raise exception 'anchor not found exactly once'; end if;
  execute replace(v, a, b);
end $do$;
