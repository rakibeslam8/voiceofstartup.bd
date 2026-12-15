-- update-98: one small owner-only read for Admin -> Today: what is waiting in the mail queues, how far the newsletter is,
-- and how many e-mails went out in the last 24 hours (all senders together).
create or replace function public.admin_mail_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'sent_24h',     public.mail_sent_24h(),
    'comp_queued',  (select count(*) from public.comp_mail_outbox where status in ('queued','sending')),
    'comp_failed',  (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'help_queued',  (select count(*) from public.help_mail_outbox where status in ('queued','sending')),
    'help_failed',  (select count(*) from public.help_mail_outbox where status = 'failed'),
    'nl_active',    (select count(*) from public.campaigns where status in ('sending','paused')),
    'nl_sent',      (select coalesce(sum(sent),0) from public.campaigns where status in ('sending','paused')),
    'nl_total',     (select coalesce(sum(total),0) from public.campaigns where status in ('sending','paused')),
    'nl_failed',    (select coalesce(sum(failed),0) from public.campaigns where status in ('sending','paused'))
  );
end $$;
revoke all on function public.admin_mail_status() from public, anon;
grant execute on function public.admin_mail_status() to authenticated;
