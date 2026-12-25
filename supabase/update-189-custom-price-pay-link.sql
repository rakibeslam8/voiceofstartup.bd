-- update-189 (25 Dec 2026): the "Your custom plan price is ready" bell notice and e-mail button now open the payment page of that quote directly
-- (#custompay/<request id>) instead of the general My subscription page. Text-replace patches with marker checks; no new objects, no new grants.
do $upd$
declare d text;
begin
  d := pg_get_functiondef('public.admin_custom_quote(uuid,jsonb)'::regprocedure);
  if position('/pr#custompay/' in d) = 0 then
    if position('''/pr#subs'', jsonb_build_object(''custom'', c.id)' in d) = 0 then raise exception 'marker missing: admin_custom_quote'; end if;
    d := replace(d, '''/pr#subs'', jsonb_build_object(''custom'', c.id)', '''/pr#custompay/'' || c.id::text, jsonb_build_object(''custom'', c.id)');
    execute d;
  end if;

  d := pg_get_functiondef('public._mail_custom_status(text,text,text,text,text)'::regprocedure);
  if position('Use the button below to see everything' in d) = 0 then
    if position('Open My subscription to see everything in your plan' in d) = 0 or position('‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যানের সবকিছু দেখুন' in d) = 0 then raise exception 'marker missing: _mail_custom_status'; end if;
    d := replace(d, 'Open My subscription to see everything in your plan', 'Use the button below to see everything in your plan');
    d := replace(d, '‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যানের সবকিছু দেখুন', 'নিচের বাটনে ক্লিক করে প্ল্যানের সবকিছু দেখুন');
    execute d;
  end if;
end $upd$;
