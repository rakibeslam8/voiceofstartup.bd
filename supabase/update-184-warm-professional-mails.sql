-- update-184: every automatic e-mail warm, respectful and professional (owner 25 Dec 2026 12:18, after seeing the cold subscription mail:
-- "This is a notice about your VOSB monthly subscription ... Notice: Pro · SUB-...").
-- 1) Subscription e-mails: one warm, specific text per situation (active / payment received / payment not accepted / ends soon / ended / renewed / set up by the team),
--    English and Bangla, with the plan, dates and number in a clearly labelled "Your subscription" part. New closed helper _mail_sub_status, used by _mail_compose.
-- 2) The thin or cold written texts of 19 other kinds were rewritten (thanks, a next step, where to get help): order paid / status, company in review / removed / restored / transferred,
--    listing payment confirmed, valuation approved, delete approved, investment proposed / verified / cancelled / status, new company message, comment reply, subscription default texts.
--    Welcome, competition, reminders, applications, rejections, invoices, admin alerts were already warm and are NOT changed.
-- Owner-edited texts in Mail center still win. No mail is sent or re-sent by this update (no backfill).

-- 1) Closed helper: one warm text per subscription situation, used by _mail_compose (step 3).
-- One warm, specific e-mail for each subscription situation. Returns nothing for an unknown title (then the written default of the kind is used).
create or replace function public._mail_sub_status(p_title text, p_body_en text, p_body_bn text, p_nm text, p_nb text)
 returns table(se text, sb text, be text, bb text)
 language plpgsql immutable set search_path to 'public'
as $function$
declare t text := btrim(coalesce(p_title, '')); bo text := btrim(coalesce(p_body_en, '')); bn text := btrim(coalesce(nullif(btrim(coalesce(p_body_bn, '')), ''), p_body_en, ''));
  ne text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there'); nb text := coalesce(nullif(btrim(coalesce(p_nb, '')), ''), 'বন্ধু');
  sno text := substring(t || ' ' || bo from '(SUB-[0-9]+-[0-9]+)');
  plan_en text; plan_bn text; dt text := substring(bo from '([0-9]{1,2} [A-Za-z]{3} [0-9]{4})');
  gr_e text; gr_b text; sg_e text := E'\n\nWarm regards,\nVoice of Startup Bangladesh team'; sg_b text := E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম';
  help_e text := 'If you need anything, our team is just a message away in the help chat.'; help_b text := 'কিছু লাগলে হেল্প চ্যাটে আমরা আছি।';
  reason text;
begin
  gr_e := 'Hello ' || ne || E',\n\n'; gr_b := 'প্রিয় ' || nb || E',\n\n';
  plan_en := nullif(btrim(coalesce(substring(bo from '^(.*?)(?: ·| ends on| ended on)'), '')), '');
  plan_bn := nullif(btrim(coalesce(substring(bn from '^(.*?)(?: ·| —)'), '')), '');
  if lower(t) = 'your subscription is active' then
    se := 'Your subscription is active — welcome aboard'; sb := 'আপনার সাবস্ক্রিপশন চালু হয়েছে — স্বাগতম';
    be := gr_e || 'Thank you for choosing Voice of Startup Bangladesh — we are delighted to have you with us. Your ' || coalesce(plan_en || ' ', '') || E'subscription is now active, and everything in your plan is ready for you to use.'
       || case when bo <> '' then E'\n\nYour subscription:\n' || bo else '' end
       || E'\n\nOpen My subscription at any time to book your items, choose your publish dates and follow your payments. ' || help_e || sg_e;
    bb := gr_b || 'VOSB বেছে নেওয়ার জন্য ধন্যবাদ — আপনাকে পেয়ে আমরা আনন্দিত। আপনার ' || coalesce(plan_bn || ' ', '') || E'সাবস্ক্রিপশন এখন চালু, আপনার প্ল্যানের সবকিছু ব্যবহারের জন্য প্রস্তুত।'
       || case when bn <> '' then E'\n\nআপনার সাবস্ক্রিপশন:\n' || bn else '' end
       || E'\n\nযেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে আইটেম বুক করুন, প্রকাশের তারিখ বেছে নিন ও পেমেন্ট দেখুন। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) like 'payment received:%' then
    se := 'Thank you — we received your subscription payment details' || coalesce(' · ' || sno, ''); sb := 'ধন্যবাদ — আপনার সাবস্ক্রিপশন পেমেন্টের তথ্য পেয়েছি' || coalesce(' · ' || sno, '');
    be := gr_e || E'Thank you. We have received your payment details for your monthly subscription' || coalesce(' (' || sno || ')', '') || E'.\n\nOur team is now checking the payment, and we will confirm it by e-mail shortly. Your month starts right after the confirmation, and your invoice follows once our team has verified the payment.\n\nNo further action is needed from you right now. ' || help_e || sg_e;
    bb := gr_b || E'ধন্যবাদ। আপনার মাসিক সাবস্ক্রিপশনের পেমেন্টের তথ্য' || coalesce(' (' || sno || ')', '') || E' আমরা পেয়েছি।\n\nআমাদের টিম এখন পেমেন্টটি যাচাই করছে এবং শিগগিরই ই-মেইলে নিশ্চিত করবে। নিশ্চিত হওয়ার পরই আপনার মাস শুরু হবে, আর টিম যাচাই করার পর ইনভয়েস পাঠানো হবে।\n\nএখন আপনাকে আর কিছু করতে হবে না। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) = 'subscription payment not accepted' then
    reason := nullif(btrim(regexp_replace(bo, '\s*·\s*SUB-[0-9]+-[0-9]+\s*$', '')), '');
    se := 'We could not verify your subscription payment' || coalesce(' · ' || sno, ''); sb := 'আপনার সাবস্ক্রিপশনের পেমেন্ট যাচাই করা যায়নি' || coalesce(' · ' || sno, '');
    be := gr_e || E'Thank you for your payment. Unfortunately, we were not able to verify it this time' || coalesce(' (' || sno || ')', '') || E', and we are sorry for the inconvenience.'
       || case when reason is not null then E'\n\nNote from our team:\n' || reason else '' end
       || E'\n\nPlease open My subscription and send the correct payment details again (the sender number and the TrxID from your bKash, Nagad or Rocket message). If you already paid, or you think this is a mistake, please write to us in the help chat and we will check it with you.' || sg_e;
    bb := gr_b || E'আপনার পেমেন্টের জন্য ধন্যবাদ। দুঃখিত, এবার আমরা পেমেন্টটি যাচাই করতে পারিনি' || coalesce(' (' || sno || ')', '') || E'। অসুবিধার জন্য আমরা আন্তরিকভাবে দুঃখিত।'
       || case when nullif(btrim(regexp_replace(bn, '\s*·\s*SUB-[0-9]+-[0-9]+\s*$', '')), '') is not null then E'\n\nআমাদের টিমের নোট:\n' || btrim(regexp_replace(bn, '\s*·\s*SUB-[0-9]+-[0-9]+\s*$', '')) else '' end
       || E'\n\nঅনুগ্রহ করে ‘আমার সাবস্ক্রিপশন’ খুলে সঠিক পেমেন্টের তথ্য (বিকাশ/নগদ/রকেটের বার্তা থেকে প্রেরকের নম্বর ও TrxID) আবার পাঠান। আপনি পেমেন্ট করে থাকলে বা ভুল হয়েছে মনে করলে হেল্প চ্যাটে লিখুন — আমরা আপনার সঙ্গে দেখব।' || sg_b;
    return next; return;
  elsif lower(t) = 'your subscription ends soon' then
    se := 'Your subscription ends soon' || coalesce(' — ' || dt, ''); sb := 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হচ্ছে' || coalesce(' — ' || dt, '');
    be := gr_e || E'A friendly reminder: your ' || coalesce(plan_en || ' ', '') || E'subscription ends' || coalesce(' on ' || dt, ' soon') || E'.\n\nThank you for being with us. If you renew before it ends, you keep your items and your price, and your promotion continues without a break.\n\nYou can renew from My subscription in a minute. ' || help_e || sg_e;
    bb := gr_b || E'একটি বন্ধুত্বপূর্ণ মনে করিয়ে দেওয়া: আপনার ' || coalesce(plan_bn || ' ', '') || E'সাবস্ক্রিপশনের মেয়াদ' || coalesce(' ' || dt || ' তারিখে', ' শিগগিরই') || E' শেষ হচ্ছে।\n\nআমাদের সঙ্গে থাকার জন্য ধন্যবাদ। মেয়াদ শেষের আগে নবায়ন করলে আপনার আইটেম ও দাম ধরে রাখা যাবে এবং আপনার প্রচার বিরতিহীন চলবে।\n\n‘আমার সাবস্ক্রিপশন’ থেকে এক মিনিটেই নবায়ন করতে পারবেন। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) = 'your subscription has ended' then
    se := 'Your subscription has ended — thank you'; sb := 'আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে — ধন্যবাদ';
    be := gr_e || E'Your ' || coalesce(plan_en || ' ', '') || E'subscription' || coalesce(' ended on ' || dt, ' has ended') || E'. Thank you for being with Voice of Startup Bangladesh — it has been a pleasure to work with you.\n\nWhenever you are ready, you can start a new period from My subscription, and we will be glad to welcome you back. ' || help_e || sg_e;
    bb := gr_b || E'আপনার ' || coalesce(plan_bn || ' ', '') || E'সাবস্ক্রিপশনের মেয়াদ' || coalesce(' ' || dt || ' তারিখে', '') || E' শেষ হয়েছে। Voice of Startup Bangladesh-এর সঙ্গে থাকার জন্য ধন্যবাদ — আপনার সঙ্গে কাজ করা আমাদের জন্য আনন্দের ছিল।\n\nযখন প্রস্তুত হবেন, ‘আমার সাবস্ক্রিপশন’ থেকে নতুন মেয়াদ শুরু করতে পারবেন; আপনাকে আবার স্বাগত জানাতে পারলে আমরা খুশি হব। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) = 'subscription renewed' then
    se := 'Thank you — your subscription is renewed' || coalesce(' · ' || sno, ''); sb := 'ধন্যবাদ — আপনার সাবস্ক্রিপশন নবায়ন হয়েছে' || coalesce(' · ' || sno, '');
    be := gr_e || E'Thank you for renewing your subscription — your trust means a great deal to us. A new month has been added to your ' || coalesce(plan_en || ' ', '') || E'plan.'
       || case when bo <> '' then E'\n\nYour subscription:\n' || bo else '' end
       || E'\n\nOpen My subscription to see your new dates and book your items. ' || help_e || sg_e;
    bb := gr_b || E'সাবস্ক্রিপশন নবায়ন করার জন্য ধন্যবাদ — আপনার আস্থা আমাদের কাছে অনেক মূল্যবান। আপনার ' || coalesce(plan_bn || ' ', '') || E'প্ল্যানে একটি নতুন মাস যোগ হয়েছে।'
       || case when bn <> '' then E'\n\nআপনার সাবস্ক্রিপশন:\n' || bn else '' end
       || E'\n\n‘আমার সাবস্ক্রিপশন’ খুলে নতুন তারিখ দেখুন ও আইটেম বুক করুন। ' || help_b || sg_b;
    return next; return;
  elsif lower(t) = 'your subscription has been set up' then
    se := 'Your subscription is ready — welcome aboard'; sb := 'আপনার সাবস্ক্রিপশন প্রস্তুত — স্বাগতম';
    be := gr_e || E'Thank you for choosing Voice of Startup Bangladesh. Our team has set up a monthly subscription for you, and we are glad to have you with us.'
       || case when bo <> '' then E'\n\nYour subscription:\n' || bo else '' end
       || E'\n\nOpen My subscription at any time to see your plan, dates and payments. ' || help_e || sg_e;
    bb := gr_b || E'VOSB বেছে নেওয়ার জন্য ধন্যবাদ। আমাদের টিম আপনার জন্য একটি মাসিক সাবস্ক্রিপশন চালু করেছে — আপনাকে পেয়ে আমরা আনন্দিত।'
       || case when bn <> '' then E'\n\nআপনার সাবস্ক্রিপশন:\n' || bn else '' end
       || E'\n\nযেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান, তারিখ ও পেমেন্ট দেখতে পারবেন। ' || help_b || sg_b;
    return next; return;
  end if;
  return;
end $function$;
revoke all on function public._mail_sub_status(text, text, text, text, text) from public, anon, authenticated;

-- 2) Rewrite the written text of the kinds below inside the live _mail_default (same function, only these rows change; everything else, incl. owner-editable structure, stays).
do $upd$
declare d text; r record; pat text; n int := 0;
begin
  d := pg_get_functiondef('public._mail_default(text)'::regprocedure);
  for r in select * from (values
    ($t$pr_paid$t$, $t$Thank you — your payment is confirmed, and your order is now in good hands.

Our team has started working on it, and we will keep you updated at every important step. You can follow everything in My orders at any time.$t$, $t$ধন্যবাদ — আপনার পেমেন্ট নিশ্চিত হয়েছে এবং আপনার অর্ডার এখন আমাদের হাতে নিরাপদ।

আমাদের টিম কাজ শুরু করেছে, প্রতিটি গুরুত্বপূর্ণ ধাপে আমরা আপনাকে জানাব। যেকোনো সময় ‘আমার অর্ডার’-এ সবকিছু দেখতে পারবেন।$t$, null, null),
    ($t$pr_status$t$, $t$Here is an update on your order. Thank you for your patience, and for trusting Voice of Startup Bangladesh.

You can see the full status at any time in My orders.$t$, $t$আপনার অর্ডার নিয়ে একটি আপডেট জানাচ্ছি। আপনার ধৈর্য ও VOSB-এর ওপর আস্থার জন্য ধন্যবাদ।

যেকোনো সময় ‘আমার অর্ডার’-এ পূর্ণ অবস্থা দেখতে পারবেন।$t$, null, null),
    ($t$sub_notice$t$, $t$Thank you for being part of Voice of Startup Bangladesh. Here is an update about your monthly subscription.

You can open My subscription at any time to see your plan, dates and payments. If you need anything, our team is just a message away in the help chat.$t$, $t$VOSB-এর সঙ্গে থাকার জন্য ধন্যবাদ। আপনার মাসিক সাবস্ক্রিপশন নিয়ে একটি আপডেট জানাচ্ছি।

যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান, তারিখ ও পেমেন্ট দেখতে পারবেন। কিছু লাগলে হেল্প চ্যাটে আমরা আছি।$t$, $t$Your subscription$t$, $t$আপনার সাবস্ক্রিপশন$t$),
    ($t$pr_order$t$, $t$Thank you for choosing Voice of Startup Bangladesh. Our team has set up a monthly subscription for you, and we are glad to have you with us.

You can open My subscription at any time to see your plan, dates and payments. If you need anything, our team is just a message away in the help chat.$t$, $t$VOSB বেছে নেওয়ার জন্য ধন্যবাদ। আমাদের টিম আপনার জন্য একটি মাসিক সাবস্ক্রিপশন চালু করেছে — আপনাকে পেয়ে আমরা আনন্দিত।

যেকোনো সময় ‘আমার সাবস্ক্রিপশন’ খুলে প্ল্যান, তারিখ ও পেমেন্ট দেখতে পারবেন। কিছু লাগলে হেল্প চ্যাটে আমরা আছি।$t$, $t$Your subscription$t$, $t$আপনার সাবস্ক্রিপশন$t$),
    ($t$company_in_review$t$, $t$Thank you for your patience. Our team has started reviewing your company listing with care. This usually takes a short time, and we will write to you as soon as it is done.$t$, $t$আপনার ধৈর্যের জন্য ধন্যবাদ। আমাদের টিম যত্নসহকারে আপনার কোম্পানির তালিকা পর্যালোচনা শুরু করেছে। এটি সাধারণত অল্প সময় নেয়; শেষ হলেই আমরা আপনাকে জানাব।$t$, null, null),
    ($t$company_removed$t$, $t$We are writing to let you know that your company listing is no longer visible in the VOSB directory.

We understand this may be unexpected. If you have any questions, or think this is a mistake, please write to us in the help chat and we will gladly look into it with you.$t$, $t$আপনাকে জানাচ্ছি যে আপনার কোম্পানির তালিকা এখন আর VOSB ডিরেক্টরিতে দেখা যাচ্ছে না।

আমরা বুঝতে পারছি এটি অপ্রত্যাশিত হতে পারে। কোনো প্রশ্ন থাকলে বা ভুল হয়েছে মনে করলে হেল্প চ্যাটে লিখুন — আমরা আপনার সঙ্গে বিষয়টি দেখব।$t$, null, null),
    ($t$company_restored$t$, $t$Good news — your company listing has been restored and is visible in the VOSB directory again. Thank you for your patience.$t$, $t$সুখবর — আপনার কোম্পানির তালিকা পুনরুদ্ধার করা হয়েছে এবং VOSB ডিরেক্টরিতে আবার দেখা যাচ্ছে। আপনার ধৈর্যের জন্য ধন্যবাদ।$t$, null, null),
    ($t$company_transferred$t$, $t$Our team has moved a company listing to your account, and you can now manage it from your account page.

If anything looks different from what you expected, please write to us in the help chat and we will gladly help.$t$, $t$আমাদের টিম একটি কোম্পানির তালিকা আপনার অ্যাকাউন্টে সরিয়ে দিয়েছে। এখন আপনার অ্যাকাউন্ট পেজ থেকে এটি পরিচালনা করতে পারবেন।

কিছু আপনার প্রত্যাশার সঙ্গে না মিললে হেল্প চ্যাটে লিখুন — আমরা সানন্দে সাহায্য করব।$t$, null, null),
    ($t$payment_verified$t$, $t$Thank you — your payment for the company listing is confirmed. We truly appreciate your trust in Voice of Startup Bangladesh.$t$, $t$ধন্যবাদ — কোম্পানির তালিকার জন্য আপনার পেমেন্ট নিশ্চিত হয়েছে। Voice of Startup Bangladesh-এর ওপর আপনার আস্থার জন্য আমরা কৃতজ্ঞ।$t$, null, null),
    ($t$valuation_approved$t$, $t$Congratulations! Thank you for sharing your documents with us. The VOSB valuation range for your company is approved and is now shown on your company page.$t$, $t$অভিনন্দন! আমাদের সঙ্গে আপনার নথি শেয়ার করার জন্য ধন্যবাদ। আপনার কোম্পানির VOSB ভ্যালুয়েশন রেঞ্জ অনুমোদিত হয়েছে এবং কোম্পানির পেজে এখন দেখা যাচ্ছে।$t$, null, null),
    ($t$delete_approved$t$, $t$As you requested, the company listing has been deleted from the VOSB directory. Thank you for having been with us. You are always welcome to list a company again whenever you wish.$t$, $t$আপনার অনুরোধ অনুযায়ী কোম্পানির তালিকা VOSB ডিরেক্টরি থেকে মুছে ফেলা হয়েছে। আমাদের সঙ্গে থাকার জন্য ধন্যবাদ। যখন ইচ্ছা, আবার কোম্পানি তালিকাভুক্ত করতে পারেন — আপনাকে সব সময় স্বাগত।$t$, null, null),
    ($t$investment_proposed$t$, $t$An investment has been recorded for your company. Please check the details, and confirm only if you have received the money. If anything looks wrong, write to us in the help chat and we will help.$t$, $t$আপনার কোম্পানির জন্য একটি বিনিয়োগ নথিভুক্ত হয়েছে। অনুগ্রহ করে বিস্তারিত দেখুন এবং অর্থ পেয়ে থাকলেই কেবল নিশ্চিত করুন। কিছু ভুল মনে হলে হেল্প চ্যাটে লিখুন — আমরা সাহায্য করব।$t$, null, null),
    ($t$investment_verified$t$, $t$Good news — the VOSB team has verified the investment record. Thank you for your cooperation. You can see the status in your account.$t$, $t$সুখবর — VOSB টিম বিনিয়োগের রেকর্ডটি যাচাই করেছে। আপনার সহযোগিতার জন্য ধন্যবাদ। আপনার অ্যাকাউন্টে অবস্থা দেখতে পারবেন।$t$, null, null),
    ($t$investment_cancelled$t$, $t$We are letting you know that an investment record has been cancelled. You can see the details in your account. If you have any questions, please write to us in the help chat.$t$, $t$আপনাকে জানাচ্ছি যে একটি বিনিয়োগের রেকর্ড বাতিল করা হয়েছে। বিস্তারিত আপনার অ্যাকাউন্টে দেখতে পারবেন। কোনো প্রশ্ন থাকলে হেল্প চ্যাটে আমাদের লিখুন।$t$, null, null),
    ($t$invest_toggle$t$, $t$Thank you for keeping your listing up to date. The investment status of your company listing has been updated, and you can see the current status on your company page. If this was not expected, please write to us in the help chat.$t$, $t$আপনার তালিকা হালনাগাদ রাখার জন্য ধন্যবাদ। আপনার কোম্পানির তালিকার বিনিয়োগ-সংক্রান্ত অবস্থা হালনাগাদ হয়েছে; বর্তমান অবস্থা কোম্পানির পেজে দেখতে পারবেন। এটি অপ্রত্যাশিত হলে হেল্প চ্যাটে আমাদের লিখুন।$t$, null, null),
    ($t$chat_message$t$, $t$Someone has written to you about your company on VOSB. A quick reply helps build trust, so please open the message and respond when you can.$t$, $t$VOSB-এ আপনার কোম্পানি নিয়ে কেউ আপনাকে বার্তা পাঠিয়েছেন। দ্রুত উত্তর আস্থা তৈরি করে, তাই সুযোগ পেলেই বার্তাটি খুলে জবাব দিন।$t$, null, null),
    ($t$comment_reply$t$, $t${body}

Open the page to read the full reply and continue the conversation. We are glad to have you in our community.$t$, $t${body}

পেজটি খুলে পূর্ণ উত্তর পড়ুন এবং আলোচনায় অংশ নিন। আমাদের কমিউনিটিতে আপনাকে পেয়ে আমরা আনন্দিত।$t$, null, null)
  ) v(kind, be, bb, lab_en, lab_bn) loop
    pat := '(\(\$q\$' || r.kind || '\$q\$, \$q\$[^$]*\$q\$, \$q\$[^$]*\$q\$, )\$q\$[^$]*\$q\$, \$q\$[^$]*\$q\$(, (?:\$q\$[^$]*\$q\$|null), (?:\$q\$[^$]*\$q\$|null)\))';
    if d !~ pat then raise exception 'row not found: %', r.kind; end if;
    d := regexp_replace(d, pat, '\1' || '$q$' || r.be || '$q$, $q$' || r.bb || '$q$' ||
         case when r.lab_en is not null then ', $q$' || r.lab_en || '$q$, $q$' || r.lab_bn || '$q$)' else '\2' end);
    n := n + 1;
  end loop;
  execute d;
  raise notice 'rewrote % mail kinds', n;
end $upd$;

-- 3) _mail_compose now asks _mail_sub_status for subscription mails.
create or replace function public._mail_compose(p_kind text, p_nm text, p_ti_en text, p_ti_bn text, p_bo_en text, p_bo_bn text, p_o_se text, p_o_sb text, p_o_be text, p_o_bb text)
 returns table(se text, sb text, be text, bb text)
 language plpgsql immutable set search_path to 'public'
as $function$
declare d record; ne text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there'); nb text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'বন্ধু');
  bo_e text := btrim(coalesce(p_bo_en, '')); bo_b text := btrim(coalesce(nullif(btrim(coalesce(p_bo_bn, '')), ''), p_bo_en, ''));
  x_se text; x_sb text; x_be text; x_bb text; ps record; ss record;
begin
  select * into d from public._mail_default(p_kind);
  if not found then
    x_se := p_ti_en; x_sb := p_ti_bn; x_be := p_bo_en; x_bb := p_bo_bn;
  else
    x_se := d.se; x_sb := d.sb;
    x_be := 'Hello ' || ne || E',\n\n' || d.be || case when d.lab_en is not null and bo_e <> '' then E'\n\n' || d.lab_en || E':\n' || bo_e else '' end || E'\n\nWarm regards,\nVoice of Startup Bangladesh team';
    x_bb := 'প্রিয় ' || nb || E',\n\n' || d.bb || case when d.lab_bn is not null and bo_b <> '' then E'\n\n' || d.lab_bn || E':\n' || bo_b else '' end || E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম';
  end if;
  if left(p_kind, 4) = 'adm_' then x_se := d.se; x_sb := d.se; x_be := d.be; x_bb := d.be; end if;
  if p_kind = 'pr_status' then
    select * into ps from public._mail_pr_status(p_ti_en, p_bo_en, ne);
    if ps.se is not null then x_se := ps.se; x_be := ps.be; end if;
  end if;
  if p_kind in ('sub_notice', 'pr_order') then   -- subscription mails: one warm, specific text for each situation (update-184)
    select * into ss from public._mail_sub_status(p_ti_en, p_bo_en, p_bo_bn, ne, nb);
    if ss.se is not null then x_se := ss.se; x_sb := ss.sb; x_be := ss.be; x_bb := ss.bb; end if;
  end if;
  x_se := coalesce(nullif(p_o_se, ''), x_se); x_sb := coalesce(nullif(p_o_sb, ''), x_sb);
  x_be := coalesce(nullif(p_o_be, ''), x_be); x_bb := coalesce(nullif(p_o_bb, ''), x_bb);
  se := public._mail_fill(x_se, ne, p_ti_en, p_bo_en); sb := public._mail_fill(x_sb, nb, coalesce(p_ti_bn, p_ti_en), coalesce(p_bo_bn, p_bo_en));
  be := public._mail_fill(x_be, ne, p_ti_en, p_bo_en); bb := public._mail_fill(x_bb, nb, coalesce(p_ti_bn, p_ti_en), coalesce(p_bo_bn, p_bo_en));
  return next;
end $function$;
revoke all on function public._mail_compose(text, text, text, text, text, text, text, text, text, text) from public, anon, authenticated;
revoke all on function public._mail_default(text) from public, anon, authenticated;
