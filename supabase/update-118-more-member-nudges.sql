-- update-118: five more "finish it" reminders (same daily run as update-117, new events from now on, existing items seeded with NO mail):
--   nudge_company_changes   company listing waiting for the owner's changes 5+ days (then once more after 7 days)
--   nudge_comp_draft        competition application saved, not submitted 3+ days, applications still open (the entry fee is paid when submitting)
--   nudge_pay_rejected      a payment was rejected (company listing / PR order / competition fee) and nothing new sent after 3+ days
--   nudge_investor_waiting  an investor wrote to a published company 3+ days ago and the message is still "new" (to the company owner)
--   nudge_welcome           member joined 7+ days ago and has done nothing yet (one mail only)
-- Also: the four update-117 reminders now show the details line ({body}) so a member with several items knows which one.

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

select pg_temp._patch('_user_mail_cat', $a$when k = 'welcome' then 'welcome'$a$, $a$when k in ('welcome','nudge_welcome') then 'welcome'$a$);
select pg_temp._patch('_user_mail_cat', $a$'nudge_company_draft','nudge_investment') then 'company'$a$, $a$'nudge_company_draft','nudge_investment','nudge_company_changes','nudge_comp_draft','nudge_pay_rejected','nudge_investor_waiting') then 'company'$a$);
select pg_temp._patch('_mail_kind_defs', $a$('nudge_investment', 'Reminder: investment waiting for your confirmation', 'company')$a$, $a$('nudge_investment', 'Reminder: investment waiting for your confirmation', 'company'), ('nudge_company_changes', 'Reminder: changes needed on your company listing', 'company'), ('nudge_comp_draft', 'Reminder: finish your competition application', 'company'), ('nudge_pay_rejected', 'Reminder: payment could not be verified', 'company'), ('nudge_investor_waiting', 'Reminder: an investor is waiting for your reply', 'company'), ('nudge_welcome', 'Getting-started follow-up (7 days after joining)', 'welcome')$a$);

-- the four earlier reminders: add the details line
select pg_temp._patch('_mail_default', $a$You started a company listing a few days ago, but it has not been sent for review yet.$a$, $a$You started a company listing a few days ago, but it has not been sent for review yet.

{body}$a$);
select pg_temp._patch('_mail_default', $a$You started a PR / advertising order but did not send it. Your details are saved, so you can finish it in a minute.$a$, $a$You started a PR / advertising order but did not send it. Your details are saved, so you can finish it in a minute.

{body}$a$);
select pg_temp._patch('_mail_default', $a$Your PR order has a price, but we have not received the payment yet. Our team starts the work as soon as the payment is confirmed.$a$, $a$Your PR order has a price, but we have not received the payment yet. Our team starts the work as soon as the payment is confirmed.

{body}$a$);
select pg_temp._patch('_mail_default', $a$An investment record has been waiting for your confirmation for a few days. Please open your account and confirm it if the details are correct, or cancel it if they are not.$a$, $a$An investment record has been waiting for your confirmation for a few days. Please open your account and confirm it if the details are correct, or cancel it if they are not.

{body}$a$);

select pg_temp._patch('_mail_default', $a$) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$, $a$,
    ($q$nudge_company_changes$q$, $q$Changes are needed on your company listing$q$, $q$আপনার কোম্পানির তালিকায় পরিবর্তন দরকার$q$, $q$Our team reviewed your company listing and asked for a few changes before it can be published.

{body}

Open your account, make the changes and send the listing for review again. If anything is unclear, write to us in the help chat and we will help.$q$, $q$আমাদের টিম আপনার কোম্পানির তালিকা দেখেছে এবং প্রকাশের আগে কিছু পরিবর্তন চেয়েছে।

{body}

আপনার অ্যাকাউন্ট খুলে পরিবর্তন করুন এবং আবার পর্যালোচনার জন্য পাঠান। কিছু বুঝতে না পারলে হেল্প চ্যাটে লিখুন।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$nudge_comp_draft$q$, $q$Your competition application is not submitted yet$q$, $q$আপনার প্রতিযোগিতার আবেদন এখনও জমা হয়নি$q$, $q$You started an application for the National Startup Competition, but it has not been submitted yet. Applications that are not submitted are not reviewed.

{body}

Open My competition, check your details and submit. If an entry fee applies, you pay it in the last step.$q$, $q$আপনি জাতীয় স্টার্টআপ প্রতিযোগিতার আবেদন শুরু করেছিলেন, কিন্তু এখনও জমা দেননি। জমা না দিলে আবেদন পর্যালোচনা হয় না।

{body}

‘আমার প্রতিযোগিতা’ খুলে তথ্য দেখে জমা দিন। এন্ট্রি ফি থাকলে শেষ ধাপে দিতে হবে।$q$, $q$Competition$q$, $q$প্রতিযোগিতা$q$),
    ($q$nudge_pay_rejected$q$, $q$Your payment could not be verified$q$, $q$আপনার পেমেন্ট যাচাই করা যায়নি$q$, $q$We could not match your payment with the details you sent, and we have not received a new one yet.

{body}

Please open the page below and send the payment details again (the sender number and the TrxID from your bKash or Nagad message). If you already paid, write to us in the help chat and we will check.$q$, $q$আপনার পাঠানো তথ্যের সঙ্গে পেমেন্ট মেলেনি, এবং নতুন কোনো পেমেন্ট এখনও পাইনি।

{body}

নিচের পেজে গিয়ে পেমেন্টের তথ্য (সেন্ডার নম্বর ও TrxID) আবার দিন। ইতিমধ্যে পেমেন্ট করে থাকলে হেল্প চ্যাটে লিখুন, আমরা দেখব।$q$, $q$Payment$q$, $q$পেমেন্ট$q$),
    ($q$nudge_investor_waiting$q$, $q$An investor is waiting for your reply$q$, $q$একজন বিনিয়োগকারী আপনার উত্তরের অপেক্ষায়$q$, $q$An investor wrote to your company a few days ago and is still waiting to hear from you.

{body}

Open your account to read the message and reply. A quick answer, even a short one, makes a good first impression.$q$, $q$একজন বিনিয়োগকারী কয়েকদিন আগে আপনার কোম্পানিকে লিখেছেন এবং এখনও আপনার উত্তরের অপেক্ষায় আছেন।

{body}

বার্তা পড়তে ও উত্তর দিতে অ্যাকাউন্ট খুলুন। ছোট হলেও দ্রুত উত্তর ভালো ছাপ ফেলে।$q$, $q$Message$q$, $q$বার্তা$q$),
    ($q$nudge_welcome$q$, $q$Ready to take your first step on VOSB?$q$, $q$VOSB-তে প্রথম ধাপটি নিতে প্রস্তুত?$q$, $q$Thank you for joining Voice of Startup Bangladesh. Most members start with one of these:

• List your company in the VOSB directory so investors, customers and partners can find you.
• Apply to the National Startup Competition when applications are open.
• Order PR or advertising for your launch or your news.

Open your account to begin. If you have a question, the help chat is there for you.$q$, $q$Voice of Startup Bangladesh-এ যোগ দেওয়ার জন্য ধন্যবাদ। বেশিরভাগ সদস্য এর যেকোনো একটি দিয়ে শুরু করেন:

• VOSB ডিরেক্টরিতে আপনার কোম্পানি যুক্ত করুন, যাতে বিনিয়োগকারী, গ্রাহক ও অংশীদাররা আপনাকে খুঁজে পান।
• আবেদন চালু থাকলে জাতীয় স্টার্টআপ প্রতিযোগিতায় আবেদন করুন।
• আপনার লঞ্চ বা খবরের জন্য পিআর বা বিজ্ঞাপন অর্ডার করুন।

শুরু করতে অ্যাকাউন্ট খুলুন। প্রশ্ন থাকলে হেল্প চ্যাট আছে।$q$, $q$Getting started$q$, $q$শুরু করা$q$)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$);

select pg_temp._patch('_mail_samples', $a$) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$, $a$,
    (89, $q$nudge_company_changes$q$, $q$Changes needed: Sample Foods Ltd$q$, $q$পরিবর্তন দরকার: Sample Foods Ltd$q$, $q$Sample Foods Ltd · Our note: please add your registration number and a clearer logo.$q$, $q$Sample Foods Ltd · আমাদের নোট: রেজিস্ট্রেশন নম্বর ও পরিষ্কার লোগো যোগ করুন।$q$, $q$/account#companies$q$),
    (90, $q$nudge_comp_draft$q$, $q$Your competition application is not submitted: Sample Foods$q$, $q$আবেদন এখনও জমা হয়নি: Sample Foods$q$, $q$Sample Foods · National Startup Competition · applications close 31 Dec · entry fee ৳500$q$, $q$Sample Foods · জাতীয় স্টার্টআপ প্রতিযোগিতা · আবেদন বন্ধ ৩১ ডিসেম্বর · এন্ট্রি ফি ৳৫০০$q$, $q$/competition#/my$q$),
    (91, $q$nudge_pay_rejected$q$, $q$Payment could not be verified: Sponsored story$q$, $q$পেমেন্ট যাচাই করা যায়নি: Sponsored story$q$, $q$PR order · PR-2612-00007 · Sponsored story · ৳4,500$q$, $q$পিআর অর্ডার · PR-2612-00007 · Sponsored story · ৳4,500$q$, $q$/pr#orders$q$),
    (92, $q$nudge_investor_waiting$q$, $q$An investor is waiting for your reply$q$, $q$একজন বিনিয়োগকারী আপনার উত্তরের অপেক্ষায়$q$, $q$An investor wrote to Sample Foods Ltd on 12 Dec and has not had an answer yet.$q$, $q$একজন বিনিয়োগকারী ১২ ডিসেম্বর Sample Foods Ltd-কে লিখেছেন, এখনও উত্তর পাননি।$q$, $q$/account#companies$q$),
    (93, $q$nudge_welcome$q$, $q$Ready to take your first step on VOSB?$q$, $q$VOSB-তে প্রথম ধাপটি নিতে প্রস্তুত?$q$, $q$Here is where to start.$q$, $q$শুরু করার জায়গা এখানে।$q$, $q$/account$q$)
  ) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$);

-- internal helper: one reminder step for one item (closed)
create or replace function public._nudge_step(p_kind text, p_ref uuid, p_uid uuid, p_seed boolean, p_maxstep int, p_gap interval,
  p_ti_en text, p_ti_bn text, p_bo_en text, p_bo_bn text, p_link text, p_data jsonb) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare st int; last_at timestamptz;
begin
  if p_uid is null then return false; end if;
  select coalesce(max(m.step), 0), max(m.created_at) into st, last_at from public.member_nudges m where m.kind = p_kind and m.ref_id = p_ref;
  if st >= p_maxstep then return false; end if;
  if st > 0 and last_at > now() - p_gap then return false; end if;
  if p_seed then
    insert into public.member_nudges (user_id, kind, ref_id, step, seeded) select p_uid, p_kind, p_ref, s, true from generate_series(st + 1, p_maxstep) s on conflict do nothing;
    return true;
  end if;
  if not exists (select 1 from public.profiles where id = p_uid and disabled_at is null) then return false; end if;
  insert into public.member_nudges (user_id, kind, ref_id, step) values (p_uid, p_kind, p_ref, st + 1) on conflict do nothing;
  if not found then return false; end if;
  perform public._notify(p_uid, false, p_kind, p_ti_en, p_ti_bn, p_bo_en, p_bo_bn, p_link, coalesce(p_data, '{}'::jsonb) || jsonb_build_object('nudge', true));
  return true;
end $$;
revoke all on function public._nudge_step(text, uuid, uuid, boolean, int, interval, text, text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.member_nudge_more(p_seed boolean default false) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int := 0; cap int := case when p_seed then 100000 else 40 end; r record; d8 text; w interval := interval '7 days';
begin
  -- 1) company listing waiting for the owner's changes
  for r in select c.id, c.name, cp.owner_id uid, left(coalesce(cp.review_note, ''), 240) note
           from public.companies c join public.company_private cp on cp.company_id = c.id
           where c.status = 'changes_requested' and c.deleted_at is null and cp.owner_id is not null and c.updated_at <= now() - interval '5 days' order by c.updated_at loop
    exit when n >= cap;
    if public._nudge_step('nudge_company_changes', r.id, r.uid, p_seed, 2, w,
        'Changes needed: ' || coalesce(r.name, 'your company'), 'পরিবর্তন দরকার: ' || coalesce(r.name, 'আপনার কোম্পানি'),
        coalesce(r.name, 'Your company') || case when r.note <> '' then ' · Our note: ' || r.note else '' end,
        coalesce(r.name, 'আপনার কোম্পানি') || case when r.note <> '' then ' · আমাদের নোট: ' || r.note else '' end,
        '/account#companies', jsonb_build_object('company', r.id)) then n := n + 1; end if;
  end loop;
  -- 2) competition application saved but not submitted (applications still open)
  for r in select a.id, a.user_id uid, coalesce(a.startup_name, 'your startup') nm, coalesce(b.name_en, 'National Startup Competition') bname, b.apply_end, coalesce(b.entry_fee, 0) fee
           from public.comp_applications a join public.comp_batches b on b.id = a.batch_id
           where a.status = 'draft' and a.user_id is not null and coalesce(a.hidden, false) = false and b.deleted_at is null and b.published
             and (b.apply_start is null or b.apply_start <= now()) and b.apply_end > now() and a.updated_at <= now() - interval '3 days' order by a.updated_at loop
    exit when n >= cap;
    d8 := to_char(r.apply_end at time zone 'Asia/Dhaka', 'DD Mon');
    if public._nudge_step('nudge_comp_draft', r.id, r.uid, p_seed, 2, w,
        'Your competition application is not submitted: ' || r.nm, 'আবেদন এখনও জমা হয়নি: ' || r.nm,
        r.nm || ' · ' || r.bname || ' · applications close ' || d8 || case when r.fee > 0 then ' · entry fee ৳' || r.fee::text else '' end,
        r.nm || ' · ' || r.bname || ' · আবেদন বন্ধ ' || d8 || case when r.fee > 0 then ' · এন্ট্রি ফি ৳' || r.fee::text else '' end,
        '/competition#/my', jsonb_build_object('application', r.id)) then n := n + 1; end if;
  end loop;
  -- 3) payment rejected and nothing new sent (company listing, PR order, competition fee)
  for r in
    select lp.id, lp.user_id uid, 'Company listing · ' || coalesce(co.name, 'your company') || ' · ৳' || coalesce(lp.amount, 0)::text what, '/account#companies' link
      from public.listing_payments lp left join public.companies co on co.id = lp.company_id
      where lp.status = 'rejected' and lp.user_id is not null and coalesce(lp.verified_at, lp.created_at) <= now() - interval '3 days' and (co.id is null or co.deleted_at is null)
        and not exists (select 1 from public.listing_payments l2 where l2.company_id = lp.company_id and l2.id <> lp.id and (l2.status = 'verified' or (l2.status = 'pending' and l2.created_at > lp.created_at)))
    union all
    select o.id, o.user_id, 'PR order · ' || o.order_no || ' · ' || coalesce(o.service_name_en, 'PR service') || ' · ৳' || coalesce(o.amount, 0)::text, '/pr#orders'
      from public.pr_orders o where o.deleted_at is null and o.user_id is not null and o.pay_status = 'rejected' and o.status in ('new', 'confirmed', 'in_progress') and o.updated_at <= now() - interval '3 days'
    union all
    select a.id, a.user_id, 'Competition entry fee · ' || coalesce(a.startup_name, 'your startup') || ' · ৳' || coalesce(a.pay_amount, 0)::text, '/competition#/my'
      from public.comp_applications a where a.pay_status = 'rejected' and a.user_id is not null and a.status in ('draft', 'submitted', 'changes_requested', 'under_review') and coalesce(a.pay_at, a.updated_at) <= now() - interval '3 days'
  loop
    exit when n >= cap;
    if public._nudge_step('nudge_pay_rejected', r.id, r.uid, p_seed, 2, w, 'Payment could not be verified', 'পেমেন্ট যাচাই করা যায়নি', r.what, r.what, r.link, jsonb_build_object('payment', r.id)) then n := n + 1; end if;
  end loop;
  -- 4) investor wrote to a published company and the message is still "new" (the reminder goes to the company owner)
  for r in select i.id, cp.owner_id uid, co.name, i.created_at
           from public.company_interests i join public.companies co on co.id = i.company_id and co.status = 'published' and co.deleted_at is null
           join public.company_private cp on cp.company_id = co.id
           where i.status = 'new' and cp.owner_id is not null and i.created_at <= now() - interval '3 days' order by i.created_at loop
    exit when n >= cap;
    d8 := to_char(r.created_at at time zone 'Asia/Dhaka', 'DD Mon');
    if public._nudge_step('nudge_investor_waiting', r.id, r.uid, p_seed, 2, w, 'An investor is waiting for your reply', 'একজন বিনিয়োগকারী আপনার উত্তরের অপেক্ষায়',
        'An investor wrote to ' || coalesce(r.name, 'your company') || ' on ' || d8 || ' and has not had an answer yet.',
        'একজন বিনিয়োগকারী ' || d8 || '-এ ' || coalesce(r.name, 'আপনার কোম্পানি') || '-কে লিখেছেন, এখনও উত্তর পাননি।',
        '/account#companies', jsonb_build_object('interest', r.id)) then n := n + 1; end if;
  end loop;
  -- 5) joined 7+ days ago and nothing started yet (one mail only)
  for r in select p.id uid from public.profiles p
           where p.disabled_at is null and p.created_at <= now() - interval '7 days' and lower(coalesce(p.email, '')) <> 'rakib@voiceofstartup.bd'
             and not exists (select 1 from public.company_private x where x.owner_id = p.id)
             and not exists (select 1 from public.pr_orders x where x.user_id = p.id)
             and not exists (select 1 from public.pr_order_drafts x where x.user_id = p.id)
             and not exists (select 1 from public.comp_applications x where x.user_id = p.id)
             and not exists (select 1 from public.company_interests x where x.user_id = p.id)
           order by p.created_at loop
    exit when n >= cap;
    if public._nudge_step('nudge_welcome', r.uid, r.uid, p_seed, 1, w, 'Ready to take your first step on VOSB?', 'VOSB-তে প্রথম ধাপটি নিতে প্রস্তুত?', 'Here is where to start.', 'শুরু করার জায়গা এখানে।', '/account', '{}'::jsonb) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.member_nudge_more(boolean) from public, anon, authenticated;

-- the daily run now also does the five new reminders
select pg_temp._patch('member_nudge_tick', $a$  return n;$a$, $a$  n := n + public.member_nudge_more(p_seed);
  return n;$a$);

-- items already waiting today are marked as seeded (no e-mail about old news)
select public.member_nudge_more(true);

-- ===== 118b / 118c (applied live as migrations update_118b_... and update_118c_...) =====
-- A second "welcome" mail per person is blocked by the unique index comp_mail_outbox_one_welcome, so the 7-day follow-up (nudge_welcome)
-- keeps the 'welcome' on/off switch (category) but is stored in the outbox as kind 'company'. The only change to trg_comp_mail_enqueue is this line:
--   k := case when new.kind = 'nudge_welcome' then 'company' when cat = 'welcome' then 'welcome' when cat = 'orders' then 'order' else 'company' end;
-- (118b first changed the "already got a welcome" check, 118c put that check back exactly as it was.)
