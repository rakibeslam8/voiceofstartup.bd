-- update-187: subscription mails also say "submit your order" (owner 25 Dec 2026 12:47).
-- Active mail: "...to book your items, choose your publish dates and submit your order."
-- Set-up / default text: "...to see your plan and dates, book your items and submit your order."
-- Same replace-in-live-function method as update-186 (EN + BN).
do $upd$
declare d text; d2 text; n int := 0; r text[];
  pairs text[][] := array[
    array['Open My subscription at any time to book your items and choose your publish dates. ', 'Open My subscription at any time to book your items, choose your publish dates and submit your order. '],
    array['যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে আইটেম বুক করুন ও প্রকাশের তারিখ বেছে নিন। ', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে আইটেম বুক করুন, প্রকাশের তারিখ বেছে নিন ও অর্ডার সাবমিট করুন। '],
    array['Open My subscription at any time to see your plan and dates and to book your items. ', 'Open My subscription at any time to see your plan and dates, book your items and submit your order. '],
    array['যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে এবং আইটেম বুক করতে পারবেন। ', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে, আইটেম বুক করতে এবং অর্ডার সাবমিট করতে পারবেন। ']
  ];
begin
  d := pg_get_functiondef('public._mail_sub_status(text,text,text,text,text)'::regprocedure);
  foreach r slice 1 in array pairs loop
    if position(r[1] in d) > 0 then d := replace(d, r[1], r[2]); n := n + 1; end if;
  end loop;
  execute d;
  d2 := pg_get_functiondef('public._mail_default(text)'::regprocedure);
  d2 := replace(d2, 'You can open My subscription at any time to see your plan and dates and to book your items.', 'You can open My subscription at any time to see your plan and dates, book your items and submit your order.');
  d2 := replace(d2, 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে এবং আইটেম বুক করতে পারবেন।', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে, আইটেম বুক করতে এবং অর্ডার সাবমিট করতে পারবেন।');
  execute d2;
  raise notice 'replaced % phrases in _mail_sub_status', n;
end $upd$;
