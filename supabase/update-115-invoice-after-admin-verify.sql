-- update-115: invoices only after an ADMIN verifies the payment (TrxID),
-- "invoice follows" line in the payment-submitted mails, one certificate mail, clearer investment text.
-- Rules: no backfill, no resend of old mails.

-- helper that patches one function's source and fails loudly if nothing changed
create or replace function pg_temp._patch(p_fn text, p_old text, p_new text) returns void language plpgsql as $f$
declare d text; n text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = p_fn;
  if d is null then raise exception 'function % not found', p_fn; end if;
  n := replace(d, p_old, p_new);
  if n = d then raise exception 'nothing to change in % for %', p_fn, left(p_old, 40); end if;
  execute n;
end $f$;

-- 1) Invoice only when an admin is the person who verified the payment.
create or replace function public.trg_inv_pay() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  begin
    -- coupon / free / automatic changes and SQL-editor edits are not "an admin verified the TrxID": no invoice
    if not public.is_admin() then return null; end if;
    v := case tg_table_name when 'pr_orders' then public._inv_from_pr(new.id) when 'pr_sub_periods' then public._inv_from_period(new.id)
              when 'listing_payments' then public._inv_from_listing(new.id) when 'comp_applications' then public._inv_from_comp(new.id) end;
    if v is not null then perform public._invoice_enqueue(v); end if;
  exception when others then raise warning 'invoice (% %): %', tg_table_name, new.id, sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.trg_inv_pay() from public, anon, authenticated;

-- 2) "Your invoice will be e-mailed after verification" in every payment-submitted notice
select pg_temp._patch('trg_pr_buyer_notify', $a$We will match the transaction and confirm it shortly.'$a$, $a$We will match the transaction and confirm it shortly. Your invoice will be e-mailed after our team verifies the payment.'$a$);
select pg_temp._patch('trg_pr_buyer_notify', $a$ট্রানজেকশন মিলিয়ে খুব শিগগির নিশ্চিত করা হবে।'$a$, $a$ট্রানজেকশন মিলিয়ে খুব শিগগির নিশ্চিত করা হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।'$a$);
select pg_temp._patch('trg_listing_payment_notify', $a$We will verify it shortly.'$a$, $a$We will verify it shortly. Your invoice will be e-mailed after our team verifies the payment.'$a$);
select pg_temp._patch('trg_listing_payment_notify', $a$খুব শিগগির যাচাই করা হবে।'$a$, $a$খুব শিগগির যাচাই করা হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।'$a$);
select pg_temp._patch('trg_sub_period_notify', $a$We will confirm it shortly and your month starts right after.'$a$, $a$We will confirm it shortly and your month starts right after. Your invoice will be e-mailed after our team verifies the payment.'$a$);
select pg_temp._patch('trg_sub_period_notify', $a$খুব শিগগির নিশ্চিত করা হবে, তারপর আপনার মাস শুরু হবে।'$a$, $a$খুব শিগগির নিশ্চিত করা হবে, তারপর আপনার মাস শুরু হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।'$a$);
-- competition: only when a payment is waiting to be checked
select pg_temp._patch('comp_save_application', $a$'We will review it and update you in My Competition.'$a$, $a$'We will review it and update you in My Competition.' || case when a.pay_status = 'pending' then ' Your invoice will be e-mailed after our team verifies your payment.' else '' end$a$);
select pg_temp._patch('comp_save_application', $a$'আমরা রিভিউ করে "আমার প্রতিযোগিতা"-তে জানাব।'$a$, $a$'আমরা রিভিউ করে "আমার প্রতিযোগিতা"-তে জানাব।' || case when a.pay_status = 'pending' then ' আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।' else '' end$a$);
select pg_temp._patch('_mail_comp_compose', $a$replace(d.intro, '{s}', st)$a$, $a$replace(d.intro, '{s}', st) || case when k = 'application received' and bo ilike '%invoice will be e-mailed%' then E'\n\nYour invoice will be e-mailed after our team verifies your payment.' else '' end$a$);

-- 3) Certificates: ONE mail, sent only when the certificate exists (it carries the PDF)
select pg_temp._patch('_mail_comp_compose', $a$Your finalist certificate is ready in My competition.$a$, $a$Your finalist certificate follows in a separate e-mail with the PDF attached, and it is also in My competition.$a$);
select pg_temp._patch('_mail_comp_compose', $a$Your participation certificate is ready in My competition.$a$, $a$Your participation certificate follows in a separate e-mail with the PDF attached, and it is also in My competition.$a$);
select pg_temp._patch('_mail_comp_compose', $a$Your winner certificate is ready in My competition.$a$, $a$Your winner certificate follows in a separate e-mail with the PDF attached, and it is also in My competition.$a$);

-- 4) Investment: say clearly that VOSB verification comes next
select pg_temp._patch('_mail_default', $a$The investment record has been confirmed. You can see it in your account.$a$, $a$Both sides have now confirmed the investment record. Our team will check it, and you will get another e-mail when VOSB has verified it. You can see it in your account.$a$);
select pg_temp._patch('_mail_default', $a$বিনিয়োগের রেকর্ডটি নিশ্চিত করা হয়েছে। আপনার অ্যাকাউন্টে এটি দেখতে পারবেন।$a$, $a$দুই পক্ষই বিনিয়োগের রেকর্ড নিশ্চিত করেছে। আমাদের টিম এটি যাচাই করবে, VOSB যাচাই করলে আরেকটি ই-মেইল পাবেন। আপনার অ্যাকাউন্টে এটি দেখতে পারবেন।$a$);
