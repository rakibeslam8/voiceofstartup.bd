-- update-116: every admin alert is an editable e-mail kind (Mail center), missed admin events added,
-- one realistic sample of EVERY automatic e-mail ("send me all"), no backfill, no resend of old mails.

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

create or replace function pg_temp._patchcut(p_fn text, p_start text, p_end text, p_new text) returns void language plpgsql as $f$
declare d text; s int; e int;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  s := position(p_start in d); e := position(p_end in d);
  if s = 0 or e = 0 or e < s then raise exception 'markers not found in %', p_fn; end if;
  execute left(d, s - 1) || p_new || E'\n' || substr(d, e);
end $f$;

-- 1) admin alert kinds in the e-mail list + default wording
select pg_temp._patch('_mail_kind_defs', $a$('chat_message', 'New message about your company', 'company')$a$,
  $a$('chat_message', 'New message about your company', 'company')$a$ || (select string_agg(format(', (%L, %L, ''admin'')', 'adm_' || k, lab), '') from (values
      ('payment_submitted', $q$Listing payment to check$q$),
      ('pr_payment', $q$PR / plan payment to check$q$),
      ('pr_order', $q$New PR order or plan$q$),
      ('pr_cancelled', $q$PR order cancelled by the member$q$),
      ('sub_cancelled', $q$Plan month cancelled by the member$q$),
      ('comp_submitted', $q$New competition application$q$),
      ('application_submitted', $q$New company application$q$),
      ('valuation_request', $q$Valuation update request$q$),
      ('delete_request', $q$Company delete request$q$),
      ('investor_interest', $q$Investor interest in a company$q$),
      ('investment_proposed', $q$Investment recorded (waiting for the other side)$q$),
      ('investment_confirmed', $q$Investment ready to verify$q$),
      ('investment_cancelled', $q$Investment record cancelled by a member$q$),
      ('chat_report', $q$Company chat message reported$q$),
      ('chat_new', $q$New company chat message$q$),
      ('account_deleted', $q$Member deleted their account$q$),
      ('help_new', $q$New help-desk question$q$),
      ('new_member', $q$New member joined$q$),
      ('new_subscriber', $q$New newsletter subscriber$q$),
      ('new_review', $q$New company review$q$),
      ('new_comment', $q$New comment on a company$q$),
      ('post_comment', $q$New comment on a news story$q$),
      ('app_installed', $q$Someone installed the app$q$)
  ) v(k, lab)) || $a$, ('adm_admin_daily', 'Daily reminder (08:30)', 'admin')$a$);
select pg_temp._patch('_mail_default', $a$) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$,
  (select string_agg(format(E',\n    ($q$adm_%s$q$, $q$Admin alert: {title}$q$, $q$Admin alert: {title}$q$, $q${title}\n\n{body}\n\n%s Open the admin panel with the button below.$q$, $q${title}\n\n{body}\n\n%s Open the admin panel with the button below.$q$, null, null)', k, lead, lead), '') from (values
      ('payment_submitted', $q$Please check the TrxID against your bKash, Nagad, Rocket or bank record, then verify or reject the payment in the admin panel. The member gets an invoice only after you verify it.$q$),
      ('pr_payment', $q$Please check the TrxID against your bKash, Nagad, Rocket or bank record, then verify or reject the payment in the admin panel. The member gets an invoice only after you verify it.$q$),
      ('pr_order', $q$Please open the order, check the details, and send a quote or start the work.$q$),
      ('pr_cancelled', $q$No action is needed unless you want to contact the member.$q$),
      ('sub_cancelled', $q$No action is needed unless you want to contact the member.$q$),
      ('comp_submitted', $q$Please review the application and, if there is an entry fee, check the payment.$q$),
      ('application_submitted', $q$Please review the company in the admin panel and publish it, ask for changes, or reject it.$q$),
      ('valuation_request', $q$Please review the documents and approve or reject the request.$q$),
      ('delete_request', $q$Please review the request and approve or decline it.$q$),
      ('investor_interest', $q$This is for your information. The company owner has been told too.$q$),
      ('investment_proposed', $q$The other side must confirm before you can verify it. No action is needed yet.$q$),
      ('investment_confirmed', $q$Both sides confirmed. Please check the record and verify it in the admin panel.$q$),
      ('investment_cancelled', $q$This is for your information.$q$),
      ('chat_report', $q$Please read the reported message and decide what to do.$q$),
      ('chat_new', $q$This is for your information.$q$),
      ('account_deleted', $q$This is for your information.$q$),
      ('help_new', $q$Please open the Help desk and reply.$q$),
      ('new_member', $q$This is for your information.$q$),
      ('new_subscriber', $q$This is for your information.$q$),
      ('new_review', $q$Please check the review in the admin panel.$q$),
      ('new_comment', $q$Please check the comment in the admin panel.$q$),
      ('post_comment', $q$Please check the comment in the admin panel.$q$),
      ('app_installed', $q$This is for your information.$q$)
  ) v(k, lead)) || $a$,
    ($q$adm_admin_daily$q$, $q${title}$q$, $q${title}$q$, $q${body}$q$, $q${body}$q$, null, null)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$);

-- admin alert wording: no greeting / signature
select pg_temp._patch('_mail_compose', $a$if p_kind = 'pr_status' then$a$, $a$if left(p_kind, 4) = 'adm_' then x_se := d.se; x_sb := d.se; x_be := d.be; x_bb := d.be; end if;
  if p_kind = 'pr_status' then$a$);

create or replace function public._mail_template(p_kind text) returns table(se text, sb text, be text, bb text)
language sql immutable set search_path = public as $$
  select d.se, d.sb,
    case when left(p_kind, 4) = 'adm_' then d.be else 'Hello {name},' || E'\n\n' || d.be || case when d.lab_en is not null then E'\n\n' || d.lab_en || E':\n{body}' else '' end || E'\n\nWarm regards,\nVoice of Startup Bangladesh team' end,
    case when left(p_kind, 4) = 'adm_' then d.bb else 'প্রিয় {name},' || E'\n\n' || d.bb || case when d.lab_bn is not null then E'\n\n' || d.lab_bn || E':\n{body}' else '' end || E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম' end
  from public._mail_default(p_kind) d $$;

-- 2) one realistic sample per automatic e-mail (closed helper)
create or replace function public._mail_samples() returns table(ord int, kind text, ti_en text, ti_bn text, bo_en text, bo_bn text, link text)
language sql immutable set search_path = public as $$
  select v.ord, v.kind, v.ti_en, coalesce(v.ti_bn, v.ti_en), v.bo_en, coalesce(v.bo_bn, v.bo_en), v.link from (values
    (1, $q$welcome$q$, $q$Welcome to Voice of Startup Bangladesh$q$, $q$ভয়েস অব স্টার্টআপ বাংলাদেশে স্বাগতম$q$, $q$Your account is ready.$q$, $q$আপনার অ্যাকাউন্ট প্রস্তুত।$q$, $q$/$q$),
    (2, $q$pr_received$q$, $q$Order received: PR-2612-00007$q$, $q$অর্ডার পেয়েছি: PR-2612-00007$q$, $q$We received your order for Sponsored story. Our team will review it and tell you the next step here and by e-mail.$q$, $q$আপনার Sponsored story অর্ডার পেয়েছি। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।$q$, $q$/pr#orders$q$),
    (3, $q$pr_quote$q$, $q$Your quote is ready: PR-2612-00007$q$, $q$আপনার কোটেশন তৈরি: PR-2612-00007$q$, $q$৳4,500 for Sponsored story. Open My orders to pay.$q$, $q$৳4,500 — Sponsored story। পেমেন্ট করতে “আমার অর্ডার” দেখুন।$q$, $q$/pr#orders$q$),
    (4, $q$pr_payment_sent$q$, $q$Payment received: PR-2612-00007$q$, $q$পেমেন্ট পেয়েছি: PR-2612-00007$q$, $q$We received your payment details for Sponsored story. We will match the transaction and confirm it shortly. Your invoice will be e-mailed after our team verifies the payment.$q$, $q$আপনার Sponsored story অর্ডারের পেমেন্টের তথ্য পেয়েছি। ট্রানজেকশন মিলিয়ে খুব শিগগির নিশ্চিত করা হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।$q$, $q$/pr#orders$q$),
    (5, $q$pr_paid$q$, $q$Payment confirmed: PR-2612-00007$q$, $q$পেমেন্ট নিশ্চিত: PR-2612-00007$q$, $q$We received your payment for Sponsored story. Our team will start now.$q$, $q$আপনার Sponsored story-এর পেমেন্ট পেয়েছি। আমাদের টিম কাজ শুরু করবে।$q$, $q$/pr#orders$q$),
    (6, $q$pr_pay_rejected$q$, $q$Payment could not be verified: PR-2612-00007$q$, $q$পেমেন্ট যাচাই করা যায়নি: PR-2612-00007$q$, $q$We could not find a bKash payment with this TrxID. Please send the correct payment details again.$q$, $q$এই TrxID-তে কোনো বিকাশ পেমেন্ট পাইনি। অনুগ্রহ করে সঠিক পেমেন্ট তথ্য আবার দিন।$q$, $q$/pr#orders$q$),
    (7, $q$pr_status$q$, $q$Order PR-2612-00007: in progress$q$, $q$অর্ডার PR-2612-00007: কাজ চলছে$q$, $q$Our writer has started on your story.$q$, $q$আমাদের লেখক আপনার স্টোরির কাজ শুরু করেছেন।$q$, $q$/pr#orders$q$),
    (8, $q$pr_status#2$q$, $q$Order PR-2612-00007: delivered$q$, $q$অর্ডার PR-2612-00007: সম্পন্ন$q$, $q$Your order is complete.$q$, $q$আপনার অর্ডার সম্পন্ন হয়েছে।$q$, $q$/pr#orders$q$),
    (9, $q$pr_status#3$q$, $q$Order PR-2612-00007: cancelled$q$, $q$অর্ডার PR-2612-00007: বাতিল$q$, $q$The order was cancelled at your request.$q$, $q$আপনার অনুরোধে অর্ডার বাতিল হয়েছে।$q$, $q$/pr#orders$q$),
    (10, $q$sub_notice$q$, $q$Your subscription is active$q$, $q$আপনার সাবস্ক্রিপশন চালু হয়েছে$q$, $q$Growth plan · SUB-2612-00003 · 16 Dec – 15 Jan 2027$q$, $q$Growth plan · SUB-2612-00003 · 16 Dec – 15 Jan 2027$q$, $q$/pr#subs$q$),
    (11, $q$sub_notice#2$q$, $q$Payment received: SUB-2612-00003$q$, $q$পেমেন্ট পেয়েছি: SUB-2612-00003$q$, $q$We received your monthly subscription payment details. We will confirm it shortly and your month starts right after. Your invoice will be e-mailed after our team verifies the payment.$q$, $q$আপনার মাসিক সাবস্ক্রিপশনের পেমেন্টের তথ্য পেয়েছি। খুব শিগগির নিশ্চিত করা হবে, তারপর আপনার মাস শুরু হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।$q$, $q$/pr#subs$q$),
    (12, $q$sub_notice#3$q$, $q$Your subscription ends soon$q$, $q$আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হচ্ছে$q$, $q$Growth plan ends on 15 Jan 2027. Renew now to keep your items and your price.$q$, $q$Growth plan — মেয়াদ শেষ 15 Jan 2027। আইটেম ও দাম ধরে রাখতে এখনই নবায়ন করুন।$q$, $q$/pr#subs$q$),
    (13, $q$sub_notice#4$q$, $q$Your subscription has ended$q$, $q$আপনার সাবস্ক্রিপশনের মেয়াদ শেষ হয়েছে$q$, $q$Growth plan ended on 15 Jan 2027. Renew to start a new period.$q$, $q$Growth plan — মেয়াদ শেষ হয়েছে। নতুন মেয়াদ শুরু করতে নবায়ন করুন।$q$, $q$/pr#subs$q$),
    (14, $q$sub_notice#5$q$, $q$Subscription payment not accepted$q$, $q$সাবস্ক্রিপশনের পেমেন্ট গৃহীত হয়নি$q$, $q$The TrxID does not match any payment. Please send the correct payment details again. · SUB-2612-00003$q$, $q$সঠিক তথ্য দিয়ে আবার পেমেন্ট করুন। · SUB-2612-00003$q$, $q$/pr#subs$q$),
    (15, $q$pr_order$q$, $q$Your subscription has been set up$q$, $q$আপনার সাবস্ক্রিপশন চালু করা হয়েছে$q$, $q$Growth plan · SUB-2612-00004$q$, $q$Growth plan · SUB-2612-00004$q$, $q$/pr#subs$q$),
    (16, $q$application_submitted$q$, $q$Company application received$q$, $q$কোম্পানির আবেদন পেয়েছি$q$, $q$Sample Foods Ltd was sent for review.$q$, $q$Sample Foods Ltd পর্যালোচনার জন্য পাঠানো হয়েছে।$q$, $q$/account$q$),
    (17, $q$company_in_review$q$, $q$Company is in review$q$, $q$কোম্পানি পর্যালোচনায়$q$, $q$Sample Foods Ltd$q$, $q$Sample Foods Ltd$q$, $q$/account$q$),
    (18, $q$company_changes_requested$q$, $q$Changes needed: Sample Foods Ltd$q$, $q$পরিবর্তন দরকার: Sample Foods Ltd$q$, $q$Please add your trade licence number and a clear logo, then submit again.$q$, $q$ট্রেড লাইসেন্স নম্বর ও একটি স্পষ্ট লোগো যোগ করে আবার জমা দিন।$q$, $q$/account$q$),
    (19, $q$company_published$q$, $q$Your company is now live$q$, $q$আপনার কোম্পানি প্রকাশিত$q$, $q$Sample Foods Ltd is now in the directory.$q$, $q$Sample Foods Ltd এখন ডিরেক্টরিতে আছে।$q$, $q$/account$q$),
    (20, $q$company_rejected$q$, $q$Company application not approved$q$, $q$কোম্পানির আবেদন অনুমোদিত হয়নি$q$, $q$We could not match the business details with the documents you sent.$q$, $q$আপনার পাঠানো নথির সাথে ব্যবসার তথ্য মেলেনি।$q$, $q$/account$q$),
    (21, $q$company_removed$q$, $q$Company removed$q$, $q$কোম্পানি সরানো হয়েছে$q$, $q$Sample Foods Ltd was removed from the directory because the information was out of date.$q$, $q$তথ্য পুরোনো হওয়ায় Sample Foods Ltd ডিরেক্টরি থেকে সরানো হয়েছে।$q$, $q$/account$q$),
    (22, $q$company_restored$q$, $q$Company restored$q$, $q$কোম্পানি ফিরিয়ে আনা হয়েছে$q$, $q$Sample Foods Ltd is visible again.$q$, $q$Sample Foods Ltd আবার দেখা যাচ্ছে।$q$, $q$/account$q$),
    (23, $q$company_transferred$q$, $q$A company was handed to you$q$, $q$একটি কোম্পানির দায়িত্ব আপনাকে দেওয়া হয়েছে$q$, $q$Sample Foods Ltd is now in your account. You can edit it from My companies.$q$, $q$Sample Foods Ltd এখন আপনার অ্যাকাউন্টে।$q$, $q$/account$q$),
    (24, $q$payment_received$q$, $q$Payment received: INV-2612-00012$q$, $q$পেমেন্ট পেয়েছি: INV-2612-00012$q$, $q$We received your listing payment details for Sample Foods Ltd. We will verify it shortly. Your invoice will be e-mailed after our team verifies the payment.$q$, $q$Sample Foods Ltd লিস্টিং পেমেন্টের তথ্য পেয়েছি। খুব শিগগির যাচাই করা হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।$q$, $q$/account$q$),
    (25, $q$payment_verified$q$, $q$Payment confirmed$q$, $q$পেমেন্ট নিশ্চিত হয়েছে$q$, $q$Your ৳1,500 listing fee for Sample Foods Ltd is confirmed.$q$, $q$Sample Foods Ltd-এর ৳1,500 লিস্টিং ফি নিশ্চিত হয়েছে।$q$, $q$/account$q$),
    (26, $q$payment_rejected$q$, $q$Payment could not be verified$q$, $q$পেমেন্ট যাচাই করা যায়নি$q$, $q$The TrxID does not match any bKash payment. Please submit the correct payment details again.$q$, $q$TrxID কোনো পেমেন্টের সাথে মেলেনি। সঠিক পেমেন্ট তথ্য আবার দিন।$q$, $q$/account$q$),
    (27, $q$valuation_request$q$, $q$Valuation update request received$q$, $q$ভ্যালুয়েশন আপডেটের অনুরোধ পেয়েছি$q$, $q$Sample Foods Ltd$q$, $q$Sample Foods Ltd$q$, $q$/account$q$),
    (28, $q$valuation_approved$q$, $q$Valuation approved$q$, $q$ভ্যালুয়েশন অনুমোদিত$q$, $q$Sample Foods Ltd: ৳2.5 crore – ৳3.2 crore.$q$, $q$Sample Foods Ltd: ৳2.5 crore – ৳3.2 crore।$q$, $q$/account$q$),
    (29, $q$valuation_rejected$q$, $q$Valuation not approved$q$, $q$ভ্যালুয়েশন অনুমোদিত হয়নি$q$, $q$Please upload your last six months of sales records and send a new request.$q$, $q$গত ছয় মাসের বিক্রির রেকর্ড আপলোড করে নতুন অনুরোধ পাঠান।$q$, $q$/account$q$),
    (30, $q$delete_request_sent$q$, $q$Delete request received$q$, $q$মুছে ফেলার অনুরোধ পেয়েছি$q$, $q$Sample Foods Ltd$q$, $q$Sample Foods Ltd$q$, $q$/account$q$),
    (31, $q$delete_approved$q$, $q$Company removed$q$, $q$কোম্পানি সরানো হয়েছে$q$, $q$Sample Foods Ltd was removed as you asked. You can ask us to restore it any time.$q$, $q$আপনার অনুরোধে Sample Foods Ltd সরানো হয়েছে।$q$, $q$/account$q$),
    (32, $q$delete_rejected$q$, $q$Removal request not approved$q$, $q$সরানোর অনুরোধ অনুমোদিত হয়নি$q$, $q$The company has an investment record that is still open.$q$, $q$কোম্পানির একটি বিনিয়োগ রেকর্ড এখনও খোলা আছে।$q$, $q$/account$q$),
    (33, $q$investor_interest$q$, $q$New investor interest$q$, $q$নতুন বিনিয়োগ আগ্রহ$q$, $q$Nusrat Jahan (angel) · ৳5,00,000–৳10,00,000$q$, $q$Nusrat Jahan (angel) · ৳5,00,000–৳10,00,000$q$, $q$/account$q$),
    (34, $q$investment_proposed$q$, $q$Investment to confirm$q$, $q$বিনিয়োগ নিশ্চিত করুন$q$, $q$Nusrat Jahan recorded ৳5,00,000 in Sample Foods Ltd. Please confirm if you received it.$q$, $q$Nusrat Jahan Sample Foods Ltd-এ ৳5,00,000 বিনিয়োগ লিখেছেন। পেয়ে থাকলে নিশ্চিত করুন।$q$, $q$/account$q$),
    (35, $q$investment_confirmed$q$, $q$Investment confirmed by both sides$q$, $q$দুই পক্ষই বিনিয়োগ নিশ্চিত করেছে$q$, $q$৳5,00,000 · Sample Foods Ltd$q$, $q$৳5,00,000 · Sample Foods Ltd$q$, $q$/account$q$),
    (36, $q$investment_verified$q$, $q$Investment verified$q$, $q$বিনিয়োগ যাচাই হয়েছে$q$, $q$৳5,00,000 in Sample Foods Ltd is verified by VOSB.$q$, $q$Sample Foods Ltd-এ ৳5,00,000 বিনিয়োগ VOSB যাচাই করেছে।$q$, $q$/account$q$),
    (37, $q$investment_cancelled$q$, $q$Investment record cancelled$q$, $q$বিনিয়োগ রেকর্ড বাতিল$q$, $q$৳5,00,000$q$, $q$৳5,00,000$q$, $q$/account$q$),
    (38, $q$invest_toggle$q$, $q$Investment status updated$q$, $q$বিনিয়োগের অবস্থা হালনাগাদ$q$, $q$Sample Foods Ltd is now open for investor interest.$q$, $q$Sample Foods Ltd এখন বিনিয়োগকারীদের আগ্রহের জন্য খোলা।$q$, $q$/account$q$),
    (39, $q$chat_message$q$, $q$New message about your company$q$, $q$আপনার কোম্পানি নিয়ে নতুন বার্তা$q$, $q$Hello, we would like to talk about a partnership.$q$, $q$হ্যালো, আমরা একটি অংশীদারিত্ব নিয়ে কথা বলতে চাই।$q$, $q$/account$q$),
    (40, $q$help_reply$q$, $q$Help reply$q$, $q$হেল্প উত্তর$q$, $q$This is how a reply from the VOSB team looks in an e-mail.$q$, $q$This is how a reply from the VOSB team looks in an e-mail.$q$, $q$/account$q$),
    (41, $q$comp_update#1$q$, $q$Application received: Sample Foods Ltd$q$, null, $q$We will review it and update you in My Competition. Your invoice will be e-mailed after our team verifies your payment.$q$, null, $q$/competition#/my$q$),
    (42, $q$comp_update#2$q$, $q$Your application is under review: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (43, $q$comp_update#3$q$, $q$Approved — you are in the competition!: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (44, $q$comp_update#4$q$, $q$Application approved — you are in the preliminary round: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (45, $q$comp_update#5$q$, $q$You are on the waiting list: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (46, $q$comp_update#6$q$, $q$Application not approved: Sample Foods Ltd$q$, null, $q$The business is not registered yet.$q$, null, $q$/competition#/my$q$),
    (47, $q$comp_update#7$q$, $q$Changes needed on your application: Sample Foods Ltd$q$, null, $q$Please add a short demo video link.$q$, null, $q$/competition#/my$q$),
    (48, $q$comp_update#8$q$, $q$Payment confirmed: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (49, $q$comp_update#9$q$, $q$Entry fee waived: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (50, $q$comp_update#10$q$, $q$Payment not accepted: Sample Foods Ltd$q$, null, $q$The TrxID does not match any bKash payment.$q$, null, $q$/competition#/my$q$),
    (51, $q$comp_update#11$q$, $q$Your marks were updated: Sample Foods Ltd$q$, null, $q$78 / 100$q$, null, $q$/competition#/my$q$),
    (52, $q$comp_update#12$q$, $q$Pitch scheduled: Sample Foods Ltd$q$, null, $q$Friday 20 Dec, 3:00 PM (online)$q$, null, $q$/competition#/my$q$),
    (53, $q$comp_update#13$q$, $q$Selected for the final round 🎉: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (54, $q$comp_update#14$q$, $q$Preliminary result: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (55, $q$comp_update#15$q$, $q$Results are out — you are a finalist: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (56, $q$comp_update#16$q$, $q$Results are out: Sample Foods Ltd$q$, null, '', null, $q$/competition#/my$q$),
    (57, $q$comp_update#17$q$, $q$🏆 You won: Sample Foods Ltd$q$, null, $q$Winner — Batch 1. Congratulations!$q$, null, $q$/competition#/my$q$),
    (58, $q$comp_update#18$q$, $q$Winner perk delivered: Sample Foods Ltd$q$, null, $q$your mentoring session$q$, null, $q$/competition#/my$q$),
    (59, $q$comp_stage#1$q$, $q$National Startup Competition — Batch 1: Applications are open$q$, null, $q$Send your startup before the last date.$q$, null, $q$/competition#/my$q$),
    (60, $q$comp_stage#2$q$, $q$National Startup Competition — Batch 1: Final round — voting is open!$q$, null, $q$Meet the finalists and vote for your favourites.$q$, null, $q$/competition#/my$q$),
    (61, $q$adm_payment_submitted$q$, $q$Payment to check: INV-2612-00012$q$, null, $q$bKash · TrxID 9KD3L2M8QX · ৳1,500 · Sample Foods Ltd$q$, null, $q$/admin$q$),
    (62, $q$adm_pr_payment$q$, $q$Payment to check: PR-2612-00007$q$, null, $q$bKash · TrxID 7HF2P0Q1ZA · ৳4,500 · Sample Foods Ltd$q$, null, $q$/admin$q$),
    (63, $q$adm_pr_order$q$, $q$New PR order: PR-2612-00007$q$, null, $q$Sponsored story × 1 · ৳4,500 · Sample Foods Ltd$q$, null, $q$/admin$q$),
    (64, $q$adm_pr_cancelled$q$, $q$PR order cancelled: PR-2612-00008$q$, null, $q$Sponsored story × 1 · cancelled by the member before payment$q$, null, $q$/admin$q$),
    (65, $q$adm_sub_cancelled$q$, $q$Plan month cancelled: SUB-2612-00003$q$, null, $q$Growth plan · cancelled by the member before payment$q$, null, $q$/admin$q$),
    (66, $q$adm_comp_submitted$q$, $q$New competition application: Sample Foods Ltd$q$, null, $q$National Startup Competition — Batch 1 · payment to check$q$, null, $q$/admin$q$),
    (67, $q$adm_application_submitted$q$, $q$New company application: Sample Foods Ltd$q$, null, $q$Food & Beverage · Dhaka · sent for review$q$, null, $q$/admin$q$),
    (68, $q$adm_valuation_request$q$, $q$Valuation update request: Sample Foods Ltd$q$, null, $q$The owner sent new documents.$q$, null, $q$/admin$q$),
    (69, $q$adm_delete_request$q$, $q$Delete request: Sample Foods Ltd$q$, null, $q$The owner asked to remove the company.$q$, null, $q$/admin$q$),
    (70, $q$adm_investor_interest$q$, $q$Investor interest: Sample Foods Ltd$q$, null, $q$Nusrat Jahan (angel) · ৳5,00,000–৳10,00,000$q$, null, $q$/admin$q$),
    (71, $q$adm_investment_proposed$q$, $q$Investment recorded: Sample Foods Ltd$q$, null, $q$৳5,00,000 · Nusrat Jahan · recorded by investor · waiting for the other side$q$, null, $q$/admin$q$),
    (72, $q$adm_investment_confirmed$q$, $q$Ready to verify: Sample Foods Ltd$q$, null, $q$৳5,00,000 confirmed by the owner and the investor.$q$, null, $q$/admin$q$),
    (73, $q$adm_investment_cancelled$q$, $q$Investment cancelled: Sample Foods Ltd$q$, null, $q$৳5,00,000 · cancelled by a member$q$, null, $q$/admin$q$),
    (74, $q$adm_chat_report$q$, $q$Chat message reported: Sample Foods Ltd$q$, null, $q$A member reported a message as spam.$q$, null, $q$/admin$q$),
    (75, $q$adm_chat_new$q$, $q$New company message: Sample Foods Ltd$q$, null, $q$Hello, we would like to talk about a partnership.$q$, null, $q$/admin$q$),
    (76, $q$adm_account_deleted$q$, $q$Member deleted their account$q$, null, $q$A member removed their account and data.$q$, null, $q$/admin$q$),
    (77, $q$adm_help_new$q$, $q$New help question$q$, null, $q$How do I add my second company?$q$, null, $q$/admin$q$),
    (78, $q$adm_new_member$q$, $q$New member$q$, null, $q$Nusrat Jahan joined.$q$, null, $q$/admin$q$),
    (79, $q$adm_new_subscriber$q$, $q$New subscriber$q$, null, $q$nusrat@example.com subscribed to the newsletter.$q$, null, $q$/admin$q$),
    (80, $q$adm_new_review$q$, $q$New review: Sample Foods Ltd$q$, null, $q$5 stars — Great products and fast delivery.$q$, null, $q$/admin$q$),
    (81, $q$adm_new_comment$q$, $q$New comment: Sample Foods Ltd$q$, null, $q$Nice work! Where can I buy this?$q$, null, $q$/admin$q$),
    (82, $q$adm_post_comment$q$, $q$New comment on a story$q$, null, $q$This is a very useful story, thank you.$q$, null, $q$/admin$q$),
    (83, $q$adm_app_installed$q$, $q$App installed$q$, null, $q$Someone installed the VOSB app on Android.$q$, null, $q$/admin$q$),
    (84, $q$adm_admin_daily$q$, $q$Daily reminder: 2 payments to check, 1 PR item to publish$q$, $q$Daily reminder: 2 payments to check, 1 PR item to publish$q$, $q$Good morning,

Here is what needs you today (16 Dec 2026).

Payments waiting for your check (2):
• PR order PR-2612-00007 - Sponsored story - BDT 4500 - waiting 5 h
• Company listing INV-2612-00012 - BDT 1500 - waiting 2 h

PR items to publish - due within 3 days or late (1):
• PR-2612-00005 - Sponsored story - Sample Foods Ltd - DUE TODAY

This reminder comes every morning until each item is done.$q$, $q$Good morning,

Here is what needs you today (16 Dec 2026).

Payments waiting for your check (2):
• PR order PR-2612-00007 - Sponsored story - BDT 4500 - waiting 5 h
• Company listing INV-2612-00012 - BDT 1500 - waiting 2 h

PR items to publish - due within 3 days or late (1):
• PR-2612-00005 - Sponsored story - Sample Foods Ltd - DUE TODAY

This reminder comes every morning until each item is done.$q$, $q$/admin#/today$q$)
  ) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link) $$;
revoke all on function public._mail_samples() from public, anon, authenticated;

-- 3) admin alert mail: owner can switch each type off and change its words
-- (the old 4-argument _admin_mail stays as an unused closed helper; no drop needed)
create or replace function public._admin_alert_mail(p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null)
returns boolean language plpgsql security definer set search_path = public, auth as $$
declare uid uuid; em text; o public.mail_overrides; c record; k text := 'adm_' || p_kind;
begin
  begin
    if not public._user_mail_on('admin') then return false; end if;
    select * into o from public.mail_overrides where kind = k;
    if found and not o.enabled then return false; end if;
    select id, lower(email) into uid, em from auth.users where lower(email) = 'rakib@voiceofstartup.bd';
    if uid is null then return false; end if;
    if p_dedupe is not null and exists (select 1 from public.comp_mail_outbox where kind = 'admin' and notif_kind = k and created_at > now() - interval '20 hours') then return false; end if;
    select * into c from public._mail_compose(k, 'Rakib', p_title, p_title, p_body, p_body, o.subject_en, o.subject_bn, o.body_en, o.body_bn);
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
    values (uid, em, left(c.se, 190), left(c.se, 190), c.be, c.be, left(p_link, 200), 'admin', 'queued', k);
    return true;
  exception when others then raise warning 'admin mail: %', sqlerrm; return false;
  end;
end $$;
revoke all on function public._admin_alert_mail(text, text, text, text, text) from public, anon, authenticated;

select pg_temp._patchcut('_notify', $a$if coalesce(p_admin, false) and p_kind in ('payment_submitted'$a$, 'end $function$',
$a$  if coalesce(p_admin, false) and p_kind <> 'admin_daily' and exists (select 1 from public._mail_kind_defs() d where d.kind = 'adm_' || p_kind) then
    perform public._admin_alert_mail(p_kind, p_t_en, p_b_en, coalesce(nullif(public._push_admin_url(p_kind), '/admin'), '/admin'), null);
  end if;$a$);
select pg_temp._patch('admin_daily_tick', $a$perform public._admin_mail(subj, body, '/admin#/today', 'daily:' || d::text);$a$, $a$perform public._admin_alert_mail('admin_daily', subj, body, '/admin#/today', 'daily');$a$);

-- 4) admin events that had no alert before: member cancels a PR order / a plan month / an investment record
select pg_temp._patch('pr_cancel_order', $a$update public.pr_orders set status = 'cancelled', updated_at = now() where id = p_id;$a$, $a$update public.pr_orders set status = 'cancelled', updated_at = now() where id = p_id;
  perform public._notify(null, true, 'pr_cancelled', 'PR order cancelled: ' || o.order_no, 'পিআর অর্ডার বাতিল: ' || o.order_no, coalesce(o.service_name_en, 'PR service') || ' · cancelled by the member before payment', coalesce(o.service_name_bn, o.service_name_en, 'PR') || ' · পেমেন্টের আগে সদস্য বাতিল করেছেন', '/admin/#/pr', jsonb_build_object('order', p_id));$a$);
select pg_temp._patch('sub_cancel_period', $a$update public.pr_sub_periods set status = 'cancelled', updated_at = now() where id = q.id;$a$, $a$update public.pr_sub_periods set status = 'cancelled', updated_at = now() where id = q.id;
  perform public._notify(null, true, 'sub_cancelled', 'Plan month cancelled: ' || s.sub_no, 'প্ল্যানের মাস বাতিল: ' || s.sub_no, coalesce(s.plan_name_en, 'Plan') || ' · cancelled by the member before payment', coalesce(s.plan_name_bn, s.plan_name_en, 'প্ল্যান') || ' · পেমেন্টের আগে সদস্য বাতিল করেছেন', '/admin/#/subs', jsonb_build_object('sub', s.id));$a$);
select pg_temp._patch('cancel_investment', $a$update public.company_investments set status = 'cancelled' where id = p_id;$a$, $a$update public.company_investments set status = 'cancelled' where id = p_id;
  if not adm then perform public._notify(null, true, 'investment_cancelled', 'Investment cancelled', 'বিনিয়োগ বাতিল', '৳' || v.amount::text || ' · cancelled by a member', '৳' || v.amount::text || ' · সদস্য বাতিল করেছেন', '/admin/#/deals', jsonb_build_object('company', v.company_id, 'investment', p_id)); end if;$a$);
select pg_temp._patch('_push_admin_url', $a$when 'app_installed' then '#/dashboard'$a$, $a$when 'app_installed' then '#/dashboard' when 'pr_cancelled' then '#/pr' when 'sub_cancelled' then '#/subs' when 'investment_cancelled' then '#/deals'$a$);
select pg_temp._patch('_push_admin_cat', $a$when p_kind in ('pr_order', 'pr_payment') then 'orders'$a$, $a$when p_kind in ('pr_order', 'pr_payment', 'pr_cancelled', 'sub_cancelled') then 'orders'$a$);
select pg_temp._patch('_push_admin_cat', $a$'investment_confirmed') then 'investors'$a$, $a$'investment_confirmed', 'investment_cancelled') then 'investors'$a$);

-- 5) Mail center list: admin kinds, with a realistic example when there is no real one yet
select pg_temp._patch('admin_mail_kinds', $a$where kind = d.kind and not for_admin order by created_at desc limit 1) n on true$a$,
  $a$where kind = (case when left(d.kind, 4) = 'adm_' then substr(d.kind, 5) else d.kind end) and for_admin = (left(d.kind, 4) = 'adm_') order by created_at desc limit 1) n on true
    left join lateral (select s.ti_en, s.ti_bn, s.bo_en, s.bo_bn from public._mail_samples() s where s.kind = d.kind limit 1) sm on true$a$);
select pg_temp._patch('admin_mail_kinds', $a$n.title_en ex_title_en, n.title_bn ex_title_bn, n.body_en ex_body_en, n.body_bn ex_body_bn$a$, $a$coalesce(n.title_en, sm.ti_en) ex_title_en, coalesce(n.title_bn, sm.ti_bn) ex_title_bn, coalesce(n.body_en, sm.bo_en) ex_body_en, coalesce(n.body_bn, sm.bo_bn) ex_body_bn$a$);
select pg_temp._patch('admin_mail_kinds', $a$coalesce(n.title_en, d.label), coalesce(n.title_bn, d.label), n.body_en, n.body_bn$a$, $a$coalesce(n.title_en, sm.ti_en, d.label), coalesce(n.title_bn, sm.ti_bn, d.label), coalesce(n.body_en, sm.bo_en), coalesce(n.body_bn, sm.bo_bn)$a$);

-- 6) previews: same text a real person gets, tagged [PREVIEW], to the owner only
create or replace function public._mail_preview_row(p_uid uuid, p_em text, p_nm text, p_kind text, p_te text, p_tb text, p_be text, p_bb text, p_link text)
returns void language plpgsql security definer set search_path = public as $$
declare base text := split_part(p_kind, '#', 1); d record; o public.mail_overrides; c record; c2 record; k text; hit boolean;
begin
  select * into d from public._mail_kind_defs() where kind = base; hit := found;
  if base = 'help_reply' then
    insert into public.help_mail_outbox (thread_id, to_email, lang, page, question, body)
    values (null, p_em, 'en', 'contact', 'Preview of a help-desk reply', p_be);
    return;
  end if;
  if not hit then
    select * into c2 from public._mail_comp_compose(p_te, p_be, p_nm);
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
    values (p_uid, p_em, '[PREVIEW] ' || left(c2.se, 180), '[প্রিভিউ] ' || left(c2.se, 180), c2.be, c2.be, p_link, 'comp', 'queued', base);
    return;
  end if;
  select * into o from public.mail_overrides where kind = base;
  select * into c from public._mail_compose(base, p_nm, p_te, p_tb, p_be, p_bb, o.subject_en, o.subject_bn, o.body_en, o.body_bn);
  k := case d.cat when 'welcome' then 'welcome' when 'orders' then 'order' when 'subscription' then 'sub' when 'admin' then 'admin' else 'company' end;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
  values (case when k = 'welcome' then null else p_uid end, p_em, '[PREVIEW] ' || left(c.se, 180), '[প্রিভিউ] ' || left(c.sb, 180), c.be, c.bb, p_link, k, 'queued', base);
end $$;
revoke all on function public._mail_preview_row(uuid, text, text, text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.admin_mail_test(p_kind text) returns void
language plpgsql security definer set search_path = public, auth as $$
declare em text; nm text; s record;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public._mail_kind_defs() where kind = p_kind) then raise exception 'Unknown e-mail type'; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then raise exception 'No e-mail address on your account'; end if;
  select * into s from public._mail_samples() where kind = p_kind limit 1;
  if not found then raise exception 'No example for this e-mail yet'; end if;
  select public._mail_first(full_name) into nm from public.profiles where id = auth.uid();
  perform public._mail_preview_row(auth.uid(), em, nm, p_kind, s.ti_en, s.ti_bn, s.bo_en, s.bo_bn, s.link);
end $$;

create or replace function public.admin_mail_test_all() returns int
language plpgsql security definer set search_path = public, auth as $$
declare em text; nm text; s record; n int := 0; inv record; cr record; ce text; room int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if not public.rl_user('mail_samples', 3, 3600) then raise exception 'Too many requests, please try later' using errcode = '54000'; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then raise exception 'No e-mail address on your account'; end if;
  select count(*) into room from public._mail_samples();
  if public.mail_sent_24h() + room + 4 > 300 then raise exception 'Not enough room in today''s 300 e-mails. Try again later.'; end if;
  select public._mail_first(full_name) into nm from public.profiles where id = auth.uid();
  for s in select * from public._mail_samples() order by ord loop
    perform public._mail_preview_row(auth.uid(), em, nm, s.kind, s.ti_en, s.ti_bn, s.bo_en, s.bo_bn, s.link); n := n + 1;
  end loop;
  -- invoice with its PDF: the newest real invoice, sent to the owner only
  select * into inv from public.invoices order by created_at desc limit 1;
  if inv.id is not null then
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, invoice_id)
    values (auth.uid(), em, '[PREVIEW] Invoice ' || inv.invoice_no || ' — payment received', '[প্রিভিউ] ইনভয়েস ' || inv.invoice_no,
      'Hello ' || coalesce(nm, 'there') || E',\n\nThank you for your payment. ' || coalesce(inv.intro, '') || E'\n\nYour invoice is below, and a PDF copy is attached so you can save or print it. Please keep this e-mail as your record.',
      'Hello ' || coalesce(nm, 'there') || E',\n\nThank you for your payment. ' || coalesce(inv.intro, ''), inv.link, 'invoice', 'queued', 'invoice', inv.id);
    n := n + 1;
  end if;
  -- certificates with PDF: one real certificate of each style
  for cr in select distinct on (kind) * from public.comp_certificates where status = 'valid' order by kind, issued_at desc loop
    ce := case cr.kind when 'winner' then 'Winner' when 'finalist' then 'Finalist' else 'Participation' end;
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, cert_ids)
    select auth.uid(), em, '[PREVIEW] ' || c2.se, '[প্রিভিউ] ' || c2.se, c2.be, c2.be, '/competition#/certs', 'comp', 'queued', 'comp_update', array[cr.id]
    from public._mail_comp_compose('Certificate ready: ' || coalesce(cr.startup_name, 'your startup'),
      ce || E' certificate:\n' || cr.holder_name || ' — ' || cr.code || E'\n\nThe certificate is attached to this e-mail as a PDF, so you can save, print or share it. You can also open My certificate on the site. Anyone can check a certificate number at voiceofstartup.bd/competition (Verify a certificate).', nm) c2;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.admin_mail_test_all() from public, anon;
grant execute on function public.admin_mail_test_all() to authenticated;
