-- update-123: phone numbers from every country (the site shows a country picker, Bangladesh first).
-- Saved forms: Bangladesh -> 01XXXXXXXXX (as before);  any other country -> +<country code><number>, no spaces.
-- _phone_norm() is the one rule used by the database (the site repeats it in js/phone.js).
-- Contact phones only: payment sender numbers (bKash/Nagad wallets) stay Bangladesh-only.

create or replace function public._phone_norm(p text) returns text
language plpgsql immutable set search_path = public as $$
declare s text;
begin
  if p is null then return null; end if;
  s := translate(p, '০১২৩৪৫৬৭৮৯', '0123456789');
  s := regexp_replace(s, '[\s().-]', '', 'g');
  if s = '' then return null; end if;
  if s ~ '^(\+?88)?01[3-9][0-9]{8}$' then return regexp_replace(s, '^\+?88', ''); end if;          -- Bangladesh mobile
  if s ~ '^(\+?90|0090)?0?5[0-9]{9}$' then return '+90' || right(s, 10); end if;                   -- Turkey mobile
  if s ~ '^00[1-9]' then s := '+' || substr(s, 3); end if;
  if s !~ '^\+[1-9][0-9]{6,14}$' then return null; end if;                                         -- international format, up to 15 digits
  if s ~ '^\+(880|90)' then return null; end if;                                                   -- Bangladesh / Turkey only in the strict forms above
  if s ~ '^\+1' and s !~ '^\+1[0-9]{10}$' then return null; end if;                                -- USA, Canada, Caribbean: 10 digits
  if s ~ '^\+91' and s !~ '^\+91[0-9]{10}$' then return null; end if;                              -- India: 10 digits
  return s;
end $$;
revoke all on function public._phone_norm(text) from public, anon, authenticated;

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
  -- PR orders + PR subscriptions (replaces the Bangladesh + Turkey check of update-122)
  foreach f in array array['public.pr_submit_order(jsonb)'::regprocedure, 'public._sub_brief(jsonb,boolean)'::regprocedure] loop
    perform pg_temp._patch(f,
      $q$if ph !~ '^(\+?88)?01[3-9][0-9]{8}$' and ph !~ '^(\+?90|0090)?0?5[0-9]{9}$' then raise exception 'Enter a valid mobile number (Bangladesh 01XXXXXXXXX or Turkey +90 5XX XXX XX XX)'; end if;$q$,
      $q$if public._phone_norm(ph) is null then raise exception 'Enter a valid phone number (choose the country, then the number)'; end if;$q$);
    perform pg_temp._patch(f,
      $q$jsonb_build_object('phone', case when ph ~ '^(\+?88)?01[3-9][0-9]{8}$' then regexp_replace(ph, '^\+?88', '') else '+90' || right(ph, 10) end, 'email', em)$q$,
      $q$jsonb_build_object('phone', public._phone_norm(ph), 'email', em)$q$);
  end loop;
  -- competition application: "phone" form field
  perform pg_temp._patch('public._comp_val(jsonb,text,jsonb,integer,text)'::regprocedure,
    E'elsif ftype = ''phone'' then\n    s := regexp_replace(s, ''[\\s-]'', '''', ''g'');\n    if s !~ ''^(\\+?88)?01[3-9][0-9]{8}$'' then raise exception ''Check "%": enter a Bangladesh mobile number (01XXXXXXXXX)'', lbl; end if;\n    s := regexp_replace(s, ''^\\+?88'', '''');',
    E'elsif ftype = ''phone'' then\n    s := public._phone_norm(s);\n    if s is null then raise exception ''Check "%": enter a valid phone number (choose the country first)'', lbl; end if;');
  -- member profile
  perform pg_temp._patch('public.update_my_profile(jsonb)'::regprocedure,
    $q$if ph is not null and ph !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter a valid Bangladesh mobile number (01XXXXXXXXX)'; end if;$q$,
    $q$if ph is not null then ph := public._phone_norm(ph); if ph is null then raise exception 'Enter a valid phone number (choose the country, then the number)'; end if; end if;$q$);
  perform pg_temp._patch('public.ensure_profile()'::regprocedure,
    $q$case when ph ~ '^(\+?88)?01[3-9][0-9]{8}$' then ph end,$q$,
    $q$public._phone_norm(ph),$q$);
  -- investor "express interest"
  perform pg_temp._patch('public.express_interest(uuid,text,numeric,numeric,text,boolean,text)'::regprocedure,
    $q$if ph is not null and ph !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter a valid mobile number or leave it empty'; end if;$q$,
    $q$if ph is not null then ph := public._phone_norm(ph); if ph is null then raise exception 'Enter a valid mobile number or leave it empty'; end if; end if;$q$);
  -- help desk contact (e-mail or phone)
  foreach f in array array['public.help_ask(text,text,text,text,uuid,boolean,text,text)'::regprocedure, 'public.help_contact(text,text,text,text)'::regprocedure] loop
    perform pg_temp._patch(f,
      $q$elsif ct ~ '^(\+?88)?01[3-9][0-9]{8}$' then ct := regexp_replace(ct, '^\+?88', '');$q$,
      $q$elsif public._phone_norm(ct) is not null then ct := public._phone_norm(ct);$q$);
    perform pg_temp._patch(f,
      $q$else raise exception 'Enter a valid email or mobile number (01XXXXXXXXX)'; end if;$q$,
      $q$else raise exception 'Enter a valid email or phone number (for a phone: +country code, then the number)'; end if;$q$);
  end loop;
end $$;
