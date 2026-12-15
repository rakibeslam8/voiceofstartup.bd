-- update-100: paid monthly subscriptions (pr_sub_periods) are now counted in the owner's totals.
-- Before: Dashboard "Total revenue · all sources", "Waiting for verification", Today's "PR revenue" and the weekly summary e-mail
-- counted listing fees + PR orders + competition fees only, so a paid subscription month was missing from them
-- (the PR -> Revenue page already showed it). Same rule as that page: month is "open" and pay_status = 'verified' (paid_at for the dates).
-- Nothing changes today (subscription revenue is ৳0), it matters from the first real paid month.

create or replace function public.admin_overview_totals() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare base jsonb := public._admin_overview_totals_base(); today date := (now() at time zone 'Asia/Dhaka')::date; rv jsonb; prv jsonb; byc jsonb; ch jsonb; secs jsonb; cmp jsonb; sbs jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  rv := coalesce(base -> 'revenue', '{}'::jsonb);
  prv := jsonb_build_object(
    'pr_verified', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null), 0),
    'pr_verified_n', (select count(*) from public.pr_orders where pay_status = 'verified' and amount > 0 and deleted_at is null),
    'pr_pending', coalesce((select sum(amount) from public.pr_orders where pay_status = 'pending' and deleted_at is null), 0),
    'pr_pending_n', (select count(*) from public.pr_orders where pay_status = 'pending' and deleted_at is null),
    'pr_today', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null and (paid_at at time zone 'Asia/Dhaka')::date = today), 0),
    'pr_30d', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null and paid_at > now() - interval '30 days'), 0));
  sbs := jsonb_build_object(
    'amount', coalesce((select sum(price) from public.pr_sub_periods where status = 'open' and pay_status = 'verified'), 0),
    'n', (select count(*) from public.pr_sub_periods where status = 'open' and pay_status = 'verified' and price > 0),
    'amount_30d', coalesce((select sum(price) from public.pr_sub_periods where status = 'open' and pay_status = 'verified' and paid_at > now() - interval '30 days'), 0),
    'today', coalesce((select sum(price) from public.pr_sub_periods where status = 'open' and pay_status = 'verified' and (paid_at at time zone 'Asia/Dhaka')::date = today), 0),
    'pending', coalesce((select sum(price) from public.pr_sub_periods where status = 'open' and pay_status = 'pending'), 0));
  cmp := jsonb_build_object(
    'amount', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified'), 0),
    'n', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_amount > 0),
    'amount_30d', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_at > now() - interval '30 days'), 0),
    'today', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and (a.pay_at at time zone 'Asia/Dhaka')::date = today), 0),
    'pending', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'pending'), 0));
  select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', nm, 'amount', amt, 'n', n) order by amt desc), '[]'::jsonb) into byc
    from (select service_key k, max(service_name_en) nm, sum(amount) amt, count(*) n from public.pr_orders where pay_status = 'verified' and kind <> 'free' and amount > 0 and deleted_at is null group by service_key) x;
  ch := jsonb_build_object(
    'charges_total', coalesce((select sum(amount) from public.admin_charges where deleted_at is null), 0),
    'charges_30d', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and day > today - 30), 0),
    'charges_today', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and day = today), 0),
    'charges_ads', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and kind = 'ads'), 0),
    'charges_admin', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and kind = 'admin'), 0));
  secs := jsonb_build_array(
    jsonb_build_object('key', 'listing', 'amount', coalesce((rv ->> 'listing_verified')::numeric, 0), 'n', coalesce((rv ->> 'listing_verified_n')::numeric, 0), 'amount_30d', coalesce((rv ->> 'listing_30d')::numeric, 0), 'pending', coalesce((rv ->> 'listing_pending')::numeric, 0)),
    jsonb_build_object('key', 'pr', 'amount', (prv ->> 'pr_verified')::numeric, 'n', (prv ->> 'pr_verified_n')::numeric, 'amount_30d', (prv ->> 'pr_30d')::numeric, 'pending', (prv ->> 'pr_pending')::numeric),
    jsonb_build_object('key', 'subscription', 'amount', (sbs ->> 'amount')::numeric, 'n', (sbs ->> 'n')::numeric, 'amount_30d', (sbs ->> 'amount_30d')::numeric, 'pending', (sbs ->> 'pending')::numeric),
    jsonb_build_object('key', 'competition', 'amount', (cmp ->> 'amount')::numeric, 'n', (cmp ->> 'n')::numeric, 'amount_30d', (cmp ->> 'amount_30d')::numeric, 'pending', (cmp ->> 'pending')::numeric));
  rv := rv || prv || ch || jsonb_build_object(
    'by_service', byc,
    'sections', secs,
    'total_verified', (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(secs) x),
    'total_30d', (select coalesce(sum((x ->> 'amount_30d')::numeric), 0) from jsonb_array_elements(secs) x),
    'total_today', coalesce((rv ->> 'listing_today')::numeric, 0) + (prv ->> 'pr_today')::numeric + (sbs ->> 'today')::numeric + (cmp ->> 'today')::numeric,
    'total_pending', (select coalesce(sum((x ->> 'pending')::numeric), 0) from jsonb_array_elements(secs) x));
  rv := rv || jsonb_build_object('net_verified', (rv ->> 'total_verified')::numeric - (ch ->> 'charges_total')::numeric, 'net_30d', (rv ->> 'total_30d')::numeric - (ch ->> 'charges_30d')::numeric,
    'pr_net', (prv ->> 'pr_verified')::numeric - (ch ->> 'charges_total')::numeric, 'pr_net_30d', (prv ->> 'pr_30d')::numeric - (ch ->> 'charges_30d')::numeric);
  return base || jsonb_build_object('revenue', rv);
end $$;

-- weekly summary / Today "last 7 days": PR revenue now includes paid subscription months; waiting payments include subscription months to check
create or replace function public._digest_data(p_days integer default 7) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare n int := greatest(1, least(90, coalesce(p_days, 7))); since timestamptz := now() - make_interval(days => greatest(1, least(90, coalesce(p_days, 7)))); d0 date := (now() at time zone 'Asia/Dhaka')::date - greatest(1, least(90, coalesce(p_days, 7)));
begin
  return jsonb_build_object(
    'days', n,
    'new_members', (select count(*) from auth.users where created_at >= since),
    'new_subscribers', (select count(*) from public.subscribers where created_at >= since and status = 'active'),
    'page_views', coalesce((select sum(views) from public.stats_daily where day > d0), 0),
    'visitors', coalesce((select sum(visitors) from public.stats_daily where day > d0), 0),
    'articles_published', (select count(*) from public.posts where status = 'published' and publish_at >= since and publish_at <= now()),
    'pr_orders', (select count(*) from public.pr_orders where deleted_at is null and created_at >= since),
    'pr_revenue', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind <> 'free' and pay_status = 'verified' and paid_at >= since), 0)
                + coalesce((select sum(price) from public.pr_sub_periods where status = 'open' and pay_status = 'verified' and paid_at >= since), 0),
    'listing_revenue', coalesce((select sum(amount) from public.listing_payments where status = 'verified' and verified_at >= since), 0),
    'comp_revenue', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_at >= since), 0),
    'comp_applications', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.submitted_at >= since),
    'comp_waiting', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and (a.status in ('submitted','under_review') or a.pay_status = 'pending')),
    'company_applications', (select count(*) from public.companies where deleted_at is null and status in ('submitted','in_review','published') and created_at >= since),
    'investor_interests', (select count(*) from public.company_interests where created_at >= since),
    'waiting_payments', (select count(*) from public.pr_orders where deleted_at is null and pay_status = 'pending') + (select count(*) from public.listing_payments where status = 'pending') + (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'pending') + (select count(*) from public.pr_sub_periods where status = 'open' and pay_status = 'pending'),
    'unpaid_amount', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected')), 0),
    'drafts', (select count(*) from public.pr_order_drafts where submitted_at is null and deleted_at is null),
    'followups_due', (select count(*) from public.admin_crm where next_follow_up is not null and next_follow_up <= (now() at time zone 'Asia/Dhaka')::date and status not in ('won','lost')));
end $$;
