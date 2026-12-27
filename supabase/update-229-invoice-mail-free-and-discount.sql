-- update-229: the invoice e-mail tells the truth for free (coupon) and partly discounted orders.
-- Before: every invoice mail said "payment received" / "Thank you for your payment", even when a coupon made it free,
--         and the Bangla text was a copy of the English text.
-- Now:   free        -> "order confirmed, nothing to pay"
--        discounted  -> "payment received (BDT 500)" + what the discount saved + what was paid
--        no discount -> "payment received (BDT 1,000)"
-- English and Bangla texts are both real. The e-mail layout/PDF (PAID stamp, "Total paid") is changed in the comp-mail edge function.

create or replace function public._inv_num(n numeric, bn boolean) returns text language sql immutable set search_path = public as $$
  select case when bn then translate(t, '0123456789', '০১২৩৪৫৬৭৮৯') else t end
  from (select case when coalesce(n, 0) = trunc(coalesce(n, 0)) then to_char(coalesce(n, 0), 'FM999,999,999,990') else to_char(n, 'FM999,999,999,990.00') end as t) s
$$;
revoke all on function public._inv_num(numeric, boolean) from public, anon, authenticated;

create or replace function public._invoice_mail_text(i public.invoices, nm text)
returns table (se text, sb text, be text, bb text) language plpgsql immutable set search_path = public as $$
declare
  fn text := coalesce(nullif(btrim(nm), ''), 'there');
  tot numeric := greatest(coalesce(i.total, 0), 0); dis numeric := greatest(coalesce(i.discount, 0), 0); sub numeric := greatest(coalesce(i.subtotal, 0), 0);
  cov_e text := nullif(btrim(replace(coalesce(i.intro, ''), ' A coupon covered the full amount, so nothing was charged.', '')), '');
  cov_b text;
  who_e text := case when coalesce(i.discount_note, '') ilike '%coupon%' and coalesce(i.discount_note, '') not ilike '%prepay%' then 'Your coupon' else 'Your discount' end;
  who_b text := case when coalesce(i.discount_note, '') ilike '%coupon%' and coalesce(i.discount_note, '') not ilike '%prepay%' then 'আপনার কুপন' else 'আপনার ডিসকাউন্ট' end;
  hi_e text := 'Hello ' || fn || E',\n\n'; hi_b text := 'হ্যালো ' || fn || E',\n\n';
  end_e text := ' and a PDF copy is attached so you can save or print it. Please keep this e-mail as your record.';
  end_b text := ' সঙ্গে সংরক্ষণ বা প্রিন্ট করার জন্য পিডিএফ কপি দেওয়া আছে। অনুগ্রহ করে এই ই-মেইলটি রেখে দিন।';
begin
  cov_b := case i.kind
    when 'pr' then 'এটি আপনার পিআর অর্ডার ' || coalesce(i.ref_no, '') || '-এর জন্য।'
    when 'subscription' then 'এটি আপনার মাসিক প্ল্যান (' || coalesce(i.ref_no, '') || ')-এর জন্য।'
    when 'listing' then 'এটি আপনার কোম্পানির লিস্টিং ফি-এর জন্য।'
    when 'competition' then 'এটি ন্যাশনাল স্টার্টআপ কম্পিটিশনের এন্ট্রি ফি-এর জন্য।'
    else null end;
  if tot <= 0 then
    se := 'Invoice ' || i.invoice_no || ' — order confirmed, nothing to pay';
    sb := 'ইনভয়েস ' || i.invoice_no || ' — অর্ডার নিশ্চিত, কিছু দিতে হয়নি';
    be := hi_e || 'Good news, there was nothing to pay this time. ' || coalesce(cov_e || ' ', '') || who_e || ' covered the full price (BDT ' || public._inv_num(sub, false) || '), so nothing was charged.'
       || E'\n\nYour invoice is below as a record of your order (it shows BDT 0 to pay),' || end_e;
    bb := hi_b || 'সুখবর, এবার আপনাকে কোনো টাকা দিতে হয়নি। ' || coalesce(cov_b || ' ', '') || who_b || ' পুরো মূল্য (' || public._inv_num(sub, true) || ' টাকা) কভার করেছে, তাই কিছু কাটা হয়নি।'
       || E'\n\nআপনার অর্ডারের রেকর্ড হিসেবে ইনভয়েসটি নিচে দেওয়া হলো (পরিশোধযোগ্য ০ টাকা),' || end_b;
  elsif dis > 0 then
    se := 'Invoice ' || i.invoice_no || ' — payment received (BDT ' || public._inv_num(tot, false) || ')';
    sb := 'ইনভয়েস ' || i.invoice_no || ' — পেমেন্ট পাওয়া গেছে (' || public._inv_num(tot, true) || ' টাকা)';
    be := hi_e || 'Thank you for your payment of BDT ' || public._inv_num(tot, false) || '. ' || coalesce(cov_e || ' ', '') || who_e || ' saved you BDT ' || public._inv_num(dis, false) || ' (price BDT ' || public._inv_num(sub, false) || ', you paid BDT ' || public._inv_num(tot, false) || ').'
       || E'\n\nYour invoice is below,' || end_e;
    bb := hi_b || 'আপনার ' || public._inv_num(tot, true) || ' টাকার পেমেন্টের জন্য ধন্যবাদ। ' || coalesce(cov_b || ' ', '') || who_b || ' আপনার ' || public._inv_num(dis, true) || ' টাকা বাঁচিয়েছে (মূল্য ' || public._inv_num(sub, true) || ' টাকা, আপনি দিয়েছেন ' || public._inv_num(tot, true) || ' টাকা)।'
       || E'\n\nআপনার ইনভয়েস নিচে দেওয়া হলো,' || end_b;
  else
    se := 'Invoice ' || i.invoice_no || ' — payment received (BDT ' || public._inv_num(tot, false) || ')';
    sb := 'ইনভয়েস ' || i.invoice_no || ' — পেমেন্ট পাওয়া গেছে (' || public._inv_num(tot, true) || ' টাকা)';
    be := hi_e || 'Thank you for your payment of BDT ' || public._inv_num(tot, false) || '. ' || coalesce(cov_e, '') || E'\n\nYour invoice is below,' || end_e;
    bb := hi_b || 'আপনার ' || public._inv_num(tot, true) || ' টাকার পেমেন্টের জন্য ধন্যবাদ। ' || coalesce(cov_b, '') || E'\n\nআপনার ইনভয়েস নিচে দেওয়া হলো,' || end_b;
  end if;
  return next;
end $$;
revoke all on function public._invoice_mail_text(public.invoices, text) from public, anon, authenticated;

create or replace function public._invoice_enqueue(p_id uuid) returns boolean language plpgsql security definer set search_path = public, auth as $$
declare i public.invoices; em text; fn text; t record;
begin
  begin
    select * into i from public.invoices where id = p_id;
    if not found or i.user_id is null then return false; end if;
    select lower(email) into em from auth.users where id = i.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return false; end if;
    if exists (select 1 from public.profiles where id = i.user_id and disabled_at is not null) then return false; end if;
    if not public._user_mail_on('orders') then return false; end if;
    if exists (select 1 from public.comp_mail_outbox where invoice_id = p_id) then return false; end if;
    fn := coalesce(public._mail_first(i.bill_name), 'there');
    select * into t from public._invoice_mail_text(i, fn);
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, invoice_id)
    values (i.user_id, em, t.se, t.sb, t.be, t.bb, i.link, 'invoice', 'queued', 'invoice', p_id);
    return true;
  exception when others then
    raise warning 'invoice mail %: %', p_id, sqlerrm; return false;
  end;
end $$;

-- the owner's "send me samples" preview uses the same text
do $$
declare d text; d2 text;
begin
  d := pg_get_functiondef('public.admin_mail_test_all()'::regprocedure);
  d2 := regexp_replace(d, 'values \(auth\.uid\(\), em, ''\[PREVIEW\] Invoice ''.*?inv\.id\);',
    E'select auth.uid(), em, ''[PREVIEW] '' || t.se, ''[প্রিভিউ] '' || t.sb, t.be, t.bb, inv.link, ''invoice'', ''queued'', ''invoice'', inv.id from public._invoice_mail_text(inv, nm) t;', 's');
  if d2 = d then raise exception 'admin_mail_test_all: invoice preview text not found'; end if;
  execute d2;
end $$;
