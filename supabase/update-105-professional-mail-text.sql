-- update-105: professional default e-mail text for every automatic member e-mail (owner request 15 Dec 2026).
-- Before this, the e-mail repeated the short bell text ("Hello", "tt", "Changed by VOSB ..."). Now every kind has its own
-- written subject + message in English and Bangla (greeting, clear explanation, next step, sign-off). The original bell
-- text is added as a labelled detail line only when it carries real information (reason, order number, message).
-- The owner can still change any text in Admin > Mail center > Edit e-mails; an owner text always wins over the default.

create or replace function public._mail_default(p_kind text)
returns table(se text, sb text, be text, bb text, lab_en text, lab_bn text)
language sql immutable set search_path = public as $f$
  select v.se, v.sb, v.be, v.bb, v.lab_en, v.lab_bn from (values
    ($q$welcome$q$, $q$Welcome to Voice of Startup Bangladesh$q$, $q$ভয়েস অব স্টার্টআপ বাংলাদেশে স্বাগতম$q$, $q$Thank you for joining Voice of Startup Bangladesh, your home for verified startup, business and investment news from Bangladesh.

Your account is ready. You can now read the latest funding updates and founder stories, list your company in our directory, follow the topics you care about and join national startup competitions.

We are glad to have you with us.$q$, $q$ভয়েস অব স্টার্টআপ বাংলাদেশে যুক্ত হওয়ার জন্য ধন্যবাদ। বাংলাদেশের যাচাইকৃত স্টার্টআপ, ব্যবসা ও বিনিয়োগ সংবাদের নির্ভরযোগ্য ঠিকানা এটি।

আপনার অ্যাকাউন্ট প্রস্তুত। এখন আপনি ফান্ডিং আপডেট ও ফাউন্ডার স্টোরি পড়তে, আপনার কোম্পানি ডিরেক্টরিতে তালিকাভুক্ত করতে, পছন্দের বিষয় ফলো করতে এবং জাতীয় স্টার্টআপ প্রতিযোগিতায় অংশ নিতে পারবেন।

আপনাকে পেয়ে আমরা আনন্দিত।$q$, null, null),
    ($q$pr_received$q$, $q${title}$q$, $q${title}$q$, $q$We have received your PR / advertising order. Our team will review it and send you a price quote shortly.

You can follow every step in My orders on the website.$q$, $q$আপনার পিআর/বিজ্ঞাপন অর্ডারটি আমরা পেয়েছি। আমাদের টিম এটি পর্যালোচনা করে শিগগিরই মূল্যের প্রস্তাব পাঠাবে।

ওয়েবসাইটের ‘আমার অর্ডার’ থেকে প্রতিটি ধাপ দেখতে পারবেন।$q$, $q$Order$q$, $q$অর্ডার$q$),
    ($q$pr_quote$q$, $q${title}$q$, $q${title}$q$, $q$Your price quote is ready.

Please open My orders to review the price and complete the payment. Once we confirm your payment, our team starts work on your order.$q$, $q$আপনার মূল্যের প্রস্তাব প্রস্তুত।

মূল্য দেখতে ও পেমেন্ট সম্পন্ন করতে ‘আমার অর্ডার’ খুলুন। পেমেন্ট নিশ্চিত হলেই আমাদের টিম কাজ শুরু করবে।$q$, $q$Quote$q$, $q$প্রস্তাব$q$),
    ($q$pr_payment_sent$q$, $q${title}$q$, $q${title}$q$, $q$We have received your payment details. Our team is now verifying the payment and will confirm it soon.

No further action is needed from you right now.$q$, $q$আপনার পেমেন্টের তথ্য আমরা পেয়েছি। আমাদের টিম এখন পেমেন্ট যাচাই করছে এবং শিগগিরই নিশ্চিত করবে।

আপাতত আপনাকে আর কিছু করতে হবে না।$q$, $q$Order$q$, $q$অর্ডার$q$),
    ($q$pr_paid$q$, $q${title}$q$, $q${title}$q$, $q$Your payment is confirmed. Thank you.

Our team has started working on your order, and we will keep you updated at every important step.$q$, $q$আপনার পেমেন্ট নিশ্চিত হয়েছে। ধন্যবাদ।

আমাদের টিম আপনার অর্ডারের কাজ শুরু করেছে। প্রতিটি গুরুত্বপূর্ণ ধাপে আপনাকে জানানো হবে।$q$, $q$Order$q$, $q$অর্ডার$q$),
    ($q$pr_pay_rejected$q$, $q${title}$q$, $q${title}$q$, $q$We could not verify your payment.

Please open My orders and submit the correct payment details again. If you think this is a mistake, write to us in the help chat and we will check it with you.$q$, $q$আপনার পেমেন্ট আমরা যাচাই করতে পারিনি।

‘আমার অর্ডার’ খুলে সঠিক পেমেন্টের তথ্য আবার দিন। ভুল হয়েছে মনে করলে হেল্প চ্যাটে লিখুন, আমরা আপনার সাথে মিলিয়ে দেখব।$q$, $q$Reason from our team$q$, $q$আমাদের টিমের বার্তা$q$),
    ($q$pr_status$q$, $q${title}$q$, $q${title}$q$, $q$There is an update on your order.

You can see the full status at any time in My orders.$q$, $q$আপনার অর্ডার নিয়ে একটি আপডেট আছে।

যেকোনো সময় ‘আমার অর্ডার’-এ পূর্ণ অবস্থা দেখতে পারবেন।$q$, $q$What changed$q$, $q$কী পরিবর্তন হয়েছে$q$),
    ($q$sub_notice$q$, $q${title}$q$, $q${title}$q$, $q$This is a notice about your VOSB monthly subscription.

Open My subscription to see your plan, dates and payments.$q$, $q$আপনার VOSB মাসিক সাবস্ক্রিপশন সম্পর্কে একটি নোটিশ।

প্ল্যান, তারিখ ও পেমেন্ট দেখতে ‘আমার সাবস্ক্রিপশন’ খুলুন।$q$, $q$Notice$q$, $q$নোটিশ$q$),
    ($q$pr_order$q$, $q${title}$q$, $q${title}$q$, $q$The VOSB team has set up a subscription for you.

Open My subscription to see your plan, dates and payments.$q$, $q$VOSB টিম আপনার জন্য একটি সাবস্ক্রিপশন চালু করেছে।

প্ল্যান, তারিখ ও পেমেন্ট দেখতে ‘আমার সাবস্ক্রিপশন’ খুলুন।$q$, $q$Subscription$q$, $q$সাবস্ক্রিপশন$q$),
    ($q$application_submitted$q$, $q$We received your company application$q$, $q$আপনার কোম্পানির আবেদন আমরা পেয়েছি$q$, $q$Thank you for applying to list your company in the VOSB directory.

Our team will now review your application. We will e-mail you as soon as there is a decision, or if we need anything more from you.$q$, $q$VOSB ডিরেক্টরিতে কোম্পানি তালিকাভুক্তির আবেদন করার জন্য ধন্যবাদ।

আমাদের টিম এখন আপনার আবেদন পর্যালোচনা করবে। সিদ্ধান্ত হলে বা আরও কিছু লাগলে আমরা ই-মেইলে জানাব।$q$, $q$Application$q$, $q$আবেদন$q$),
    ($q$company_in_review$q$, $q$Your company is being reviewed$q$, $q$আপনার কোম্পানির আবেদন পর্যালোচনা শুরু হয়েছে$q$, $q$Our team has started reviewing your company listing. This usually takes a short time, and we will update you when it is done.$q$, $q$আমাদের টিম আপনার কোম্পানির তালিকা পর্যালোচনা শুরু করেছে। এটি সাধারণত অল্প সময় নেয়; শেষ হলে আমরা আপনাকে জানাব।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$company_changes_requested$q$, $q$Changes needed on your company listing$q$, $q$আপনার কোম্পানির তালিকায় কিছু পরিবর্তন দরকার$q$, $q$Thank you for your application. Before we can publish it, please make the changes described below and submit it again.

Open your company page from your account to edit and resubmit.$q$, $q$আবেদনের জন্য ধন্যবাদ। প্রকাশ করার আগে নিচের পরিবর্তনগুলো করে আবার জমা দিন।

আপনার অ্যাকাউন্ট থেকে কোম্পানির পেজ খুলে সম্পাদনা করে আবার জমা দিন।$q$, $q$What to change$q$, $q$যা বদলাতে হবে$q$),
    ($q$company_published$q$, $q$Your company is now live on VOSB$q$, $q$আপনার কোম্পানি এখন VOSB-তে প্রকাশিত$q$, $q$Good news. Your company is approved and now visible in the Voice of Startup Bangladesh directory.

Share your listing with investors, customers and partners.$q$, $q$সুখবর। আপনার কোম্পানি অনুমোদিত হয়েছে এবং ভয়েস অব স্টার্টআপ বাংলাদেশের ডিরেক্টরিতে এখন দেখা যাচ্ছে।

বিনিয়োগকারী, গ্রাহক ও অংশীদারদের সাথে আপনার তালিকাটি শেয়ার করুন।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$company_rejected$q$, $q$Update on your company application$q$, $q$আপনার কোম্পানির আবেদন সম্পর্কে জানানো হচ্ছে$q$, $q$Thank you for applying. After review, we are not able to approve this application at this time.

If you would like to understand the decision, or apply again with updated information, please write to us in the help chat.$q$, $q$আবেদনের জন্য ধন্যবাদ। পর্যালোচনার পর এই মুহূর্তে আবেদনটি অনুমোদন করা সম্ভব হয়নি।

সিদ্ধান্তটি বুঝতে বা তথ্য হালনাগাদ করে আবার আবেদন করতে হেল্প চ্যাটে আমাদের লিখুন।$q$, $q$Reason$q$, $q$কারণ$q$),
    ($q$company_removed$q$, $q$Your company listing has been removed$q$, $q$আপনার কোম্পানির তালিকা সরিয়ে নেওয়া হয়েছে$q$, $q$Your company listing is no longer visible in the VOSB directory.

If you have questions, or think this is a mistake, please write to us in the help chat.$q$, $q$আপনার কোম্পানির তালিকা এখন আর VOSB ডিরেক্টরিতে দেখা যাচ্ছে না।

কোনো প্রশ্ন থাকলে বা ভুল হয়েছে মনে করলে হেল্প চ্যাটে আমাদের লিখুন।$q$, $q$Details$q$, $q$বিস্তারিত$q$),
    ($q$company_restored$q$, $q$Your company listing is back$q$, $q$আপনার কোম্পানির তালিকা আবার চালু হয়েছে$q$, $q$Your company listing has been restored and is visible in the VOSB directory again.$q$, $q$আপনার কোম্পানির তালিকা পুনরুদ্ধার করা হয়েছে এবং VOSB ডিরেক্টরিতে আবার দেখা যাচ্ছে।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$company_transferred$q$, $q$A company has been transferred to your account$q$, $q$একটি কোম্পানি আপনার অ্যাকাউন্টে স্থানান্তর করা হয়েছে$q$, $q$The VOSB team has moved a company listing to your account. You can now manage it from your account page.$q$, $q$VOSB টিম একটি কোম্পানির তালিকা আপনার অ্যাকাউন্টে সরিয়ে দিয়েছে। এখন আপনার অ্যাকাউন্ট পেজ থেকে এটি পরিচালনা করতে পারবেন।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$payment_received$q$, $q$We received your listing payment details$q$, $q$আপনার লিস্টিং পেমেন্টের তথ্য পেয়েছি$q$, $q$Thank you. We have received your payment details for the company listing, and our team is verifying them. We will confirm by e-mail once it is done.$q$, $q$ধন্যবাদ। কোম্পানির তালিকার পেমেন্টের তথ্য আমরা পেয়েছি এবং আমাদের টিম যাচাই করছে। শেষ হলে ই-মেইলে নিশ্চিত করব।$q$, $q$Payment$q$, $q$পেমেন্ট$q$),
    ($q$payment_verified$q$, $q$Your listing payment is confirmed$q$, $q$আপনার লিস্টিং পেমেন্ট নিশ্চিত হয়েছে$q$, $q$Thank you. Your payment for the company listing is confirmed.$q$, $q$ধন্যবাদ। কোম্পানির তালিকার জন্য আপনার পেমেন্ট নিশ্চিত হয়েছে।$q$, $q$Payment$q$, $q$পেমেন্ট$q$),
    ($q$payment_rejected$q$, $q$We could not verify your listing payment$q$, $q$আপনার লিস্টিং পেমেন্ট যাচাই করা যায়নি$q$, $q$Please check the reason below and submit the correct payment details again from your company page. If you need help, write to us in the help chat.$q$, $q$নিচের কারণটি দেখে কোম্পানির পেজ থেকে সঠিক পেমেন্টের তথ্য আবার দিন। সাহায্য লাগলে হেল্প চ্যাটে লিখুন।$q$, $q$Reason$q$, $q$কারণ$q$),
    ($q$valuation_request$q$, $q$We received your valuation update request$q$, $q$আপনার ভ্যালুয়েশন আপডেটের অনুরোধ পেয়েছি$q$, $q$Thank you. Our team will review the documents and details you sent, and confirm the valuation decision by e-mail.$q$, $q$ধন্যবাদ। আপনার পাঠানো নথি ও তথ্য আমাদের টিম পর্যালোচনা করে ই-মেইলে সিদ্ধান্ত জানাবে।$q$, $q$Request$q$, $q$অনুরোধ$q$),
    ($q$valuation_approved$q$, $q$Your valuation is approved$q$, $q$আপনার ভ্যালুয়েশন অনুমোদিত হয়েছে$q$, $q$Good news. The VOSB valuation range for your company is approved and is now shown on your company page.$q$, $q$সুখবর। আপনার কোম্পানির VOSB ভ্যালুয়েশন রেঞ্জ অনুমোদিত হয়েছে এবং কোম্পানির পেজে এখন দেখা যাচ্ছে।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$valuation_rejected$q$, $q$Your valuation was not approved$q$, $q$আপনার ভ্যালুয়েশন অনুমোদিত হয়নি$q$, $q$After review, we could not approve the valuation request. Please check the reason below, update your documents and account information, and send a new request.$q$, $q$পর্যালোচনার পর ভ্যালুয়েশনের অনুরোধটি অনুমোদন করা যায়নি। নিচের কারণ দেখে নথি ও অ্যাকাউন্টের তথ্য হালনাগাদ করে নতুন অনুরোধ পাঠান।$q$, $q$Reason$q$, $q$কারণ$q$),
    ($q$delete_request_sent$q$, $q$We received your delete request$q$, $q$আপনার মুছে ফেলার অনুরোধ পেয়েছি$q$, $q$We have received your request to delete a company listing. Our team will review it and let you know the decision.$q$, $q$কোম্পানির তালিকা মুছে ফেলার অনুরোধ আমরা পেয়েছি। আমাদের টিম পর্যালোচনা করে সিদ্ধান্ত জানাবে।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$delete_approved$q$, $q$Your delete request is approved$q$, $q$আপনার মুছে ফেলার অনুরোধ অনুমোদিত হয়েছে$q$, $q$As you requested, the company listing has been deleted from the VOSB directory.$q$, $q$আপনার অনুরোধ অনুযায়ী কোম্পানির তালিকা VOSB ডিরেক্টরি থেকে মুছে ফেলা হয়েছে।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$delete_rejected$q$, $q$Your delete request was declined$q$, $q$আপনার মুছে ফেলার অনুরোধ গৃহীত হয়নি$q$, $q$We could not approve the delete request, so the listing stays as it is. If you have questions, please write to us in the help chat.$q$, $q$অনুরোধটি অনুমোদন করা যায়নি, তাই তালিকাটি আগের মতোই থাকছে। প্রশ্ন থাকলে হেল্প চ্যাটে লিখুন।$q$, $q$Reason$q$, $q$কারণ$q$),
    ($q$investor_interest$q$, $q$An investor is interested in your company$q$, $q$একজন বিনিয়োগকারী আপনার কোম্পানিতে আগ্রহী$q$, $q$An investor has shown interest in your company on VOSB. Open your account to see the details and respond.$q$, $q$VOSB-তে একজন বিনিয়োগকারী আপনার কোম্পানিতে আগ্রহ দেখিয়েছেন। বিস্তারিত দেখতে ও সাড়া দিতে আপনার অ্যাকাউন্ট খুলুন।$q$, $q$Investor$q$, $q$বিনিয়োগকারী$q$),
    ($q$investment_proposed$q$, $q$An investment needs your confirmation$q$, $q$একটি বিনিয়োগ আপনার নিশ্চিতকরণের অপেক্ষায়$q$, $q$An investment has been recorded for your company. Please check it, and confirm only if you have received the money.$q$, $q$আপনার কোম্পানির জন্য একটি বিনিয়োগ নথিভুক্ত হয়েছে। অর্থ পেয়ে থাকলেই কেবল যাচাই করে নিশ্চিত করুন।$q$, $q$Details$q$, $q$বিস্তারিত$q$),
    ($q$investment_confirmed$q$, $q$An investment has been confirmed$q$, $q$একটি বিনিয়োগ নিশ্চিত হয়েছে$q$, $q$The investment record has been confirmed. You can see it in your account.$q$, $q$বিনিয়োগের রেকর্ডটি নিশ্চিত করা হয়েছে। আপনার অ্যাকাউন্টে এটি দেখতে পারবেন।$q$, $q$Details$q$, $q$বিস্তারিত$q$),
    ($q$investment_verified$q$, $q$An investment has been verified by VOSB$q$, $q$বিনিয়োগটি VOSB যাচাই করেছে$q$, $q$The VOSB team has verified the investment record. You can see the status in your account.$q$, $q$VOSB টিম বিনিয়োগের রেকর্ডটি যাচাই করেছে। আপনার অ্যাকাউন্টে অবস্থা দেখতে পারবেন।$q$, $q$Details$q$, $q$বিস্তারিত$q$),
    ($q$investment_cancelled$q$, $q$An investment record was cancelled$q$, $q$একটি বিনিয়োগের রেকর্ড বাতিল হয়েছে$q$, $q$An investment record has been cancelled. You can see the details in your account.$q$, $q$একটি বিনিয়োগের রেকর্ড বাতিল করা হয়েছে। বিস্তারিত আপনার অ্যাকাউন্টে দেখতে পারবেন।$q$, $q$Details$q$, $q$বিস্তারিত$q$),
    ($q$invest_toggle$q$, $q$Investment status updated$q$, $q$বিনিয়োগের অবস্থা হালনাগাদ হয়েছে$q$, $q$The investment status of your company listing has been updated. You can see the current status on your company page.$q$, $q$আপনার কোম্পানির তালিকার বিনিয়োগ-সংক্রান্ত অবস্থা হালনাগাদ করা হয়েছে। বর্তমান অবস্থা কোম্পানির পেজে দেখতে পারবেন।$q$, $q$Update$q$, $q$হালনাগাদ$q$),
    ($q$chat_message$q$, $q$You have a new message about your company$q$, $q$আপনার কোম্পানি নিয়ে নতুন বার্তা এসেছে$q$, $q$You have a new message on your company page. Open it to read the message and reply.$q$, $q$আপনার কোম্পানির পেজে একটি নতুন বার্তা এসেছে। পড়তে ও উত্তর দিতে খুলুন।$q$, $q$Message$q$, $q$বার্তা$q$)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind $f$;

-- raw template (placeholders {name} {title} {body} still in it) = what the owner starts from in Edit e-mails
create or replace function public._mail_template(p_kind text)
returns table(se text, sb text, be text, bb text)
language sql immutable set search_path = public as $f$
  select d.se, d.sb,
    'Hello {name},' || E'\n\n' || d.be || case when d.lab_en is not null then E'\n\n' || d.lab_en || E':\n{body}' else '' end || E'\n\nWarm regards,\nVoice of Startup Bangladesh team',
    'প্রিয় {name},' || E'\n\n' || d.bb || case when d.lab_bn is not null then E'\n\n' || d.lab_bn || E':\n{body}' else '' end || E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম'
  from public._mail_default(p_kind) d $f$;

-- final text of one e-mail: owner text if set, else the written default; detail line only when the bell text has content
create or replace function public._mail_compose(p_kind text, p_nm text, p_ti_en text, p_ti_bn text, p_bo_en text, p_bo_bn text,
                                                 p_o_se text, p_o_sb text, p_o_be text, p_o_bb text)
returns table(se text, sb text, be text, bb text)
language plpgsql immutable set search_path = public as $f$
declare d record; ne text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there'); nb text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'বন্ধু');
  bo_e text := btrim(coalesce(p_bo_en, '')); bo_b text := btrim(coalesce(nullif(btrim(coalesce(p_bo_bn, '')), ''), p_bo_en, ''));
  x_se text; x_sb text; x_be text; x_bb text;
begin
  select * into d from public._mail_default(p_kind);
  if not found then   -- unknown kind: keep the old behaviour (bell text)
    x_se := p_ti_en; x_sb := p_ti_bn; x_be := p_bo_en; x_bb := p_bo_bn;
  else
    x_se := d.se; x_sb := d.sb;
    x_be := 'Hello ' || ne || E',\n\n' || d.be || case when d.lab_en is not null and bo_e <> '' then E'\n\n' || d.lab_en || E':\n' || bo_e else '' end || E'\n\nWarm regards,\nVoice of Startup Bangladesh team';
    x_bb := 'প্রিয় ' || nb || E',\n\n' || d.bb || case when d.lab_bn is not null and bo_b <> '' then E'\n\n' || d.lab_bn || E':\n' || bo_b else '' end || E'\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম';
  end if;
  x_se := coalesce(nullif(p_o_se, ''), x_se); x_sb := coalesce(nullif(p_o_sb, ''), x_sb);
  x_be := coalesce(nullif(p_o_be, ''), x_be); x_bb := coalesce(nullif(p_o_bb, ''), x_bb);
  se := public._mail_fill(x_se, ne, p_ti_en, p_bo_en); sb := public._mail_fill(x_sb, nb, coalesce(p_ti_bn, p_ti_en), coalesce(p_bo_bn, p_bo_en));
  be := public._mail_fill(x_be, ne, p_ti_en, p_bo_en); bb := public._mail_fill(x_bb, nb, coalesce(p_ti_bn, p_ti_en), coalesce(p_bo_bn, p_bo_en));
  return next;
end $f$;

revoke all on function public._mail_default(text), public._mail_template(text), public._mail_compose(text,text,text,text,text,text,text,text,text,text) from public, anon, authenticated;

-- ---- the enqueue trigger now composes the e-mail text (default or owner text) ----
create or replace function public.trg_comp_mail_enqueue()
returns trigger language plpgsql security definer set search_path = public, auth as $function$
declare em text; confirmed timestamptz; cat text; k text; st text := 'queued';
  o public.mail_overrides; nm text; se text; sb text; be text; bb text; bid uuid; c record;
begin
  begin
    if new.for_admin or new.user_id is null then return null; end if;
    if new.kind in ('comp_stage', 'comp_update') then k := 'comp';
    elsif new.kind in ('sub_notice', 'pr_order') then k := 'sub';
    elsif new.kind = 'site_update' then k := 'update';
    else
      cat := public._user_mail_cat(new.kind);
      if cat is null then return null; end if;
      k := case cat when 'welcome' then 'welcome' when 'orders' then 'order' else 'company' end;
    end if;
    if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
    if k = 'sub' then if not public._sub_mail_on() then return null; end if;
    elsif k = 'comp' then if not public._comp_mail_on() then return null; end if;
    elsif k <> 'update' then if not public._user_mail_on(cat) then return null; end if; end if;
    select lower(email), email_confirmed_at into em, confirmed from auth.users where id = new.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
    if exists (select 1 from public.profiles where id = new.user_id and disabled_at is not null) then return null; end if;
    if k = 'update' and confirmed is null then return null; end if;
    se := new.title_en; sb := new.title_bn; be := new.body_en; bb := new.body_bn;
    if k not in ('comp', 'update') then
      select * into o from public.mail_overrides where kind = new.kind;
      if found and not o.enabled then return null; end if;
      select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = new.user_id;
      select * into c from public._mail_compose(new.kind, nm, new.title_en, new.title_bn, new.body_en, new.body_bn, o.subject_en, o.subject_bn, o.body_en, o.body_bn);
      se := c.se; sb := c.sb; be := c.be; bb := c.bb;
    end if;
    if k = 'welcome' then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = 'welcome') then return null; end if;
      if confirmed is null then st := 'waiting'; end if;
    elsif k in ('order', 'company', 'update') then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = k and subject_en is not distinct from se and body_en is not distinct from be and created_at > now() - interval '10 minutes') then return null; end if;
    end if;
    begin bid := nullif(new.data ->> 'broadcast', '')::uuid; exception when others then bid := null; end;
    insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, broadcast_id)
    values (new.id, new.user_id, em, se, sb, be, bb, new.link, k, st, new.kind, bid);
  exception when others then
    null;
  end;
  return null;
end $function$;

-- ---- preview e-mail uses the same composer ----
create or replace function public.admin_mail_test(p_kind text)
returns void language plpgsql security definer set search_path = public, auth as $function$
declare d record; n record; o public.mail_overrides; em text; nm text; k text; lk text; c record; ti_en text; ti_bn text; bo_en text; bo_bn text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into d from public._mail_kind_defs() where kind = p_kind;
  if not found then raise exception 'Unknown e-mail type'; end if;
  select lower(email) into em from auth.users where id = auth.uid();
  if em is null then raise exception 'No e-mail address on your account'; end if;
  if p_kind = 'help_reply' then
    insert into public.help_mail_outbox (thread_id, to_email, lang, page, question, body)
    values (null, em, 'en', 'contact', 'Preview of a help-desk reply', 'This is how a reply from the VOSB team looks in an e-mail.');
    return;
  end if;
  select * into n from public.notifications where kind = p_kind and not for_admin order by created_at desc limit 1;
  ti_en := coalesce(n.title_en, d.label); ti_bn := coalesce(n.title_bn, d.label); bo_en := n.body_en; bo_bn := n.body_bn; lk := coalesce(n.link, '/account');
  select * into o from public.mail_overrides where kind = p_kind;
  select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = auth.uid();
  select * into c from public._mail_compose(p_kind, nm, ti_en, ti_bn, bo_en, bo_bn, o.subject_en, o.subject_bn, o.body_en, o.body_bn);
  k := case d.cat when 'welcome' then 'welcome' when 'orders' then 'order' when 'subscription' then 'sub' else 'company' end;
  insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
  values (auth.uid(), em, '[PREVIEW] ' || left(c.se, 180), '[প্রিভিউ] ' || left(c.sb, 180), c.be, c.bb, lk, k, 'queued', p_kind);
end $function$;

-- ---- Edit e-mails list: shows the text members really get (now_*) and the starting text to edit (tpl_*) ----
create or replace function public.admin_mail_kinds()
returns jsonb language plpgsql stable security definer set search_path = public as $function$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.ord) from (
    select row_number() over () ord, d.kind, d.label, d.cat,
      coalesce(o.enabled, true) enabled, o.subject_en, o.subject_bn, o.body_en, o.body_bn, (o.kind is not null) has_override,
      n.title_en ex_title_en, n.title_bn ex_title_bn, n.body_en ex_body_en, n.body_bn ex_body_bn,
      c.se now_se, c.sb now_sb, c.be now_be, c.bb now_bb,
      t.se tpl_se, t.sb tpl_sb, t.be tpl_be, t.bb tpl_bb,
      (case when d.kind = 'help_reply' then (select count(*) from public.help_mail_outbox m where m.created_at > now() - interval '30 days')
        else (select count(*) from public.comp_mail_outbox m where m.notif_kind = d.kind and m.created_at > now() - interval '30 days') end) mails_30d
    from public._mail_kind_defs() d
    left join public.mail_overrides o on o.kind = d.kind
    left join lateral (select title_en, title_bn, body_en, body_bn from public.notifications where kind = d.kind and not for_admin order by created_at desc limit 1) n on true
    left join lateral public._mail_compose(d.kind, 'Rina', coalesce(n.title_en, d.label), coalesce(n.title_bn, d.label), n.body_en, n.body_bn, o.subject_en, o.subject_bn, o.body_en, o.body_bn) c on d.kind <> 'help_reply'
    left join lateral public._mail_template(d.kind) t on d.kind <> 'help_reply'
  ) x), '[]'::jsonb);
end $function$;
