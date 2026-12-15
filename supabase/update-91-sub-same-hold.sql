-- update-91 (15 Dec 2026): subscribers see the SAME "always booked" window as normal buyers (owner decision, replaces the real-calendar-only rule).
-- The first hold_days days after the earliest day show as booked for subscribers too (post 5, reel 5, article 3 — whatever the admin sets on the group),
-- and the seats per day for subscribers stay sub_cap (update-90). Applied as migration "sub_same_hold".
create or replace function public._sub_book(p_order uuid, p_group text, p_days date[]) returns void language plpgsql security definer set search_path = public as $$
declare g public.pr_slot_groups; today date := (now() at time zone 'Asia/Dhaka')::date; d date; r record; ma int := greatest(coalesce(nullif(public._sub_cfg() ->> 'min_days_ahead', '')::int, 1), 0); cap int;
begin
  select * into g from public.pr_slot_groups where key = p_group and active;
  if g.key is null then raise exception 'PR: service_unavailable'; end if;
  cap := coalesce(g.sub_cap, g.daily_cap);
  perform pg_advisory_xact_lock(hashtext('prslot:' || p_group));   -- the same lock as normal bookings, so the two can never double-book a day
  foreach d in array p_days loop
    if d < today + greatest(g.lead_days, ma) or d > today + g.horizon_days then raise exception 'PR: date_invalid'; end if;
    if g.hold_days > 0 and d < today + g.lead_days + g.hold_days then raise exception 'PR: date_full %', to_char(d, 'YYYY-MM-DD'); end if;   -- the always-booked window
  end loop;
  for r in select x as day, count(*) as n from unnest(p_days) x group by x loop
    if public._pr_seats_real(p_group, r.day) + r.n > cap then raise exception 'PR: date_full %', to_char(r.day, 'YYYY-MM-DD'); end if;
  end loop;
  insert into public.pr_bookings (order_id, slot_group, day) select p_order, p_group, x from unnest(p_days) x;
end $$;

create or replace function public.get_pr_slots_sub() returns jsonb language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; r jsonb; ma int := greatest(coalesce(nullif(public._sub_cfg() ->> 'min_days_ahead', '')::int, 1), 0);
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('prslotsub', 600, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  with g as (select *, greatest(lead_days, ma) as ld, coalesce(sub_cap, daily_cap) as cap from public.pr_slot_groups where active),
  taken as (select b.slot_group, b.day, count(*) n from public.pr_bookings b join public.pr_orders o on o.id = b.order_id
             where b.day >= today and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1, 2),
  blk as (select g.key as slot_group, x.day, sum(coalesce(x.seats, 100000)) n from public.pr_blackouts x join g on (x.slot_group is null or x.slot_group = g.key)
           where x.deleted_at is null and x.day >= today group by 1, 2)
  select coalesce(jsonb_object_agg(g.key, jsonb_build_object('name_bn', g.name_bn, 'name_en', g.name_en, 'cap', g.cap, 'lead', g.ld, 'hold', g.hold_days, 'horizon', g.horizon_days,
      'days', (select jsonb_agg(jsonb_build_object('d', to_char(today + g.ld + i, 'YYYY-MM-DD'),
                 'left', case when g.hold_days > 0 and (g.ld + i) < g.lead_days + g.hold_days then 0 else greatest(g.cap - coalesce(t.n, 0) - coalesce(k.n, 0), 0) end) order by i)
               from generate_series(0, g.horizon_days - g.ld) i
               left join taken t on t.slot_group = g.key and t.day = today + g.ld + i
               left join blk k on k.slot_group = g.key and k.day = today + g.ld + i))), '{}'::jsonb)
    into r from g;
  return jsonb_build_object('today', to_char(today, 'YYYY-MM-DD'), 'groups', r);
end $$;
