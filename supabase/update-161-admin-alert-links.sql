-- update-161: admin alert taps go where the work is.
-- 1) The 08:30 "Daily reminder" alert now links to the PR page when only PR items are due,
--    otherwise to Today (it used to always open Today/dashboard).
-- 2) Push/e-mail destination map also knows chat_new, help_new, comp_submitted.
-- (Alerts inbox in js/admin-push.js also picks the destination from the stored link / kind.)
do $$
declare v text; n int;
begin
  select pg_get_functiondef('public.admin_daily_tick()'::regprocedure) into v;
  n := (length(v) - length(replace(v, '''/admin#/today''', ''))) / length('''/admin#/today''');
  if n = 2 then
    v := replace(v, '''/admin#/today''', '(case when nr > 0 and np = 0 then ''/admin#/pr'' else ''/admin#/today'' end)');
    execute v;
  end if;  -- already patched (0 left) => nothing to do
end $$;

create or replace function public._push_admin_url(p_kind text)
returns text language sql immutable set search_path to 'public' as $$
  select '/admin' || case p_kind
    when 'pr_order' then '#/pr' when 'pr_payment' then '#/pr'
    when 'payment_submitted' then '#/payments'
    when 'application_submitted' then '#/companies' when 'delete_request' then '#/companies' when 'valuation_request' then '#/valuations'
    when 'investor_interest' then '#/interests' when 'investment_proposed' then '#/deals' when 'investment_confirmed' then '#/deals'
    when 'new_member' then '#/users' when 'account_deleted' then '#/deletions'
    when 'new_subscriber' then '#/subscribers'
    when 'new_review' then '#/reviews' when 'new_comment' then '#/reviews' when 'post_comment' then '#/reviews'
    when 'chat_report' then '#/company-messages' when 'chat_new' then '#/company-messages'
    when 'help_new' then '#/help' when 'comp_submitted' then '#/comp'
    when 'app_installed' then '#/dashboard' when 'pr_cancelled' then '#/pr' when 'sub_cancelled' then '#/subs' when 'investment_cancelled' then '#/deals'
    when 'mail_limit' then '#/mail' when 'mail_stuck' then '#/mail' when 'mail_key_expiry' then '#/mail'
    else '' end $$;
revoke all on function public._push_admin_url(text) from public, anon, authenticated;
