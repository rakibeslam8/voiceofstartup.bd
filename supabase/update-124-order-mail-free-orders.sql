-- update-124: order e-mails must match the order (owner report 16 Dec 2026).
-- A free order (Founder Story, price 0, or a coupon that covers everything) got "send you a price quote shortly" and
-- "We received your payment". Now:
--   * "order received" says what is true: free of cost / coupon covered it / amount to pay / quote request;
--   * the default intro of that mail no longer promises a quote (the order line carries the case);
--   * when the admin marks a zero-amount order as verified, the buyer gets "free of cost, no payment needed", not "payment confirmed".
-- No old mail is resent. Owner-edited texts in Mail center still win over these defaults.

create or replace function pg_temp._patch(fn regprocedure, old text, nw text) returns void language plpgsql as $f$
declare d text; d2 text;
begin
  d := pg_get_functiondef(fn);
  d2 := replace(d, old, nw);
  if d2 = d then raise exception 'patch found nothing in %', fn; end if;
  execute d2;
end $f$;

do $$
begin
  -- 1) bell text of "order received" per case (the e-mail shows it as the order line)
  perform pg_temp._patch('public.trg_pr_buyer_notify()'::regprocedure,
    $q$'We received your order for ' || ne || '. Our team will review it and tell you the next step here and by e-mail.',$q$,
    $q$case
          when new.kind = 'quote' or new.amount is null then 'We received your quote request for ' || ne || '. Our team will review your brief and send you a price quote shortly.'
          when new.amount = 0 and coalesce(new.discount, 0) > 0 then 'We received your order for ' || ne || '. Your coupon covered the full price, so nothing is charged and no payment is needed. Our team will review it and tell you the next step here and by e-mail.'
          when new.amount = 0 then 'We received your order for ' || ne || '. It is free of cost, so no payment is needed. Our team will review it and tell you the next step here and by e-mail.'
          else 'We received your order for ' || ne || '. The amount to pay is ৳' || trim_scale(new.amount)::text || '. Please open My orders to pay; our team starts work after your payment is confirmed.'
        end,$q$);
  perform pg_temp._patch('public.trg_pr_buyer_notify()'::regprocedure,
    $q$'আপনার ' || nb || ' অর্ডার পেয়েছি। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।', '/pr#orders');$q$,
    $q$case
          when new.kind = 'quote' or new.amount is null then 'আপনার ' || nb || '-এর কোটেশনের অনুরোধ পেয়েছি। আমাদের টিম ব্রিফ দেখে শিগগিরই দাম জানাবে।'
          when new.amount = 0 and coalesce(new.discount, 0) > 0 then 'আপনার ' || nb || ' অর্ডার পেয়েছি। কুপনে পুরো দাম মওকুফ হয়েছে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।'
          when new.amount = 0 then 'আপনার ' || nb || ' অর্ডার পেয়েছি। এটি বিনামূল্যে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।'
          else 'আপনার ' || nb || ' অর্ডার পেয়েছি। পরিশোধযোগ্য ৳' || trim_scale(new.amount)::text || '। পেমেন্ট করতে “আমার অর্ডার” খুলুন; পেমেন্ট নিশ্চিত হলে আমাদের টিম কাজ শুরু করবে।'
        end, '/pr#orders');$q$);

  -- 2) default intro of the "order received" e-mail: neutral (no quote promise)
  perform pg_temp._patch('public._mail_default(text)'::regprocedure,
    $q$We have received your PR / advertising order. Our team will review it and send you a price quote shortly.$q$,
    $q$Thank you for your order. We have received it, and our team will take it from here.$q$);
  perform pg_temp._patch('public._mail_default(text)'::regprocedure,
    $q$আপনার পিআর/বিজ্ঞাপন অর্ডারটি আমরা পেয়েছি। আমাদের টিম এটি পর্যালোচনা করে শিগগিরই মূল্যের প্রস্তাব পাঠাবে।$q$,
    $q$আপনার পিআর/বিজ্ঞাপন অর্ডারটি আমরা পেয়েছি। ধন্যবাদ।$q$);

  -- 3) admin verifies a zero-amount order: say "free of cost", never "payment confirmed"
  perform pg_temp._patch('public.admin_pr_set_order(uuid,jsonb)'::regprocedure,
    $q$  if ps = 'verified' and o.pay_status <> 'verified' then$q$,
    $q$  if ps = 'verified' and o.pay_status <> 'verified' and coalesce(n.amount, 0) = 0 then
    if st is null or st = o.status then
      perform public._notify(o.user_id, false, 'pr_status', 'Order ' || o.order_no || ': confirmed', 'অর্ডার ' || o.order_no || ': নিশ্চিত', 'Your order is free of cost, so no payment is needed. Our team will start now.', 'আপনার অর্ডারটি বিনামূল্যে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম এখন কাজ শুরু করবে।', '/pr#orders', jsonb_build_object('order', o.id));
    end if;
  elsif ps = 'verified' and o.pay_status <> 'verified' then$q$);
end $$;
