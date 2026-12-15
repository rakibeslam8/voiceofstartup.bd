-- update-103: close the last gaps so every member-facing notice is also e-mailed.
--  * kind 'pr_order' sent TO A MEMBER (subscription created / month added by the owner: "Your subscription is active", "renewed", ...) was not e-mailed -> now mailed as a subscription notice.
--  * kind 'chat_message' (a company owner / member gets a message or reply; already one notice per unread streak) -> mailed as company/account mail.
--  * kind 'valuation_request' ("Update request sent" receipt) -> mailed as company/account mail.
-- They also appear in Admin -> Mail center -> Edit e-mails (switch + wording).

create or replace function public._user_mail_cat(k text) returns text language sql immutable set search_path = public as $$
  select case
    when k = 'welcome' then 'welcome'
    when k in ('pr_received','pr_payment_sent','pr_status','pr_paid','pr_pay_rejected','pr_quote') then 'orders'
    when k in ('application_submitted','company_in_review','company_changes_requested','company_published','company_rejected','company_removed','company_restored','company_transferred',
               'payment_received','payment_verified','payment_rejected','valuation_approved','valuation_rejected','valuation_request','delete_request_sent','delete_approved','delete_rejected',
               'investor_interest','investment_proposed','investment_confirmed','investment_verified','investment_cancelled','invest_toggle','chat_message') then 'company'
    else null end $$;
revoke all on function public._user_mail_cat(text) from public, anon, authenticated;

do $$
declare d text; d2 text;
begin
  -- the trigger: a member-facing 'pr_order' notice is a subscription notice
  select pg_get_functiondef('public.trg_comp_mail_enqueue()'::regprocedure) into d;
  if position('''pr_order''' in d) = 0 then
    d2 := replace(d, 'elsif new.kind = ''sub_notice'' then k := ''sub'';', 'elsif new.kind in (''sub_notice'', ''pr_order'') then k := ''sub'';');
    if d2 = d then raise exception 'trigger text changed - patch not applied'; end if;
    execute d2;
  end if;
  -- the list shown in Mail center -> Edit e-mails
  select pg_get_functiondef('public._mail_kind_defs()'::regprocedure) into d;
  if position('''chat_message''' in d) = 0 then
    d2 := replace(d, '(''sub_notice'', ''Monthly subscription notice'', ''subscription''),',
      '(''sub_notice'', ''Monthly subscription notice'', ''subscription''), (''pr_order'', ''Subscription started / renewed (by the owner)'', ''subscription''),');
    d2 := replace(d2, '(''invest_toggle'', ''Investment status changed'', ''company'')',
      '(''invest_toggle'', ''Investment status changed'', ''company''), (''valuation_request'', ''Valuation update request received'', ''company''), (''chat_message'', ''New message about your company'', ''company'')');
    if d2 = d then raise exception 'defs text changed - patch not applied'; end if;
    execute d2;
  end if;
end $$;
revoke all on function public.trg_comp_mail_enqueue() from public, anon, authenticated;
revoke all on function public._mail_kind_defs() from public, anon, authenticated;
