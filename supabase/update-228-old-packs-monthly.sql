-- update-228: the 2 packs sold before update-225 also get monthly limits (owner decision 27 Dec 2026).
-- Checked first: both started 17 Dec; this month's usage is within each month's share, so nobody loses anything today.
update public.pr_sub_periods set monthly = true where months > 1 and monthly = false;
