-- update-170 (24 Dec 2026): mail must not turn "failed" just because the mail provider (Brevo) is down.
-- Owner: "after they finish, our system needs to work perfectly like it was".
--
-- Before: comp-mail and help-mail retry a mail once a minute; after 6 tries with a provider error (5xx / 429) they set it to "failed",
-- and it then waits for a manual "Send again" in the Mail center. A Brevo outage of 6+ minutes therefore left mails failed.
-- Now: a row that comes back from "sending" with a provider error (brevo/resend 5xx or 429) and is less than 24 hours old stays "queued"
-- and is retried by the normal every-minute worker, so it goes out by itself when the provider is back. After 24 hours the old behaviour applies.
-- Other errors (for example 400 = bad address) still become "failed" at once, exactly as before.
-- No edge function change: this is a BEFORE UPDATE trigger on the two mail queues. The newsletter already keeps waiting (it never marks a person failed on a 5xx).

create or replace function public.trg_mail_keep_waiting() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.status = 'sending' and new.status = 'failed'
     and new.error ~ '^(brevo|resend) (5[0-9][0-9]|429)([^0-9]|$)'
     and old.created_at > now() - interval '24 hours' then
    new.status := 'queued';
  end if;
  return new;
end $$;
revoke all on function public.trg_mail_keep_waiting() from public, anon, authenticated;

create or replace trigger trg_mail_keep_waiting before update on public.comp_mail_outbox
  for each row when (old.status = 'sending' and new.status = 'failed') execute function public.trg_mail_keep_waiting();
create or replace trigger trg_mail_keep_waiting before update on public.help_mail_outbox
  for each row when (old.status = 'sending' and new.status = 'failed') execute function public.trg_mail_keep_waiting();
