-- update-58: National Startup Competition — batch Trash (delete + restore), one Sample batch, and ready-to-publish texts for the two-round process.
-- Nothing is ever erased: "delete" moves a batch to Trash (hidden, unpublished); "restore" brings it back (still unpublished until you tick Published).
-- A Sample batch (is_sample) can never be published; it exists so the admin can practise the whole flow safely.

alter table public.comp_batches
  add column if not exists deleted_at timestamptz,
  add column if not exists is_sample boolean not null default false;

-- a batch in Trash, or the Sample batch, can never be public
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'comp_batches_not_public_chk') then
    update public.comp_batches set is_sample = true, published = false where slug = 'fall-bravo-2026';
    alter table public.comp_batches add constraint comp_batches_not_public_chk check (not published or (deleted_at is null and not is_sample));
  end if;
end $$;

create or replace function public.admin_comp_batch_trash(p_batch uuid, p_trash boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; live int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch;
  if not found then raise exception 'Batch not found'; end if;
  if coalesce(p_trash, true) then
    if b.deleted_at is not null then return jsonb_build_object('id', b.id, 'deleted', true); end if;
    select count(*) into live from public.comp_applications where batch_id = b.id and status in ('submitted','under_review','changes_requested','approved','waitlist');
    if live > 0 and not b.is_sample and b.stage not in ('draft','announced','closed') then
      raise exception 'This batch is running with % application(s). Move it to Closed first, then delete it.', live;
    end if;
    update public.comp_batches set deleted_at = now(), published = false where id = b.id;
    return jsonb_build_object('id', b.id, 'deleted', true);
  else
    update public.comp_batches set deleted_at = null where id = b.id;   -- stays unpublished until the admin ticks Published again
    return jsonb_build_object('id', b.id, 'deleted', false);
  end if;
end $$;
revoke all on function public.admin_comp_batch_trash(uuid, boolean) from public, anon;
grant execute on function public.admin_comp_batch_trash(uuid, boolean) to authenticated;

-- Ready-to-publish texts for the six 2027 batches (two rounds: preliminary selection -> final)
update public.comp_batches set
  summary_en = 'National-level competition open to every Bangladeshi — students, job holders, founders and business owners. Idea, running or scaling business: all can join.',
  summary_bn = 'জাতীয় পর্যায়ের প্রতিযোগিতা, প্রতিটি বাংলাদেশির জন্য উন্মুক্ত — শিক্ষার্থী, চাকরিজীবী, প্রতিষ্ঠাতা ও ব্যবসায়ী। আইডিয়া, চলমান বা স্কেলিং ব্যবসা — সবাই অংশ নিতে পারবেন।',
  about_en = E'The National Startup Competition is Bangladesh''s national-level stage to be seen, scored and backed. Send your startup. After a preliminary selection, the finalists face a public vote and a pitch to our judges to win real attention.\n\nEvery approved startup gets a verified participation certificate. Winners also get media coverage, a product soft launch, a company listing for funding and prizes where available.',
  about_bn = E'জাতীয় স্টার্টআপ প্রতিযোগিতা — আপনার স্টার্টআপকে দেখা, মূল্যায়ন ও সমর্থন পাওয়ার বাংলাদেশের জাতীয় পর্যায়ের মঞ্চ। স্টার্টআপ জমা দিন। প্রাথমিক বাছাইয়ের পর ফাইনালিস্টরা জনগণের ভোট ও বিচারকদের সামনে পিচের মাধ্যমে লড়বে।\n\nঅনুমোদিত প্রতিটি স্টার্টআপ যাচাইযোগ্য অংশগ্রহণ সনদ পাবে। বিজয়ীরা আরও পাবে মিডিয়া কভারেজ, প্রোডাক্ট সফট লঞ্চ, ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং এবং ব্যাচে থাকলে পুরস্কার।',
  rules_en = E'Anyone living in Bangladesh can apply: students, job holders, founders and business owners.\nYour idea can be at idea stage, running or scaling.\nAll information must be true. A false application is removed and its certificate is cancelled.\nRound 1 — Preliminary selection: the VOSB team approves applications, then selects the best startups for the final. Startups that are not selected can try again in the next batch.\nRound 2 — The final: the selected startups are published for public voting. Each person can vote for a limited number of startups, once each. Fake or bought votes are removed.\nEvery finalist then pitches to the judges, who give marks out of 100.\nFinal score = judges'' marks + public votes, using the weights shown on the batch page.\nEvery approved startup gets a participation certificate, even if it is not selected for the final. Winners also get the winner perks.\nThe VOSB team''s decision is final.',
  rules_bn = E'বাংলাদেশে বসবাসকারী যে কেউ আবেদন করতে পারবেন: শিক্ষার্থী, চাকরিজীবী, প্রতিষ্ঠাতা ও ব্যবসায়ী।\nআপনার ব্যবসা আইডিয়া, চলমান বা স্কেলিং — যেকোনো পর্যায়ে হতে পারে।\nসব তথ্য সত্য হতে হবে। মিথ্যা তথ্যের আবেদন বাতিল হবে এবং সনদও বাতিল হবে।\nরাউন্ড ১ — প্রাথমিক বাছাই: VOSB টিম আবেদন অনুমোদন করে, তারপর ফাইনালের জন্য সেরা স্টার্টআপগুলো বেছে নেয়। যারা নির্বাচিত হবে না, তারা পরের ব্যাচে আবার চেষ্টা করতে পারবেন।\nরাউন্ড ২ — ফাইনাল: নির্বাচিত স্টার্টআপগুলো জনগণের ভোটের জন্য প্রকাশ হয়। প্রতিটি মানুষ সীমিত সংখ্যক স্টার্টআপে একবার করে ভোট দিতে পারবেন। ভুয়া বা কেনা ভোট বাতিল হবে।\nএরপর প্রতিটি ফাইনালিস্ট বিচারকদের সামনে পিচ করবে; বিচারকরা ১০০-এর মধ্যে নম্বর দেবেন।\nচূড়ান্ত স্কোর = বিচারকদের নম্বর + জনগণের ভোট (ব্যাচ পেজে দেখানো অনুপাতে)।\nঅনুমোদিত প্রতিটি স্টার্টআপ অংশগ্রহণ সনদ পাবে, ফাইনালে নির্বাচিত না হলেও। বিজয়ীরা বিজয়ী সুবিধাও পাবে।\nVOSB টিমের সিদ্ধান্ত চূড়ান্ত।',
  prize_en = 'Media coverage to 30K+ people, product soft launch, company listing for funding and a verified certificate.',
  prize_bn = '৩০ হাজার+ মানুষের কাছে মিডিয়া কভারেজ, প্রোডাক্ট সফট লঞ্চ, ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং ও যাচাইযোগ্য সনদ।'
where year = 2027 and not is_sample;

-- The Sample batch: practice area with example applications (all owned by the admin account, never public)
update public.comp_batches set
  is_sample = true, published = false, deleted_at = null, stage = 'reviewing',
  name_en = 'Sample Batch (practice — never public)', name_bn = 'নমুনা ব্যাচ (প্র্যাকটিস — কখনো পাবলিক নয়)',
  summary_en = 'A practice batch so you can see how everything works. It is never shown to the public.',
  summary_bn = 'কীভাবে সব কাজ করে তা বোঝার জন্য একটি প্র্যাকটিস ব্যাচ। এটি কখনো পাবলিকে দেখানো হয় না।',
  about_en = E'This is the SAMPLE batch. Try everything here safely: nothing is public. The practice notifications go only to your own account.\n\n1. Applications tab: filter "Preliminary: to decide", open a startup, press "Select for final" or "Not selected".\n2. Judging tab: enter marks for a finalist.\n3. Results tab: pick winners and create certificates.\n4. Overview tab: change the stage and see what each stage does.\n\nWhen you are done, you can delete this batch (it goes to Trash and can be restored).',
  about_bn = E'এটি নমুনা (SAMPLE) ব্যাচ। এখানে নিরাপদে সব চেষ্টা করে দেখুন: কিছুই পাবলিক নয়। প্র্যাকটিসের নোটিফিকেশন শুধু আপনার নিজের অ্যাকাউন্টে যাবে।\n\n১. Applications ট্যাব: "Preliminary: to decide" ফিল্টার দিন, একটি স্টার্টআপ খুলে "Select for final" বা "Not selected" চাপুন।\n২. Judging ট্যাব: ফাইনালিস্টের নম্বর দিন।\n৩. Results ট্যাব: বিজয়ী বেছে সনদ তৈরি করুন।\n৪. Overview ট্যাব: ধাপ বদলে দেখুন প্রতিটি ধাপে কী হয়।\n\nশেষে এই ব্যাচটি মুছে ফেলতে পারেন (Trash-এ যাবে, ফিরিয়ে আনা যায়)।',
  rules_en = E'Practice only.\nNothing here is public.',
  rules_bn = E'শুধু প্র্যাকটিসের জন্য।\nএখানকার কিছুই পাবলিক নয়।',
  prize_en = 'Practice batch — no real prize.', prize_bn = 'প্র্যাকটিস ব্যাচ — আসল কোনো পুরস্কার নেই।'
where slug = 'fall-bravo-2026';

do $$
declare b uuid; uid uuid; a uuid; c record;
begin
  select id into b from public.comp_batches where slug = 'fall-bravo-2026' and is_sample;
  select id into uid from auth.users where email = 'rakib@voiceofstartup.bd';
  if b is null or uid is null or exists (select 1 from public.comp_applications where batch_id = b) then return; end if;
  insert into public.comp_applications (batch_id, user_id, status, prelim, startup_name, tagline, idea, stage, industry, division, district, founder_name, phone, submitted_at, approved_at, votes_count, review_note, prelim_note, prelim_at) values
    (b, uid, 'submitted',         'pending',      'Sample · GreenCart',   'Fresh vegetables to your door',   'Sample startup: farm-to-door vegetable delivery. Use it to practise reviewing an application.', 'idea',    'agritech',  'Dhaka',      'Dhaka',      'Sample Founder 1', '01700000001', now() - interval '3 days', null, 0, null, null, null),
    (b, uid, 'under_review',      'pending',      'Sample · PayEasy',     'Simple payments for small shops', 'Sample startup: QR payments for neighbourhood shops.', 'running', 'fintech',   'Chattogram', 'Chattogram', 'Sample Founder 2', '01700000002', now() - interval '3 days', null, 0, null, null, null),
    (b, uid, 'changes_requested', 'pending',      'Sample · AgroLink',    'Connecting farmers and buyers',   'Sample startup: marketplace for farmers. The admin asked for changes.', 'idea', 'agritech', 'Rajshahi', 'Rajshahi', 'Sample Founder 3', '01700000003', now() - interval '2 days', null, 0, 'Please add your team members and a short pitch video link.', null, null),
    (b, uid, 'approved',          'pending',      'Sample · EduBridge',   'Learning for every village',      'Sample startup: low-data video lessons. Approved, waiting for the preliminary decision.', 'running', 'edtech', 'Khulna', 'Khulna', 'Sample Founder 4', '01700000004', now() - interval '2 days', now() - interval '1 day', 0, null, null, null),
    (b, uid, 'approved',          'pending',      'Sample · HealthPlus',  'Doctor on your phone',            'Sample startup: telemedicine for rural areas. Approved, waiting for the preliminary decision.', 'scaling', 'healthtech', 'Sylhet', 'Sylhet', 'Sample Founder 5', '01700000005', now() - interval '2 days', now() - interval '1 day', 0, null, null, null),
    (b, uid, 'approved',          'selected',     'Sample · RiverLogix',  'Smarter river cargo',             'Sample startup: tracking and booking for river cargo. Selected for the final.', 'scaling', 'logistics', 'Barishal', 'Barishal', 'Sample Founder 6', '01700000006', now() - interval '2 days', now() - interval '1 day', 120, null, 'Great traction — welcome to the final!', now() - interval '12 hours'),
    (b, uid, 'approved',          'selected',     'Sample · SolarSathi',  'Rooftop solar for homes',         'Sample startup: easy installment plans for rooftop solar. Selected for the final.', 'running', 'cleantech', 'Rangpur', 'Rangpur', 'Sample Founder 7', '01700000007', now() - interval '2 days', now() - interval '1 day', 85, null, null, now() - interval '12 hours'),
    (b, uid, 'approved',          'not_selected', 'Sample · TeaTrail',    'Tea tourism app',                 'Sample startup: guides for tea-garden trips. Not selected this time.', 'idea', 'travel', 'Sylhet', 'Moulvibazar', 'Sample Founder 8', '01700000008', now() - interval '2 days', now() - interval '1 day', 0, null, 'Nice idea — build more traction and try the next batch.', now() - interval '12 hours'),
    (b, uid, 'waitlist',          'pending',      'Sample · CodeKids',    'Coding classes for children',     'Sample startup: weekend coding clubs. On the waiting list.', 'idea', 'edtech', 'Dhaka', 'Dhaka', 'Sample Founder 9', '01700000009', now() - interval '2 days', null, 0, 'Waiting list: we will tell you if a place opens.', null, null),
    (b, uid, 'rejected',          'pending',      'Sample · QuickLoan',   'Instant loans',                   'Sample startup: this one was not approved (example of a rejection).', 'idea', 'fintech', 'Dhaka', 'Dhaka', 'Sample Founder 10', '01700000010', now() - interval '2 days', null, 0, 'We could not verify the business details.', null, null);
  -- example judge marks for the first finalist
  select id into a from public.comp_applications where batch_id = b and startup_name = 'Sample · RiverLogix';
  for c in select id, max_points from public.comp_criteria where batch_id = b and active loop
    insert into public.comp_scores (application_id, criterion_id, points, note) values (a, c.id, round(c.max_points * 0.8, 1), null) on conflict do nothing;
  end loop;
  perform public._comp_recalc(a);
end $$;
