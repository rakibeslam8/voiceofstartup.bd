-- update-122: PR orders and PR subscriptions accept Turkish mobile numbers next to Bangladesh ones.
-- Contact phone only. Payment sender numbers (bKash/Nagad wallets) stay Bangladesh-only.
-- Accepted: Bangladesh 01XXXXXXXXX / +8801XXXXXXXXX, Turkey +90 5XX XXX XX XX / 05XX... / 5XX... / 0090 5XX...
-- (spaces, dashes and brackets are ignored). Turkish numbers are saved as +90XXXXXXXXXX; Bangladesh numbers as before (01XXXXXXXXX).

create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn);
  d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;

do $$
declare f regprocedure;
begin
  foreach f in array array['public.pr_submit_order(jsonb)'::regprocedure, 'public._sub_brief(jsonb,boolean)'::regprocedure] loop
    perform pg_temp._patch(f, $q$coalesce(brief ->> 'phone', ''), '[\s-]'$q$, $q$coalesce(brief ->> 'phone', ''), '[\s()-]'$q$);
    perform pg_temp._patch(f,
      $q$if ph !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number (01XXXXXXXXX)'; end if;$q$,
      $q$if ph !~ '^(\+?88)?01[3-9][0-9]{8}$' and ph !~ '^(\+?90|0090)?0?5[0-9]{9}$' then raise exception 'Enter a valid mobile number (Bangladesh 01XXXXXXXXX or Turkey +90 5XX XXX XX XX)'; end if;$q$);
    perform pg_temp._patch(f,
      $q$jsonb_build_object('phone', regexp_replace(ph, '^\+?88', ''), 'email', em)$q$,
      $q$jsonb_build_object('phone', case when ph ~ '^(\+?88)?01[3-9][0-9]{8}$' then regexp_replace(ph, '^\+?88', '') else '+90' || right(ph, 10) end, 'email', em)$q$);
  end loop;
end $$;
