-- update-186: the subscription mails no longer tell a member to "follow your payments" / "see ... payments" (owner 25 Dec 2026 12:45):
-- a subscriber has nothing to pay when booking items; they only book items and send orders, so the sentence was not right.
-- New wording: "book your items and choose your publish dates" (active), "see your plan and dates and book your items" (set up by the team / default text).
-- Payment-related mails (payment received, payment not accepted) keep talking about payment, because there it is true.
do $upd$
declare d text; d2 text; n int := 0;
  r text[];
  pairs text[][] := array[
    array['Open My subscription at any time to book your items, choose your publish dates and follow your payments. ', 'Open My subscription at any time to book your items and choose your publish dates. '],
    array['যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে আইটেম বুক করুন, প্রকাশের তারিখ বেছে নিন ও পেমেন্ট দেখুন। ', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে আইটেম বুক করুন ও প্রকাশের তারিখ বেছে নিন। '],
    array['Open My subscription at any time to see your plan, dates and payments. ', 'Open My subscription at any time to see your plan and dates and to book your items. '],
    array['যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান, তারিখ ও পেমেন্ট দেখতে পারবেন। ', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে এবং আইটেম বুক করতে পারবেন। ']
  ];
begin
  d := pg_get_functiondef('public._mail_sub_status(text,text,text,text,text)'::regprocedure);
  foreach r slice 1 in array pairs loop
    if position(r[1] in d) > 0 then d := replace(d, r[1], r[2]); n := n + 1; end if;
  end loop;
  execute d;
  d2 := pg_get_functiondef('public._mail_default(text)'::regprocedure);
  d2 := replace(d2, 'You can open My subscription at any time to see your plan, dates and payments.', 'You can open My subscription at any time to see your plan and dates and to book your items.');
  d2 := replace(d2, 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান, তারিখ ও পেমেন্ট দেখতে পারবেন।', 'যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান ও তারিখ দেখতে এবং আইটেম বুক করতে পারবেন।');
  execute d2;
  raise notice 'replaced % phrases in _mail_sub_status', n;
end $upd$;
