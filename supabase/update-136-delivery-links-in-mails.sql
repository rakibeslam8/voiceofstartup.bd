-- update-136: "delivered" notices must carry the link / details the admin entered.
-- Found 22 Dec 2026: when the admin set a PR order to Delivered and filled "Published link", the buyer's bell notice and e-mail said only
-- "Your order is complete." and never showed the link (it was only visible on the My orders page).
-- Fixes (all use the existing _notify -> notifications -> comp_mail_outbox path, so e-mail, bell and push all get the text):
--  1. admin_pr_set_order: Delivered notice includes "Your published link: <url>" (link first, so the 500-character notice cap can never cut it off).
--     If the admin adds or changes the link AFTER the order is already Delivered, the buyer gets a new notice "your published link is ready".
--  2. admin_set_company_status: "Your company is live" now includes the public company page address.
--  3. admin_comp_set_perk: "Winner perk delivered" now includes the admin's note (code, link, instructions) instead of only the startup name.
-- No old notices are re-sent (no backfill). Grants are unchanged (CREATE OR REPLACE keeps them).

create or replace function public.admin_pr_set_order(p_id uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare o public.pr_orders; n public.pr_orders; st text := nullif(p ->> 'status', ''); ps text := nullif(p ->> 'pay_status', ''); nt text := public._txt(p ->> 'admin_note', 600); du text := public._txt(p ->> 'delivered_url', 300);
        inn text := public._txt(p ->> 'internal_note', 1000); am numeric;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into o from public.pr_orders where id = p_id;
  if o.id is null then raise exception 'Order not found'; end if;
  if st is not null and st not in ('new','confirmed','in_progress','delivered','cancelled','rejected') then raise exception 'bad status'; end if;
  if ps is not null and ps not in ('none','pending','verified','rejected') then raise exception 'bad payment status'; end if;
  if du is not null and du !~* '^https?://' then raise exception 'Delivered link must start with https://'; end if;
  if (ps = 'rejected' or st = 'rejected') and nt is null and o.admin_note is null then raise exception 'Please write the reason for the buyer'; end if;
  if p ? 'amount' then
    am := nullif(p ->> 'amount', '')::numeric;
    if am is not null and (am < 0 or am > 100000000) then raise exception 'bad amount'; end if;
    if o.pay_status = 'verified' and am is distinct from o.amount then raise exception 'The payment is already verified — amount cannot change'; end if;
  else am := o.amount; end if;
  update public.pr_orders set
    status = coalesce(st, case when ps = 'verified' and status = 'new' then 'confirmed' end, status), pay_status = coalesce(ps, pay_status), amount = am,
    admin_note = case when p ? 'admin_note' then nt else admin_note end,
    delivered_url = case when p ? 'delivered_url' then du else delivered_url end,
    paid_at = case when ps = 'verified' then now() when ps in ('pending','rejected','none') then null else paid_at end,
    verified_by = case when ps = 'verified' then lower(auth.jwt() ->> 'email') when ps in ('pending','rejected','none') then null else verified_by end,
    updated_at = now()
  where id = p_id returning * into n;
  if ps = 'verified' and o.pay_status <> 'verified' and coalesce(n.amount, 0) = 0 then
    if st is null or st = o.status then
      perform public._notify(o.user_id, false, 'pr_status', 'Order ' || o.order_no || ': confirmed', 'অর্ডার ' || o.order_no || ': নিশ্চিত', 'Your order is free of cost, so no payment is needed. Our team will start now.', 'আপনার অর্ডারটি বিনামূল্যে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম এখন কাজ শুরু করবে।', '/pr#orders', jsonb_build_object('order', o.id));
    end if;
  elsif ps = 'verified' and o.pay_status <> 'verified' then
    perform public._notify(o.user_id, false, 'pr_paid', 'Payment confirmed: ' || o.order_no, 'পেমেন্ট নিশ্চিত: ' || o.order_no, 'We received your payment for ' || o.service_name_en || '. Our team will start now.', 'আপনার ' || o.service_name_bn || '-এর পেমেন্ট পেয়েছি। আমাদের টিম কাজ শুরু করবে।', '/pr#orders', jsonb_build_object('order', o.id));
  elsif ps = 'rejected' and o.pay_status <> 'rejected' then
    perform public._notify(o.user_id, false, 'pr_pay_rejected', 'Payment could not be verified: ' || o.order_no, 'পেমেন্ট যাচাই করা যায়নি: ' || o.order_no, coalesce(nt, 'Please send the correct payment details again.'), coalesce(nt, 'অনুগ্রহ করে সঠিক পেমেন্ট তথ্য আবার দিন।'), '/pr#orders', jsonb_build_object('order', o.id));
  end if;
  if p ? 'internal_note' then
    insert into public.pr_order_private (order_id, internal_note) values (p_id, inn) on conflict (order_id) do update set internal_note = excluded.internal_note, updated_at = now();
  end if;
  if o.kind = 'quote' and o.amount is null and n.amount is not null then
    perform public._notify(o.user_id, false, 'pr_quote', 'Your quote is ready: ' || o.order_no, 'আপনার কোটেশন তৈরি: ' || o.order_no, '৳' || n.amount::text || ' for ' || o.service_name_en || '. Open My orders to pay.', '৳' || n.amount::text || ' — ' || o.service_name_bn || '। পেমেন্ট করতে “আমার অর্ডার” দেখুন।', '/pr#orders', jsonb_build_object('order', o.id));
  end if;
  if st is not null and st <> o.status and st in ('confirmed','in_progress','delivered','cancelled','rejected') then
    perform public._notify(o.user_id, false, 'pr_status', 'Order ' || o.order_no || ': ' || replace(st, '_', ' '), 'অর্ডার ' || o.order_no || ': ' || case st when 'confirmed' then 'নিশ্চিত' when 'in_progress' then 'কাজ চলছে' when 'delivered' then 'সম্পন্ন' when 'cancelled' then 'বাতিল' else 'গৃহীত হয়নি' end,
      case when st = 'delivered' and n.delivered_url is not null then 'Your published link: ' || n.delivered_url || E'\n' else '' end
        || coalesce(nt, case when st = 'delivered' then 'Your order is complete.' else 'The status of your order was updated.' end),
      case when st = 'delivered' and n.delivered_url is not null then 'প্রকাশিত লিংক: ' || n.delivered_url || E'\n' else '' end
        || coalesce(nt, case when st = 'delivered' then 'আপনার অর্ডার সম্পন্ন হয়েছে।' else 'আপনার অর্ডারের অবস্থা আপডেট হয়েছে।' end), '/pr#orders', jsonb_build_object('order', o.id));
  elsif du is not null and du is distinct from o.delivered_url and n.status = 'delivered' then
    -- the order was already Delivered and the admin added or changed the link afterwards: tell the buyer
    perform public._notify(o.user_id, false, 'pr_status', 'Order ' || o.order_no || ': your published link is ready', 'অর্ডার ' || o.order_no || ': আপনার প্রকাশিত লিংক প্রস্তুত',
      'Your published link: ' || du, 'প্রকাশিত লিংক: ' || du, '/pr#orders', jsonb_build_object('order', o.id));
  end if;
  return jsonb_build_object('id', n.id, 'status', n.status, 'pay_status', n.pay_status, 'amount', n.amount);
exception when unique_violation then raise exception 'Another active order already uses this Transaction ID';
end $function$;

create or replace function public.admin_set_company_status(p_id uuid, p_status text, p_note text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare c public.companies; base text; s text; i int := 1; note text := public._txt(p_note, 2000); own uuid; reg text; waived boolean;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('submitted', 'in_review', 'changes_requested', 'rejected', 'published', 'suspended', 'draft') then raise exception 'bad status'; end if;
  if p_status in ('changes_requested', 'rejected') and note is null then raise exception 'Please write a note for the applicant'; end if;
  select * into c from public.companies where id = p_id;
  if c.id is null then raise exception 'Company not found'; end if;
  s := c.slug;
  if p_status = 'published' then
    if c.name is null or c.description is null then raise exception 'Name and description are required before publishing'; end if;
    waived := coalesce((select (data ->> 'fee_waived')::boolean from public.admin_meta where scope = 'company' and ref_id = p_id), false);
    if not waived and not exists (select 1 from public.listing_payments where company_id = p_id and status = 'verified') then
      raise exception 'Verify the listing payment first (or waive the fee) before publishing';
    end if;
    if s is null then
      base := left(trim(both '-' from regexp_replace(lower(c.name), '[^a-z0-9]+', '-', 'g')), 60);
      if char_length(base) < 3 then base := 'company-' || left(replace(p_id::text, '-', ''), 8); end if;
      s := base;
      while exists (select 1 from public.companies where slug = s and id <> p_id) loop i := i + 1; s := base || '-' || i; end loop;
    end if;
  end if;
  select reg_type, owner_id into reg, own from public.company_private where company_id = p_id;
  update public.companies set status = p_status, slug = s, registered = (reg is distinct from 'not_registered'),
    published_at = case when p_status = 'published' and published_at is null then now() else published_at end
  where id = p_id;
  update public.company_private set review_note = case when p_status = 'published' then coalesce(note, null) else coalesce(note, review_note) end where company_id = p_id;
  if p_status in ('published', 'changes_requested', 'rejected', 'suspended', 'in_review') then
    perform public._notify(own, false, 'company_' || p_status,
      case p_status when 'published' then 'Your company is live' when 'changes_requested' then 'Changes requested' when 'rejected' then 'Application not approved' when 'suspended' then 'Listing paused' else 'Review started' end,
      case p_status when 'published' then 'আপনার কোম্পানি লাইভ হয়েছে' when 'changes_requested' then 'কিছু পরিবর্তন দরকার' when 'rejected' then 'আবেদন অনুমোদিত হয়নি' when 'suspended' then 'লিস্টিং সাময়িক বন্ধ' else 'রিভিউ শুরু হয়েছে' end,
      case when p_status = 'published' and s is not null then 'Your company page: https://www.voiceofstartup.bd/company/' || s || E'\n' else '' end || coalesce(note, coalesce(c.name, '')),
      case when p_status = 'published' and s is not null then 'আপনার কোম্পানির পেজ: https://www.voiceofstartup.bd/company/' || s || E'\n' else '' end || coalesce(note, coalesce(c.name, '')),
      '/account', jsonb_build_object('company', p_id));
  end if;
  return jsonb_build_object('id', p_id, 'status', p_status, 'slug', s);
end $function$;

create or replace function public.admin_comp_set_perk(p_app uuid, p_key text, p_done boolean, p_note text default null::text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare a public.comp_applications; pn text; pnote text := public._txt(p_note, 300);
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found then raise exception 'Application not found'; end if;
  if p_key !~ '^[a-z][a-z0-9_]{1,30}$' then raise exception 'bad perk'; end if;
  if not exists (select 1 from public.comp_batches b, jsonb_array_elements(b.perks) e where b.id = a.batch_id and e ->> 'key' = p_key) then raise exception 'This perk is not part of the batch'; end if;
  insert into public.comp_app_perks (application_id, perk_key, done, note, done_at) values (p_app, p_key, coalesce(p_done, false), pnote, case when coalesce(p_done, false) then now() end)
  on conflict (application_id, perk_key) do update set done = excluded.done, note = excluded.note, done_at = case when excluded.done then coalesce(public.comp_app_perks.done_at, now()) end;
  select e ->> 'en' into pn from public.comp_batches b, jsonb_array_elements(b.perks) e where b.id = a.batch_id and e ->> 'key' = p_key;
  if coalesce(p_done, false) then
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'perk', 'Delivered: ' || coalesce(pn, p_key), 'প্রদান সম্পন্ন: ' || coalesce(pn, p_key), pnote, pnote);
    perform public._notify(a.user_id, false, 'comp_update', 'Winner perk delivered: ' || coalesce(pn, p_key), 'বিজয়ী সুবিধা সম্পন্ন: ' || coalesce(pn, p_key),
      a.startup_name || case when pnote is not null then E'\n' || pnote else '' end, a.startup_name || case when pnote is not null then E'\n' || pnote else '' end, '/competition#/my');
  end if;
  return jsonb_build_object('ok', true);
end $function$;
