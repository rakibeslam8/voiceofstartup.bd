-- update-241: e-mails around ordered articles and top story (called by _pr_auto_tick every 5 minutes).
-- Owner: one mail per published article, per top story start, per approval wait and per problem.
-- Customer: only for the extra weekly top story slots, a mail when a slot has finished.
create or replace function public._pr_auto_mail() returns void
language plpgsql security definer set search_path = public, auth as $fn$
declare x record; em text; nm text; sj text; be text; bb text; u text;
  d date := (now() at time zone 'Asia/Dhaka')::date; day_ text := to_char(now() at time zone 'Asia/Dhaka', 'DD Mon YYYY');
  t time := (now() at time zone 'Asia/Dhaka')::time;
  pt time := coalesce((select (value ->> 'publish_time')::time from site_settings where key = 'pr_auto'), '09:00');
begin
  for x in select v.order_id, o.order_no, o.user_id, v.auto, p.title_bn, p.title_en, p.slug, p.status as pstatus, p.publish_at, p.top_pin_until
             from pr_order_private v join pr_orders o on o.id = v.order_id left join posts p on p.id = (v.auto ->> 'post_id')::uuid
            where o.deleted_at is null loop
    u := 'https://www.voiceofstartup.bd/read/' || coalesce(x.slug, '');
    if x.auto ->> 'state' = 'done' and not (x.auto ? 'mailed') and x.pstatus = 'published' then
      if public._admin_mail('Published (' || day_ || '): ' || x.order_no,
           'This article was published today (' || day_ || ').' || E'\n\n' || x.order_no || E'\n' || x.title_bn || E'\n' || x.title_en || E'\n\nLink: ' || u,
           '/admin#/pr', 'prpub_' || x.order_no) then
        update pr_order_private set auto = auto || '{"mailed":true}', updated_at = now() where order_id = x.order_id; end if;
    elsif x.auto ->> 'state' = 'held' and not (x.auto ? 'told_hold') and x.pstatus = 'draft' then
      if public._admin_mail('Waiting for your approval: ' || x.order_no,
           'The customer asked for approval, so this article is saved as a draft. It will be published only after you approve it in Admin > Articles.' || E'\n\n' || x.order_no || E'\n' || x.title_bn || E'\n' || x.title_en,
           '/admin#/posts', 'prhold_' || x.order_no) then
        update pr_order_private set auto = auto || '{"told_hold":true}', updated_at = now() where order_id = x.order_id; end if;
    elsif x.auto ->> 'state' = 'problem' and not (x.auto ? 'told_problem') then
      if public._admin_mail('Needs you: ' || x.order_no,
           'This order could not be completed automatically: ' || coalesce(x.auto ->> 'note', 'unknown reason') || E'\n\n' || x.order_no,
           '/admin#/pr', 'prbad_' || x.order_no) then
        update pr_order_private set auto = auto || '{"told_problem":true}', updated_at = now() where order_id = x.order_id; end if;
    elsif x.auto ->> 'state' = 'top' and x.top_pin_until > now() and x.auto ->> 'mailed_pin' is distinct from x.top_pin_until::text then
      if public._admin_mail('Top story live (' || day_ || '): ' || x.order_no,
           'Top story is on until ' || to_char(x.top_pin_until at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM') || '.' || E'\n\n' || x.order_no || E'\n' || x.title_bn || E'\n\nLink: ' || u,
           '/admin#/pr', 'prtop_' || x.order_no) then
        update pr_order_private set auto = auto || jsonb_build_object('mailed_pin', x.top_pin_until::text), updated_at = now() where order_id = x.order_id; end if;
    end if;

    if x.auto ? 'tell_at' and (x.auto ->> 'tell_at')::timestamptz <= now() then
      update pr_order_private set auto = auto - 'tell_at', updated_at = now() where order_id = x.order_id;
      select lower(a.email) into em from auth.users a where a.id = x.user_id;
      select public._mail_first(full_name) into nm from profiles where id = x.user_id;
      sj := 'Your top story is complete: ' || x.order_no;
      be := 'Hello ' || coalesce(nullif(nm, ''), 'there') || E',\n\nToday your article ran as the top story on our homepage for 5 hours, and that slot is now complete (order ' || x.order_no || E').\n\n' || u || E'\n\nThank you for being with us.\n\nWarm regards,\nVoice of Startup Bangladesh team';
      bb := 'প্রিয় ' || coalesce(nullif(nm, ''), 'বন্ধু') || E',\n\nআজ আপনার আর্টিকেল আমাদের হোমপেজের টপ স্টোরিতে ৫ ঘণ্টা ছিল, এই পর্বটি সম্পন্ন হয়েছে (অর্ডার ' || x.order_no || E')।\n\n' || u || E'\n\nআমাদের সঙ্গে থাকার জন্য ধন্যবাদ।\n\nশুভেচ্ছান্তে,\nভয়েস অব স্টার্টআপ বাংলাদেশ টিম';
      perform public._notify(x.user_id, false, 'pr_status', 'Top story complete: ' || x.order_no, 'টপ স্টোরি সম্পন্ন: ' || x.order_no, u, u, '/pr#orders', jsonb_build_object('email', 'false'));
      if em is not null and public._user_mail_on('orders') then
        insert into comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind)
        values (x.user_id, em, sj, 'আপনার টপ স্টোরি সম্পন্ন: ' || x.order_no, be, bb, '/pr#orders', 'order', 'queued', 'pr_top_done');
      end if;
      perform public._admin_mail('Top story complete (' || day_ || '): ' || x.order_no, 'The 5-hour top story slot is complete and the customer has been told.' || E'\n\n' || x.order_no || E'\n\nLink: ' || u, '/admin#/pr', 'prtopdone_' || x.order_no);
    end if;
  end loop;

  -- problems with orders that are due
  for x in select o.order_no, o.service_key, o.pay_status, v.auto, min(b.day) as day from pr_orders o
             join pr_bookings b on b.order_id = o.id left join pr_order_private v on v.order_id = o.id
            where o.deleted_at is null and o.service_key in ('article', 'founder_story', 'press_release', 'combo', 'top_story')
              and o.status in ('new', 'confirmed', 'in_progress') and b.day between d and d + 1
            group by o.order_no, o.service_key, o.pay_status, v.auto loop
    if x.pay_status is distinct from 'verified' then
      perform public._admin_mail('Payment not verified: ' || x.order_no, x.order_no || ' is booked for ' || to_char(x.day, 'DD Mon') || ' but the payment is not verified, so it will not be published.', '/admin#/pr', 'prpay_' || x.order_no);
    elsif x.auto is null and x.service_key <> 'top_story' and x.day = d and t >= pt then
      perform public._admin_mail('Not written yet: ' || x.order_no, x.order_no || ' was due today at ' || to_char(pt, 'HH12:MI AM') || ' but no article has been written.', '/admin#/pr', 'prmiss_' || x.order_no);
    end if;
  end loop;
end $fn$;
revoke all on function public._pr_auto_mail() from public, anon, authenticated;

do $mig$
declare d text := pg_get_functiondef('public._pr_auto_tick'::regproc);
begin
  if position('_pr_auto_mail' in d) = 0 then
    d := replace(d, $a$  if t < coalesce((cfg ->> 'publish_time')::time, '09:00') then return; end if;$a$, $b$  perform public._pr_auto_mail();
  if t < coalesce((cfg ->> 'publish_time')::time, '09:00') then return; end if;$b$);
    d := replace(d, $a$x.auto || jsonb_build_object('repeat',$a$, $b$x.auto || jsonb_build_object('tell_at', now() + hrs * interval '1 hour', 'repeat',$b$);
    if position('_pr_auto_mail' in d) = 0 or position('tell_at' in d) = 0 then raise exception 'patch failed'; end if;
    execute d;
  end if;
end $mig$;

-- today's first Jutopia slot: tell the customer when it ends
update public.pr_order_private v set auto = v.auto || jsonb_build_object('tell_at', p.top_pin_until)
  from public.pr_orders o, public.posts p
 where o.id = v.order_id and o.order_no = 'PR-2612-0104' and p.id = (v.auto ->> 'post_id')::uuid and p.top_pin_until > now() and not (v.auto ? 'tell_at');
