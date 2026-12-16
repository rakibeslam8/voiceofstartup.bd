-- update-126: admin_mail_status also returns the all-time number of e-mails sent (owner request 16 Dec 2026):
-- sent_total_comp (member + admin-alert mail), sent_total_help, sent_total_nl (newsletter), sent_first_at.
-- Shown in Admin > Mail center and Admin > Today ("Sent overall").
create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn);
  d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;

select pg_temp._patch('public.admin_mail_status()'::regprocedure,
  $q$'waiting_total', w, 'eta_minutes', eta);$q$,
  $q$'waiting_total', w, 'eta_minutes', eta,
    'sent_total_comp', (select count(*) from public.comp_mail_outbox where status = 'sent'),
    'sent_total_help', (select count(*) from public.help_mail_outbox where status = 'sent'),
    'sent_total_nl', (select count(*) from public.campaign_sends where status = 'sent'),
    'sent_first_at', (select min(t) from (select min(sent_at) t from public.comp_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.help_mail_outbox where status = 'sent'
        union all select min(sent_at) from public.campaign_sends where status = 'sent') x));$q$);
