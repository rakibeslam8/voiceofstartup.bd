-- update-141: a blank line between a link and the admin's note in buyer notices / e-mails
-- Found 23 Dec 2026 (owner screenshot of "Everything sent to this person"): when an order was set to Delivered, the notice body was
--   "Your published link: <url>" + ONE line break + "<admin note>", so the note touched the link in the e-mail and the bell.
-- Same pattern for "Your company page: <url>" + note when a company is published, and for the startup name + note of a delivered winner perk.
-- All three now use a blank line (two line breaks).
-- Old notices and e-mails already sent are not touched or resent.
do $do$
declare d text; n int;
begin
  d := pg_get_functiondef('public.admin_pr_set_order(uuid,jsonb)'::regprocedure);
  n := (length(d) - length(replace(d, $$|| E'\n' else ''$$, ''))) / length($$|| E'\n' else ''$$);
  if n <> 2 then raise exception 'admin_pr_set_order: expected 2 places, found %', n; end if;
  execute replace(d, $$|| E'\n' else ''$$, $$|| E'\n\n' else ''$$);

  d := pg_get_functiondef('public.admin_set_company_status(uuid,text,text)'::regprocedure);
  n := (length(d) - length(replace(d, $$|| E'\n' else ''$$, ''))) / length($$|| E'\n' else ''$$);
  if n <> 2 then raise exception 'admin_set_company_status: expected 2 places, found %', n; end if;
  execute replace(d, $$|| E'\n' else ''$$, $$|| E'\n\n' else ''$$);

  d := pg_get_functiondef('public.admin_comp_set_perk(uuid,text,boolean,text)'::regprocedure);
  n := (length(d) - length(replace(d, $$then E'\n' || pnote$$, ''))) / length($$then E'\n' || pnote$$);
  if n <> 2 then raise exception 'admin_comp_set_perk: expected 2 places, found %', n; end if;
  execute replace(d, $$then E'\n' || pnote$$, $$then E'\n\n' || pnote$$);
end $do$;
