-- update-158: the "Company listing for funding" service (owner switched it on, price 1,000) is listed FIRST among the PR services (sort 5; the others start at 10).
-- On /pr its card now has a "List now" link to /apply instead of an order button (js/pr.js).
update public.pr_services set sort = 5, updated_at = now() where key = 'funding_listing' and deleted_at is null;
