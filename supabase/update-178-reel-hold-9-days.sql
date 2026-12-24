-- update-178: Video / Reels (slot group 'reel', also the Article + Photo Card + Video package) is shown as booked for the first 9 days after the earliest day (was 5).
-- Owner, 24 Dec 2026: "for reels & video order 9 days shows booked". This is the existing admin setting
-- "Always shown as booked (days)" (Admin -> Ads & PR -> slot groups); it can be changed there any time.
-- Real bookings are not touched (the only reel booking is on 3 Jan 2027, outside the 9 days).
update public.pr_slot_groups set hold_days = 9 where key = 'reel' and hold_days <> 9;
