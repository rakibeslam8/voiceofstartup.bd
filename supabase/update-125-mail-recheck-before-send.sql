-- update-125: re-check an order e-mail against the order itself, right before it is sent (owner request 16 Dec 2026).
-- Prices change, orders become free, coupons get applied. The e-mail text is written when the order event happens,
-- and the mail goes out a little later (or much later when the daily limit is reached). So when the sender takes a queued
-- mail (status queued -> sending), a trigger now reads the order again:
--   pr_received     -> rewritten from the order as it is NOW (free / coupon / amount to pay / quote request); cancelled if the order is gone, cancelled or rejected
--   pr_quote        -> amount refreshed; cancelled if already paid / cancelled / rejected / quote withdrawn / amount 0
--   nudge_pr_quote  -> amount refreshed; cancelled if no longer waiting for payment (paid, free, cancelled, started)
-- A cancelled mail shows in Admin > Mail center with the reason. Nothing is resent. Other mail kinds are untouched.

-- one place for the "order received" wording (used by the order trigger and by the re-check)
create or replace function public._pr_received_text(p_o public.pr_orders)
returns table(en text, bn text)
language plpgsql immutable set search_path = public as $f$
declare ne text := coalesce(nullif(p_o.service_name_en, ''), 'your order'); nb text := coalesce(nullif(p_o.service_name_bn, ''), coalesce(nullif(p_o.service_name_en, ''), 'your order'));
begin
  if p_o.kind = 'quote' or p_o.amount is null then
    en := 'We received your quote request for ' || ne || '. Our team will review your brief and send you a price quote shortly.';
    bn := 'আপনার ' || nb || '-এর কোটেশনের অনুরোধ পেয়েছি। আমাদের টিম ব্রিফ দেখে শিগগিরই দাম জানাবে।';
  elsif p_o.amount = 0 and coalesce(p_o.discount, 0) > 0 then
    en := 'We received your order for ' || ne || '. Your coupon covered the full price, so nothing is charged and no payment is needed. Our team will review it and tell you the next step here and by e-mail.';
    bn := 'আপনার ' || nb || ' অর্ডার পেয়েছি। কুপনে পুরো দাম মওকুফ হয়েছে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।';
  elsif p_o.amount = 0 then
    en := 'We received your order for ' || ne || '. It is free of cost, so no payment is needed. Our team will review it and tell you the next step here and by e-mail.';
    bn := 'আপনার ' || nb || ' অর্ডার পেয়েছি। এটি বিনামূল্যে, তাই কোনো পেমেন্ট লাগবে না। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।';
  elsif p_o.pay_status = 'verified' then
    en := 'We received your order for ' || ne || ' and your payment is confirmed. Our team will review it and tell you the next step here and by e-mail.';
    bn := 'আপনার ' || nb || ' অর্ডার পেয়েছি এবং পেমেন্ট নিশ্চিত হয়েছে। আমাদের টিম দেখে পরের ধাপ এখানে ও ই-মেইলে জানাবে।';
  elsif p_o.pay_status = 'pending' then
    en := 'We received your order for ' || ne || ' and your payment details. We are checking the payment and will confirm it shortly.';
    bn := 'আপনার ' || nb || ' অর্ডার ও পেমেন্টের তথ্য পেয়েছি। আমরা পেমেন্ট যাচাই করছি, শিগগিরই নিশ্চিত করা হবে।';
  else
    en := 'We received your order for ' || ne || '. The amount to pay is ৳' || trim_scale(p_o.amount)::text || '. Please open My orders to pay; our team starts work after your payment is confirmed.';
    bn := 'আপনার ' || nb || ' অর্ডার পেয়েছি। পরিশোধযোগ্য ৳' || trim_scale(p_o.amount)::text || '। পেমেন্ট করতে “আমার অর্ডার” খুলুন; পেমেন্ট নিশ্চিত হলে আমাদের টিম কাজ শুরু করবে।';
  end if;
  return next;
end $f$;
revoke all on function public._pr_received_text(public.pr_orders) from public, anon, authenticated;

-- the order trigger now uses the helper (same texts as update-124)
create or replace function public.trg_pr_buyer_notify()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare ne text; nb text; pay boolean; t record;
begin
  begin
    if new.user_id is null or new.sub_id is not null or auth.uid() is distinct from new.user_id then return null; end if;
    ne := coalesce(nullif(new.service_name_en, ''), 'your order'); nb := coalesce(nullif(new.service_name_bn, ''), ne);
    if tg_op = 'INSERT' then
      pay := new.pay_status = 'pending';
    else
      if not (new.pay_status = 'pending' and old.pay_status is distinct from 'pending') then return null; end if;
      pay := true;
    end if;
    if pay then
      perform public._notify(new.user_id, false, 'pr_payment_sent', 'Payment received: ' || new.order_no, 'পেমেন্ট পেয়েছি: ' || new.order_no,
        'We received your payment details for ' || ne || '. We will match the transaction and confirm it shortly. Your invoice will be e-mailed after our team verifies the payment.',
        'আপনার ' || nb || ' অর্ডারের পেমেন্টের তথ্য পেয়েছি। ট্রানজেকশন মিলিয়ে খুব শিগগির নিশ্চিত করা হবে। আমাদের টিম পেমেন্ট যাচাই করার পর ইনভয়েস ই-মেইলে পাঠানো হবে।', '/pr#orders');
    else
      select * into t from public._pr_received_text(new);
      perform public._notify(new.user_id, false, 'pr_received', 'Order received: ' || new.order_no, 'অর্ডার পেয়েছি: ' || new.order_no, t.en, t.bn, '/pr#orders');
    end if;
  exception when others then null;
  end;
  return null;
end $function$;

-- the re-check, run when the sender takes the mail
create or replace function public.trg_comp_mail_precheck()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare nt record; o public.pr_orders; oid uuid; ono text; why text; be_en text; be_bn text; nm text; ov public.mail_overrides; c record; t record;
begin
  if not (old.status = 'queued' and new.status = 'sending') then return new; end if;
  if coalesce(new.notif_kind, '') not in ('pr_received', 'pr_quote', 'nudge_pr_quote') or new.notification_id is null then return new; end if;
  begin
    select title_en, title_bn, body_en, body_bn, data into nt from public.notifications where id = new.notification_id;
    if not found then return new; end if;
    begin oid := nullif(nt.data ->> 'order', '')::uuid; exception when others then oid := null; end;
    if oid is not null then select * into o from public.pr_orders where id = oid and user_id = new.user_id;
    else ono := substring(coalesce(nt.title_en, '') from '(PR-[0-9]+-[0-9]+)'); if ono is null then return new; end if; select * into o from public.pr_orders where order_no = ono and user_id = new.user_id; end if;
    if o.id is null then return new; end if;

    if new.notif_kind = 'pr_received' then
      if o.deleted_at is not null or o.status in ('cancelled', 'rejected') then why := 'the order was cancelled or rejected';
      else select * into t from public._pr_received_text(o); be_en := t.en; be_bn := t.bn; end if;
    elsif new.notif_kind = 'pr_quote' then
      if o.deleted_at is not null or o.status in ('cancelled', 'rejected') then why := 'the order was cancelled or rejected';
      elsif o.pay_status in ('pending', 'verified') then why := 'the order is already paid';
      elsif coalesce(o.amount, 0) <= 0 then why := 'the order has no amount to pay now';
      else
        be_en := '৳' || trim_scale(o.amount)::text || ' for ' || coalesce(o.service_name_en, 'your order') || '. Open My orders to pay.';
        be_bn := '৳' || trim_scale(o.amount)::text || ' — ' || coalesce(o.service_name_bn, o.service_name_en, 'আপনার অর্ডার') || '। পেমেন্ট করতে “আমার অর্ডার” দেখুন।';
      end if;
    else -- nudge_pr_quote
      if o.deleted_at is not null or o.status <> 'new' or o.pay_status <> 'none' or coalesce(o.amount, 0) <= 0 then why := 'the order no longer waits for payment';
      else
        be_en := coalesce(o.service_name_en, 'PR service') || ' · ৳' || trim_scale(o.amount)::text || ' is waiting for your payment.';
        be_bn := coalesce(o.service_name_en, 'PR service') || ' · ৳' || trim_scale(o.amount)::text || ' পেমেন্টের অপেক্ষায়।';
      end if;
    end if;

    if why is not null then
      update public.comp_mail_outbox set status = 'cancelled', error = left('Not sent: ' || why || '.', 300) where id = old.id and status = 'queued';
      return null;
    end if;

    select * into ov from public.mail_overrides where kind = new.notif_kind;
    if found and not ov.enabled then return new; end if;
    select public._mail_first(full_name) into nm from public.profiles where id = new.user_id;
    select * into c from public._mail_compose(new.notif_kind, nm, nt.title_en, nt.title_bn, be_en, be_bn, ov.subject_en, ov.subject_bn, ov.body_en, ov.body_bn);
    new.subject_en := c.se; new.subject_bn := c.sb; new.body_en := c.be; new.body_bn := c.bb;
  exception when others then
    return new;   -- never block a mail because of the check itself
  end;
  return new;
end $function$;
revoke all on function public.trg_comp_mail_precheck() from public, anon, authenticated;

create or replace trigger trg_comp_mail_precheck before update on public.comp_mail_outbox
  for each row when (old.status = 'queued' and new.status = 'sending') execute function public.trg_comp_mail_precheck();
