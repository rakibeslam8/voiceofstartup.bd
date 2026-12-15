-- update-86: the weekly encrypted backup must also carry the PR subscription tables (plans, subscribers, monthly payments).
-- Only the allow-list inside the closed helper _backup_table changes (create or replace keeps its existing grants: none for browser roles).
create or replace function public._backup_table(t text, off integer, lim integer) returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare ok text[] := array['posts','post_comments','post_likes','companies','company_private','company_financials','company_valuations','company_investments','company_interests','company_reviews','company_comments','company_documents','company_admin_notes','company_delete_requests','valuation_requests','listing_payments','pr_services','pr_campaigns','pr_coupons','pr_slot_groups','pr_blackouts','pr_bookings','pr_orders','pr_order_private','pr_order_drafts','pr_plans','pr_subscriptions','pr_sub_periods','profiles','subscribers','campaigns','campaign_sends','ads','admin_charges','site_settings','admin_crm','admin_crm_notes','admin_team','admin_audit_log','account_deletions','stats_daily','user_activity_daily','social_accounts','social_posts','social_targets','social_log',
    'site_visits','site_visitors','post_views','stats_daily_dim','company_view_days','company_view_stats','app_events','notifications','notif_state','push_subscriptions','push_outbox','admin_meta','admin_field_defs',
    'news_sources','news_inbox','news_run','push_slot_state','translate_runs',
    'comp_batches','comp_form_fields','comp_criteria','comp_applications','comp_app_notes','comp_app_perks','comp_votes','comp_scores','comp_events','comp_certificates','comp_mail_outbox','help_threads','help_messages','help_faq'];
  r jsonb;
begin
  if not (t = any (ok)) or to_regclass('public.' || t) is null then raise exception 'table not allowed'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I order by 1 offset %s limit %s) x', t, greatest(off, 0), least(greatest(lim, 1), 2000)) into r;
  return r;
end $function$;
