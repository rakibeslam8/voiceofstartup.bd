-- update-114: longer welcome e-mail (16 Dec 2026): what we offer, why we are different, our work so far.
-- Only facts that can be checked in the database: more than 1,000 published stories (1,040 on 16 Dec), more than 50 listed companies (52), competition with
-- public certificate check, PR campaigns delivered. Nothing about government sources (those are not connected). The owner can change every word in
-- Admin -> Mail center -> Edit e-mails -> Welcome. The text itself is the 'welcome' row of public._mail_default() (see the live function; applied as migration "welcome_mail_longer").
-- Existing members are NOT sent this e-mail again (one welcome mail per member, enforced by comp_mail_outbox_one_welcome).

do $do$
declare v text; v2 text; s int; e int; newrow text;
begin
  v := pg_get_functiondef('public._mail_default(text)'::regprocedure);
  s := position('($q$welcome$q$' in v);
  e := position('    ($q$pr_received$q$' in v);
  if s = 0 or e = 0 or e < s then raise exception 'welcome row not found'; end if;
  newrow := $nr$($q$welcome$q$, $q$Welcome to Voice of Startup Bangladesh$q$, $q$ভয়েস অব স্টার্টআপ বাংলাদেশে স্বাগতম$q$, $q$Thank you for joining Voice of Startup Bangladesh, your home for startup, business and investment news from Bangladesh.

Your account is ready. Here is what we offer to people and businesses in Bangladesh:
• News you can follow: startup, business, funding and policy updates and founder stories, in Bangla and English.
• A startup directory: list your company so that investors, customers and partners can find it.
• PR and promotion: sponsored stories, interviews, posts and reels, with clear prices and monthly plans.
• The National Startup Competition: apply, be judged and voted for, and receive a certificate.
• Investor connections: investors can show interest in listed companies, and our team checks every investment record.

Why we are different:
• Made for Bangladesh: everything is in Bangla and English, prices are in taka, and you can pay with bKash, Nagad, Rocket or bank transfer.
• Checked by people: our team reviews company listings, payments and investment records before they are confirmed.
• Always in the picture: you get a bell message and an e-mail for every order, payment and application, and an invoice for every payment.

Our work so far:
• More than 1,000 news stories and founder stories published.
• More than 50 companies in our startup directory.
• A National Startup Competition with public certificate checking.
• PR campaigns delivered for founders and businesses.

We are glad to have you with us.$q$, $q$ভয়েস অব স্টার্টআপ বাংলাদেশে যুক্ত হওয়ার জন্য ধন্যবাদ। বাংলাদেশের স্টার্টআপ, ব্যবসা ও বিনিয়োগ সংবাদের নির্ভরযোগ্য ঠিকানা এটি।

আপনার অ্যাকাউন্ট প্রস্তুত। বাংলাদেশের মানুষ ও ব্যবসার জন্য আমরা যা দিই:
• সংবাদ: স্টার্টআপ, ব্যবসা, ফান্ডিং ও নীতিমালার আপডেট এবং ফাউন্ডার স্টোরি, বাংলা ও ইংরেজিতে।
• স্টার্টআপ ডিরেক্টরি: আপনার কোম্পানি তালিকাভুক্ত করুন, যাতে বিনিয়োগকারী, গ্রাহক ও অংশীদাররা খুঁজে পান।
• পিআর ও প্রচার: স্পনসর্ড স্টোরি, ইন্টারভিউ, পোস্ট ও রিলস, স্পষ্ট দাম ও মাসিক প্ল্যানসহ।
• জাতীয় স্টার্টআপ প্রতিযোগিতা: আবেদন করুন, বিচার ও ভোটে অংশ নিন এবং সনদ পান।
• বিনিয়োগকারীদের সাথে যোগাযোগ: বিনিয়োগকারীরা তালিকাভুক্ত কোম্পানিতে আগ্রহ জানাতে পারেন, আর প্রতিটি বিনিয়োগের রেকর্ড আমাদের টিম যাচাই করে।

আমরা কেন আলাদা:
• বাংলাদেশের জন্য তৈরি: সবকিছু বাংলা ও ইংরেজিতে, দাম টাকায়, আর পেমেন্ট করা যায় বিকাশ, নগদ, রকেট বা ব্যাংক ট্রান্সফারে।
• মানুষের যাচাই: কোম্পানির তালিকা, পেমেন্ট ও বিনিয়োগের রেকর্ড নিশ্চিত করার আগে আমাদের টিম দেখে নেয়।
• সবসময় জানা: প্রতিটি অর্ডার, পেমেন্ট ও আবেদনের জন্য বেল বার্তা ও ই-মেইল পাবেন, এবং প্রতিটি পেমেন্টের জন্য ইনভয়েস।

আমাদের কাজ এ পর্যন্ত:
• ১,০০০-এর বেশি সংবাদ ও ফাউন্ডার স্টোরি প্রকাশিত।
• স্টার্টআপ ডিরেক্টরিতে ৫০-এর বেশি কোম্পানি।
• প্রকাশ্যে সনদ যাচাইয়ের সুযোগসহ জাতীয় স্টার্টআপ প্রতিযোগিতা।
• ফাউন্ডার ও ব্যবসার জন্য পিআর ক্যাম্পেইন সম্পন্ন।

আপনাকে পেয়ে আমরা আনন্দিত।$q$, null, null),
$nr$;
  v2 := substr(v, 1, s - 1) || newrow || substr(v, e);
  execute v2;
end $do$;
