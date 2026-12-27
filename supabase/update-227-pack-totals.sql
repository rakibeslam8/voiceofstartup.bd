-- update-227: "My subscription" shows the WHOLE pack too: how many the customer got, used in total, and lost to expiry
-- (owner request, 27 Dec 2026). _sub_month_state returns pack = [{svc, qty, used, expired}] for monthly packs;
-- sub_my passes it on as m_pack. expired = shares of the finished months minus what was used before this month.

create or replace function public._sub_month_state(q public.pr_sub_periods, d date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare mm int := case when q.monthly and coalesce(q.months, 1) > 1 then q.months else 1 end;
        md int; k int := 0; ms date; me date; it jsonb; e jsonb; svc text; qty int; n int; items jsonb := '[]'::jsonb; used jsonb := '{}'::jsonb; nxt jsonb := '[]'::jsonb; pack jsonb := '[]'::jsonb; n2 int;
begin
  if q.start_day is null or q.end_day is null then return null; end if;
  if mm > 1 then
    md := greatest(q.days / mm, 1);
    k := least(greatest((d - q.start_day) / md, 0), mm - 1);
    ms := q.start_day + k * md;
    me := case when k = mm - 1 then q.end_day else ms + md - 1 end;
  else
    ms := q.start_day; me := q.end_day;
  end if;
  for e in select x from jsonb_array_elements(q.items) x loop
    it := e;
    svc := it ->> 'svc';
    qty := case when jsonb_typeof(it -> 'qty') = 'number' then (it ->> 'qty')::int end;
    if mm > 1 and qty is not null and svc is distinct from 'funding_listing' then
      it := jsonb_set(it, '{qty}', to_jsonb(public._sub_month_quota(qty, k, mm)));
    end if;
    items := items || jsonb_build_array(it);
  end loop;
  if mm > 1 and k < mm - 1 then
    for e in select x from jsonb_array_elements(q.items) x loop
      it := e; svc := it ->> 'svc';
      continue when svc is not distinct from 'funding_listing';
      qty := case when jsonb_typeof(it -> 'qty') = 'number' then (it ->> 'qty')::int end;
      if qty is not null then it := jsonb_set(it, '{qty}', to_jsonb(public._sub_month_quota(qty, k + 1, mm))); end if;
      nxt := nxt || jsonb_build_array(it);
    end loop;
  end if;
  if mm > 1 then
    -- whole pack: what the customer got, used in total, and lost because earlier months ended unused
    for e in select x from jsonb_array_elements(q.items) x loop
      svc := e ->> 'svc';
      continue when svc is not distinct from 'funding_listing';
      select coalesce(sum(o.qty), 0)::int into n from public.pr_orders o where o.sub_period_id = q.id and o.service_key = svc and o.deleted_at is null and o.status not in ('cancelled', 'rejected');
      if jsonb_typeof(e -> 'qty') = 'number' then
        qty := (e ->> 'qty')::int; n2 := 0;
        if k > 0 then
          select coalesce(sum(o.qty), 0)::int into n2 from public.pr_orders o where o.sub_period_id = q.id and o.service_key = svc and o.deleted_at is null and o.status not in ('cancelled', 'rejected') and (o.created_at at time zone 'Asia/Dhaka')::date < ms;
        end if;
        pack := pack || jsonb_build_array(jsonb_build_object('svc', svc, 'qty', qty, 'used', n, 'expired', greatest((qty * k) / mm - n2, 0)));
      else
        pack := pack || jsonb_build_array(jsonb_build_object('svc', svc, 'qty', null, 'used', n, 'expired', 0));
      end if;
    end loop;
  end if;
  for svc, n in
    select o.service_key, sum(o.qty)::int from public.pr_orders o
     where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled', 'rejected')
       and (mm = 1 or ((k = 0 or (o.created_at at time zone 'Asia/Dhaka')::date >= ms) and (k = mm - 1 or (o.created_at at time zone 'Asia/Dhaka')::date <= me)))
     group by 1
  loop
    used := used || jsonb_build_object(svc, n);
  end loop;
  return jsonb_build_object('monthly', mm > 1, 'idx', k, 'of', mm, 'start', ms, 'end', me, 'items', items, 'used', used, 'next', nxt, 'next_start', me + 1, 'pack', pack);
end $$;


create or replace function public.sub_my()
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare r jsonb;
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('submy', 300, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'sub_no', s.sub_no, 'status', s.status, 'plan_id', s.plan_id, 'plan_key', s.plan_key, 'plan_name_bn', s.plan_name_bn, 'plan_name_en', s.plan_name_en,
      'price', s.price, 'bulk', (select c.bulk from public.pr_custom_plans c where c.sub_id = s.id and c.deleted_at is null limit 1), 'created_at', s.created_at, 'brief', s.brief, 'admin_note', s.admin_note,
      'periods', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'cycle', q.cycle, 'start', q.start_day, 'end', q.end_day, 'days', q.days, 'months', q.months, 'list_price', q.list_price, 'price', q.price, 'pay_status', q.pay_status, 'pay_method', q.pay_method,
                    'trx_id', q.trx_id, 'admin_note', q.admin_note, 'perks', q.perks, 'created_at', q.created_at, 'coupon', q.coupon_code, 'discount', q.discount, 'base_price', q.base_price,
                    'monthly', coalesce((ms.st ->> 'monthly')::boolean, false),
                    'm_idx', ms.st -> 'idx', 'm_of', ms.st -> 'of', 'm_start', ms.st -> 'start', 'm_end', ms.st -> 'end', 'm_next', ms.st -> 'next', 'm_next_start', ms.st -> 'next_start', 'm_pack', ms.st -> 'pack',
                    'items', case when coalesce((ms.st ->> 'monthly')::boolean, false) then ms.st -> 'items' else q.items end,
                    'used', (case when coalesce((ms.st ->> 'monthly')::boolean, false) then ms.st -> 'used'
                                  else (select coalesce(jsonb_object_agg(x.service_key, x.n), '{}'::jsonb) from (select o.service_key, sum(o.qty)::int n from public.pr_orders o where o.sub_period_id = q.id and o.deleted_at is null and o.status not in ('cancelled','rejected') group by 1) x) end)
                            || jsonb_build_object('funding_listing', (select count(*)::int from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)),
                    'svcs', (select coalesce(jsonb_object_agg(sv.key, jsonb_build_object('name_bn', sv.name_bn, 'name_en', sv.name_en, 'icon', sv.icon)), '{}'::jsonb) from public.pr_services sv where sv.key in (select i ->> 'svc' from jsonb_array_elements(q.items) i)),
                    'listing_codes', (select coalesce(jsonb_agg(jsonb_build_object('code', c.code, 'used', exists (select 1 from public.listing_payments lp where lp.coupon_code = c.code and lp.status in ('pending','verified')), 'expires', c.expires_at) order by c.created_at), '[]'::jsonb) from public.pr_coupons c where c.note = 'sublist:' || q.id::text and c.deleted_at is null)
                  ) order by q.cycle desc), '[]'::jsonb)
                  from public.pr_sub_periods q
                  cross join lateral (select public._sub_month_state(q, least(greatest((now() at time zone 'Asia/Dhaka')::date, q.start_day), q.end_day)) as st) ms
                  where q.sub_id = s.id and q.status = 'open'),
      'orders', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'order_no', o.order_no, 'service_key', o.service_key, 'name_bn', o.service_name_bn, 'name_en', o.service_name_en, 'qty', o.qty, 'status', o.status,
                    'delivered_url', o.delivered_url, 'created_at', o.created_at, 'period', o.sub_period_id,
                    'dates', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.pr_bookings b where b.order_id = o.id)) order by o.created_at desc), '[]'::jsonb)
                  from public.pr_orders o where o.sub_id = s.id and o.deleted_at is null)
    ) order by s.created_at desc), '[]'::jsonb) into r
  from public.pr_subscriptions s where s.user_id = auth.uid() and s.deleted_at is null;
  return r;
end $function$;
