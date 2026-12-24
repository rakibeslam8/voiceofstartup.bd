-- update-179: Video / Reels = ONE booking per day for everyone (owner, 24 Dec 2026: "per day one book available, not three; if already booked show that day as booked").
-- Subscribers had their own limit of 3 reels a day (sub_cap, update-92), so a day booked by a normal customer still looked open to subscribers.
-- sub_cap = null means "same as daily_cap" (1). Facebook posts keep their subscriber limit (3) until the owner says otherwise.
-- Can be changed in Admin -> Ads & PR -> slot groups -> "Seats per day for subscribers". Real bookings are not touched.
update public.pr_slot_groups set sub_cap = null where key = 'reel' and sub_cap is not null;
