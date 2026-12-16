-- update-117: gentle reminders for things a member started but did not finish (new from now on, no backfill):
--  * company listing saved as a draft and not sent for review (3 days, then once more after 7 days)
--  * PR order form started and not sent (2 days, then once more)
--  * PR order with a price but no payment yet (3 days, then once more)
--  * investment record waiting for this person's confirmation (3 days, then once more)
-- Runs once a day at 10:00 Dhaka. Each reminder is an editable e-mail kind in Mail center. Items that are already
-- waiting today are marked "seeded" so nobody gets an old-news e-mail.

create table if not exists public.member_nudges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  kind text not null,
  ref_id uuid not null,
  step int not null default 1,
  seeded boolean not null default false,
  created_at timestamptz not null default now(),
  unique (kind, ref_id, step)
);
alter table public.member_nudges enable row level security;
revoke all on public.member_nudges from public, anon, authenticated;
create index if not exists member_nudges_user_idx on public.member_nudges (user_id, created_at desc);

create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

select pg_temp._patch('_user_mail_cat', $a$'pr_pay_rejected','pr_quote') then 'orders'$a$, $a$'pr_pay_rejected','pr_quote','nudge_pr_draft','nudge_pr_quote') then 'orders'$a$);
select pg_temp._patch('_user_mail_cat', $a$'invest_toggle','chat_message') then 'company'$a$, $a$'invest_toggle','chat_message','nudge_company_draft','nudge_investment') then 'company'$a$);
select pg_temp._patch('_mail_kind_defs', $a$('adm_admin_daily', 'Daily reminder (08:30)', 'admin')$a$, $a$('adm_admin_daily', 'Daily reminder (08:30)', 'admin'), ('nudge_company_draft', 'Reminder: finish your company listing', 'company'), ('nudge_pr_draft', 'Reminder: PR order form not sent', 'orders'), ('nudge_pr_quote', 'Reminder: PR order waiting for payment', 'orders'), ('nudge_investment', 'Reminder: investment waiting for your confirmation', 'company')$a$);
select pg_temp._patch('_mail_default', $a$) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$, $a$,
    ($q$nudge_company_draft$q$, $q$Finish your company listing on VOSB$q$, $q$VOSB-তে আপনার কোম্পানির তালিকা সম্পূর্ণ করুন$q$, $q$You started a company listing a few days ago, but it has not been sent for review yet.

It only takes a few minutes to finish. Once our team approves it, your company becomes visible to investors, customers and partners in the VOSB directory.

Open your account and press “Continue” to pick up where you stopped.$q$, $q$আপনি কয়েকদিন আগে কোম্পানির তালিকা শুরু করেছিলেন, কিন্তু এটি এখনও পর্যালোচনার জন্য পাঠানো হয়নি।

শেষ করতে মাত্র কয়েক মিনিট লাগবে। আমাদের টিম অনুমোদন করলে VOSB ডিরেক্টরিতে বিনিয়োগকারী, গ্রাহক ও অংশীদাররা আপনার কোম্পানি দেখতে পাবেন।

আপনার অ্যাকাউন্ট খুলে “Continue” চাপুন, যেখানে থেমেছিলেন সেখান থেকে শুরু করুন।$q$, $q$Company$q$, $q$কোম্পানি$q$),
    ($q$nudge_pr_draft$q$, $q$Your PR order is not sent yet$q$, $q$আপনার পিআর অর্ডার এখনও পাঠানো হয়নি$q$, $q$You started a PR / advertising order but did not send it. Your details are saved, so you can finish it in a minute.

Open the PR page to continue, or ignore this e-mail if you no longer need it.$q$, $q$আপনি একটি পিআর/বিজ্ঞাপন অর্ডার শুরু করেছিলেন, কিন্তু পাঠাননি। আপনার তথ্য সংরক্ষিত আছে, তাই এক মিনিটেই শেষ করতে পারবেন।

চালিয়ে যেতে পিআর পেজ খুলুন, আর দরকার না হলে এই ই-মেইল উপেক্ষা করুন।$q$, $q$Order$q$, $q$অর্ডার$q$),
    ($q$nudge_pr_quote$q$, $q$Your PR order is waiting for payment$q$, $q$আপনার পিআর অর্ডার পেমেন্টের অপেক্ষায়$q$, $q$Your PR order has a price, but we have not received the payment yet. Our team starts the work as soon as the payment is confirmed.

Open My orders to pay. If you have a question about the price, write to us in the help chat.$q$, $q$আপনার পিআর অর্ডারের মূল্য ঠিক করা আছে, কিন্তু পেমেন্ট এখনও পাইনি। পেমেন্ট নিশ্চিত হলেই আমাদের টিম কাজ শুরু করবে।

পেমেন্ট করতে ‘আমার অর্ডার’ খুলুন। মূল্য নিয়ে প্রশ্ন থাকলে হেল্প চ্যাটে লিখুন।$q$, $q$Order$q$, $q$অর্ডার$q$),
    ($q$nudge_investment$q$, $q$An investment is waiting for your confirmation$q$, $q$একটি বিনিয়োগ আপনার নিশ্চিতকরণের অপেক্ষায়$q$, $q$An investment record has been waiting for your confirmation for a few days. Please open your account and confirm it if the details are correct, or cancel it if they are not.

Our team can only verify the record after both sides confirm.$q$, $q$একটি বিনিয়োগের রেকর্ড কয়েকদিন ধরে আপনার নিশ্চিতকরণের অপেক্ষায় আছে। তথ্য ঠিক থাকলে অ্যাকাউন্ট খুলে নিশ্চিত করুন, ঠিক না থাকলে বাতিল করুন।

দুই পক্ষ নিশ্চিত করার পরই আমাদের টিম রেকর্ডটি যাচাই করতে পারবে।$q$, $q$Details$q$, $q$বিস্তারিত$q$)
  ) v(kind, se, sb, be, bb, lab_en, lab_bn) where v.kind = p_kind$a$);
select pg_temp._patch('_mail_samples', $a$) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$, $a$,
    (85, $q$nudge_company_draft$q$, $q$Finish your company listing: Sample Foods Ltd$q$, $q$কোম্পানির তালিকা সম্পূর্ণ করুন: Sample Foods Ltd$q$, $q$Sample Foods Ltd · saved on 12 Dec, not sent for review yet.$q$, $q$Sample Foods Ltd · ১২ ডিসেম্বর সংরক্ষিত, এখনও পর্যালোচনায় পাঠানো হয়নি।$q$, $q$/account#companies$q$),
    (86, $q$nudge_pr_draft$q$, $q$Your PR order is not sent yet: Sponsored story$q$, $q$আপনার পিআর অর্ডার পাঠানো হয়নি: Sponsored story$q$, $q$Sponsored story · saved on 13 Dec.$q$, $q$Sponsored story · ১৩ ডিসেম্বর সংরক্ষিত।$q$, $q$/pr$q$),
    (87, $q$nudge_pr_quote$q$, $q$Waiting for payment: PR-2612-00007$q$, $q$পেমেন্টের অপেক্ষায়: PR-2612-00007$q$, $q$Sponsored story · ৳4,500 is waiting for your payment.$q$, $q$Sponsored story · ৳4,500 পেমেন্টের অপেক্ষায়।$q$, $q$/pr#orders$q$),
    (88, $q$nudge_investment$q$, $q$Investment waiting for your confirmation$q$, $q$বিনিয়োগ আপনার নিশ্চিতকরণের অপেক্ষায়$q$, $q$৳5,00,000 · Sample Foods Ltd$q$, $q$৳5,00,000 · Sample Foods Ltd$q$, $q$/account$q$)
  ) v(ord, kind, ti_en, ti_bn, bo_en, bo_bn, link)$a$);

create or replace function public.member_nudge_tick(p_seed boolean default false) returns int
language plpgsql security definer set search_path = public, auth as $$
declare n int := 0; cap int := case when p_seed then 100000 else 40 end; r record; ok boolean;
begin
  -- 1) company drafts
  for r in select c.id, c.name, cp.owner_id uid, c.updated_at,
             (select coalesce(max(m.step), 0) from public.member_nudges m where m.kind = 'nudge_company_draft' and m.ref_id = c.id) st,
             (select max(m.created_at) from public.member_nudges m where m.kind = 'nudge_company_draft' and m.ref_id = c.id) last_at
           from public.companies c join public.company_private cp on cp.company_id = c.id
           where c.status = 'draft' and c.deleted_at is null and cp.owner_id is not null and c.updated_at <= now() - interval '3 days' order by c.updated_at loop
    exit when n >= cap;
    if r.st = 0 or (r.st = 1 and r.last_at <= now() - interval '7 days') then
      if p_seed then
        insert into public.member_nudges (user_id, kind, ref_id, step, seeded) select r.uid, 'nudge_company_draft', r.id, s, true from generate_series(1, 2) s on conflict do nothing; n := n + 1;
      elsif exists (select 1 from public.profiles where id = r.uid and disabled_at is null) then
        insert into public.member_nudges (user_id, kind, ref_id, step) values (r.uid, 'nudge_company_draft', r.id, r.st + 1) on conflict do nothing;
        if found then
          perform public._notify(r.uid, false, 'nudge_company_draft', 'Finish your company listing: ' || coalesce(r.name, 'your company'), 'কোম্পানির তালিকা সম্পূর্ণ করুন: ' || coalesce(r.name, 'আপনার কোম্পানি'),
            coalesce(r.name, 'Your company') || ' · saved on ' || to_char(r.updated_at at time zone 'Asia/Dhaka', 'DD Mon') || ', not sent for review yet.', coalesce(r.name, 'আপনার কোম্পানি') || ' · ' || to_char(r.updated_at at time zone 'Asia/Dhaka', 'DD Mon') || '-এ সংরক্ষিত, এখনও পর্যালোচনায় পাঠানো হয়নি।',
            '/account#companies', jsonb_build_object('company', r.id, 'nudge', true));
          n := n + 1;
        end if;
      end if;
    end if;
  end loop;
  -- 2) PR order form started, not sent
  for r in select d.id, d.user_id uid, coalesce(d.service_name_en, 'PR service') svc, d.updated_at,
             (select coalesce(max(m.step), 0) from public.member_nudges m where m.kind = 'nudge_pr_draft' and m.ref_id = d.id) st,
             (select max(m.created_at) from public.member_nudges m where m.kind = 'nudge_pr_draft' and m.ref_id = d.id) last_at
           from public.pr_order_drafts d
           where d.submitted_at is null and d.deleted_at is null and d.user_id is not null and d.updated_at <= now() - interval '2 days' order by d.updated_at loop
    exit when n >= cap;
    if r.st = 0 or (r.st = 1 and r.last_at <= now() - interval '7 days') then
      if p_seed then
        insert into public.member_nudges (user_id, kind, ref_id, step, seeded) select r.uid, 'nudge_pr_draft', r.id, s, true from generate_series(1, 2) s on conflict do nothing; n := n + 1;
      elsif exists (select 1 from public.profiles where id = r.uid and disabled_at is null) then
        insert into public.member_nudges (user_id, kind, ref_id, step) values (r.uid, 'nudge_pr_draft', r.id, r.st + 1) on conflict do nothing;
        if found then
          perform public._notify(r.uid, false, 'nudge_pr_draft', 'Your PR order is not sent yet: ' || r.svc, 'আপনার পিআর অর্ডার পাঠানো হয়নি: ' || r.svc,
            r.svc || ' · saved on ' || to_char(r.updated_at at time zone 'Asia/Dhaka', 'DD Mon') || '.', r.svc || ' · ' || to_char(r.updated_at at time zone 'Asia/Dhaka', 'DD Mon') || '-এ সংরক্ষিত।', '/pr', jsonb_build_object('draft', r.id, 'nudge', true));
          n := n + 1;
        end if;
      end if;
    end if;
  end loop;
  -- 3) PR order with a price but no payment
  for r in select o.id, o.user_id uid, o.order_no, coalesce(o.service_name_en, 'PR service') svc, o.amount, o.updated_at,
             (select coalesce(max(m.step), 0) from public.member_nudges m where m.kind = 'nudge_pr_quote' and m.ref_id = o.id) st,
             (select max(m.created_at) from public.member_nudges m where m.kind = 'nudge_pr_quote' and m.ref_id = o.id) last_at
           from public.pr_orders o
           where o.deleted_at is null and o.user_id is not null and o.status = 'new' and o.pay_status = 'none' and coalesce(o.amount, 0) > 0 and o.updated_at <= now() - interval '3 days' order by o.updated_at loop
    exit when n >= cap;
    if r.st = 0 or (r.st = 1 and r.last_at <= now() - interval '7 days') then
      if p_seed then
        insert into public.member_nudges (user_id, kind, ref_id, step, seeded) select r.uid, 'nudge_pr_quote', r.id, s, true from generate_series(1, 2) s on conflict do nothing; n := n + 1;
      elsif exists (select 1 from public.profiles where id = r.uid and disabled_at is null) then
        insert into public.member_nudges (user_id, kind, ref_id, step) values (r.uid, 'nudge_pr_quote', r.id, r.st + 1) on conflict do nothing;
        if found then
          perform public._notify(r.uid, false, 'nudge_pr_quote', 'Waiting for payment: ' || r.order_no, 'পেমেন্টের অপেক্ষায়: ' || r.order_no,
            r.svc || ' · ৳' || r.amount::text || ' is waiting for your payment.', r.svc || ' · ৳' || r.amount::text || ' পেমেন্টের অপেক্ষায়।', '/pr#orders', jsonb_build_object('order', r.id, 'nudge', true));
          n := n + 1;
        end if;
      end if;
    end if;
  end loop;
  -- 4) investment waiting for this person's confirmation
  for r in select v.id, v.amount, co.name cname, case when v.investor_confirmed_at is null then v.investor_id else cp.owner_id end uid,
             (select coalesce(max(m.step), 0) from public.member_nudges m where m.kind = 'nudge_investment' and m.ref_id = v.id) st,
             (select max(m.created_at) from public.member_nudges m where m.kind = 'nudge_investment' and m.ref_id = v.id) last_at
           from public.company_investments v join public.companies co on co.id = v.company_id left join public.company_private cp on cp.company_id = v.company_id
           where v.status = 'proposed' and v.created_at <= now() - interval '3 days' and (v.investor_confirmed_at is null or v.owner_confirmed_at is null) order by v.created_at loop
    exit when n >= cap;
    continue when r.uid is null;
    if r.st = 0 or (r.st = 1 and r.last_at <= now() - interval '7 days') then
      if p_seed then
        insert into public.member_nudges (user_id, kind, ref_id, step, seeded) select r.uid, 'nudge_investment', r.id, s, true from generate_series(1, 2) s on conflict do nothing; n := n + 1;
      elsif exists (select 1 from public.profiles where id = r.uid and disabled_at is null) then
        insert into public.member_nudges (user_id, kind, ref_id, step) values (r.uid, 'nudge_investment', r.id, r.st + 1) on conflict do nothing;
        if found then
          perform public._notify(r.uid, false, 'nudge_investment', 'Investment waiting for your confirmation', 'বিনিয়োগ আপনার নিশ্চিতকরণের অপেক্ষায়',
            '৳' || r.amount::text || ' · ' || coalesce(r.cname, ''), '৳' || r.amount::text || ' · ' || coalesce(r.cname, ''), '/account', jsonb_build_object('investment', r.id, 'nudge', true));
          n := n + 1;
        end if;
      end if;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.member_nudge_tick(boolean) from public, anon, authenticated;

-- items already waiting today are marked as seeded (nobody gets an e-mail about old news)
select public.member_nudge_tick(true);

select cron.schedule('vosb-nudges', '0 4 * * *', 'select public.member_nudge_tick()');
