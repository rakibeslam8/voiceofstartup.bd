-- update-237 (30 Dec 2026): article orders and top story placements run by themselves.
-- A scheduled writing task reads _pr_auto_queue() and saves each article with _pr_auto_save(); it goes live at 9:00 Dhaka.
-- _pr_auto_tick() (every 5 minutes) marks orders delivered when the article is live and runs paid top story slots (5 hours).
-- State is kept in pr_order_private.auto (admin-only table, already in the weekly backup).

alter table public.pr_order_private add column if not exists auto jsonb;

insert into public.site_settings (key, value) values ('pr_auto', '{"enabled": true, "publish_time": "09:00", "top_hours": 5}'::jsonb)
on conflict (key) do nothing;

create or replace function public._pr_auto_queue() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(z order by z ->> 'day', z ->> 'order_no'), '[]'::jsonb) from (
    select jsonb_build_object('order_no', o.order_no, 'service', o.service_key, 'day', min(b.day),
             'brief', o.brief - 'phone' - 'email' - 'contact' - 'name',
             'must_hold', (o.brief::text ~* '(approv|review before|before publi|অনুমোদন|পর্যালোচনা)')) z
      from pr_orders o
      join pr_bookings b on b.order_id = o.id
      left join pr_order_private v on v.order_id = o.id
     where coalesce((select (value ->> 'enabled')::boolean from site_settings where key = 'pr_auto'), false)
       and o.deleted_at is null and o.service_key in ('article', 'founder_story', 'press_release', 'combo')
       and o.pay_status = 'verified' and o.status in ('new', 'confirmed', 'in_progress') and o.delivered_url is null
       and v.auto is null
       and b.day between (now() at time zone 'Asia/Dhaka')::date - 1 and (now() at time zone 'Asia/Dhaka')::date + 1
     group by o.id
  ) q
$$;

create or replace function public._pr_auto_save(p_order_no text, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  o pr_orders; d date; pid uuid := gen_random_uuid(); sl text; hold boolean; at_ timestamptz; why text;
  tb text := btrim(p ->> 'title_bn'); te text := btrim(p ->> 'title_en');
  xb text := btrim(p ->> 'excerpt_bn'); xe text := btrim(p ->> 'excerpt_en');
  bb text := btrim(p ->> 'body_bn'); be text := btrim(p ->> 'body_en');
  cat text := p ->> 'category'; u text; host text; allowed text;
begin
  select * into o from pr_orders where order_no = p_order_no and deleted_at is null for update;
  if o.id is null or o.pay_status <> 'verified' or o.status not in ('new', 'confirmed', 'in_progress') or o.service_key not in ('article', 'founder_story', 'press_release', 'combo') then
    raise exception 'order % cannot be written', p_order_no; end if;
  if exists (select 1 from pr_order_private where order_id = o.id and auto is not null) then raise exception 'order % is already handled', p_order_no; end if;
  select min(day) into d from pr_bookings where order_id = o.id;
  if d is null then raise exception 'order has no publish date'; end if;

  -- the task could not write it (not enough facts, unlawful or misleading claim): tell the owner, write nothing
  if coalesce(p ->> 'problem', '') <> '' then
    why := left(p ->> 'problem', 400);
    insert into pr_order_private (order_id, auto) values (o.id, jsonb_build_object('state', 'problem', 'note', why))
      on conflict (order_id) do update set auto = excluded.auto, updated_at = now();
    perform public._notify(null, true, 'admin_pr_due', 'Needs you: ' || o.order_no, 'আপনার দেখা দরকার: ' || o.order_no, why, why, '/admin#/pr', jsonb_build_object('order', o.id));
    return jsonb_build_object('state', 'problem');
  end if;

  if tb is null or te is null or length(tb) not between 10 and 160 or length(te) not between 10 and 160 then raise exception 'titles must be 10-160 characters'; end if;
  if xb is null or xe is null or length(xb) not between 30 and 320 or length(xe) not between 30 and 320 then raise exception 'summaries must be 30-320 characters'; end if;
  if bb is null or be is null or length(bb) not between 600 and 30000 or length(be) not between 600 and 30000 then raise exception 'bodies must be 600-30000 characters'; end if;
  if tb !~ '[ঀ-৿]' or bb !~ '[ঀ-৿]' then raise exception 'Bangla fields must be in Bangla'; end if;
  if te ~ '[ঀ-৿]' or be ~ '[ঀ-৿]' or xe ~ '[ঀ-৿]' then raise exception 'English fields must not contain Bangla letters'; end if;
  if (tb || te || xb || xe || bb || be) ~ '<[a-zA-Z/!]' then raise exception 'no HTML'; end if;
  if cat is null or cat not in ('founder', 'business', 'tech', 'market', 'events', 'guide', 'funding', 'international', 'interview', 'lifestyle', 'opportunity') then raise exception 'bad category'; end if;
  -- every link must come from the customer's own order (or be our own site)
  allowed := lower(o.brief::text);
  for u in select m[1] from regexp_matches(bb || ' ' || be, '(https?://[^\s)\]">]+)', 'g') m loop
    host := lower(regexp_replace(u, '^https?://(www\.)?([^/?#:]+).*$', '\2'));
    if host <> 'voiceofstartup.bd' and position(host in allowed) = 0 then raise exception 'link % is not in the order', u; end if;
  end loop;

  hold := coalesce((p ->> 'hold')::boolean, false) or allowed ~ '(approv|review before|before publi|অনুমোদন|পর্যালোচনা)';
  at_ := greatest((d + coalesce((select (value ->> 'publish_time')::time from site_settings where key = 'pr_auto'), '09:00')) at time zone 'Asia/Dhaka', now());
  sl := btrim(left(regexp_replace(lower(te), '[^a-z0-9]+', '-', 'g'), 70), '-');
  if sl = '' or exists (select 1 from posts where slug = sl) then sl := coalesce(nullif(sl, ''), 'post') || '-' || substr(pid::text, 1, 4); end if;

  insert into posts (id, slug, category, status, publish_at, featured, title_bn, title_en, excerpt_bn, excerpt_en, body_bn, body_en,
                     source, author, image_url, image_alt, image_alt_bn, image_alt_en, auto_translate, tr_pro)
  values (pid, sl, cat, case when hold then 'draft' else 'published' end, at_, false, tb, te, xb, xe,
          bb || E'\n\n*এটি একটি স্পনসর্ড আর্টিকেল।*', be || E'\n\n*This is a sponsored article.*',
          'VOSB', 'VOSB Desk', 'https://www.voiceofstartup.bd/assets/pr-covers/' || pid || '.jpg', te, tb, te, false, 2);

  insert into pr_order_private (order_id, auto) values (o.id, jsonb_build_object(
      'state', case when hold then 'held' else 'scheduled' end, 'post_id', pid,
      'brand', left(coalesce(p ->> 'brand', o.brief ->> 'brand', ''), 60), 'website', left(coalesce(p ->> 'website', ''), 300), 'logo', left(coalesce(p ->> 'logo_url', ''), 500)))
    on conflict (order_id) do update set auto = excluded.auto, updated_at = now();
  update pr_orders set status = 'in_progress', updated_at = now() where id = o.id;

  why := case when hold then 'Draft ready. The customer asked to approve it first: check it, then publish from Admin > Articles.'
              else 'Article ready. It goes live ' || to_char(at_ at time zone 'Asia/Dhaka', 'DD Mon, HH12:MI AM') || '. You can edit it in Admin > Articles.' end;
  perform public._notify(null, true, 'admin_pr_due', o.order_no || ': ' || case when hold then 'waiting for approval' else 'article scheduled' end,
    o.order_no || ': ' || case when hold then 'অনুমোদনের অপেক্ষায়' else 'আর্টিকেল শিডিউল হয়েছে' end, why, why, '/admin#/pr', jsonb_build_object('order', o.id));
  return jsonb_build_object('state', case when hold then 'held' else 'scheduled' end, 'slug', sl, 'publish_at', at_);
end $$;

create or replace function public._pr_auto_done(p_order uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare o pr_orders;
begin
  update pr_orders set status = 'delivered', delivered_url = p_url, updated_at = now()
   where id = p_order and status not in ('delivered', 'cancelled', 'rejected') returning * into o;
  if o.id is null then return; end if;
  perform public._notify(o.user_id, false, 'pr_status', 'Order ' || o.order_no || ': delivered', 'অর্ডার ' || o.order_no || ': সম্পন্ন',
    'Your published link: ' || p_url, 'প্রকাশিত লিংক: ' || p_url, '/pr#orders', jsonb_build_object('order', o.id));
end $$;

create or replace function public._pr_auto_tick() returns void
language plpgsql security definer set search_path = public as $$
declare
  cfg jsonb; x record; po posts; hrs int; t time := (now() at time zone 'Asia/Dhaka')::time; d date := (now() at time zone 'Asia/Dhaka')::date;
begin
  select value into cfg from site_settings where key = 'pr_auto';
  if not coalesce((cfg ->> 'enabled')::boolean, false) then return; end if;
  hrs := coalesce((cfg ->> 'top_hours')::int, 5);

  -- articles that are live now
  for x in select o.id, o.service_key, v.auto, p.slug from pr_order_private v
             join pr_orders o on o.id = v.order_id join posts p on p.id = (v.auto ->> 'post_id')::uuid
            where v.auto ->> 'state' in ('scheduled', 'held') and p.status = 'published' and p.publish_at <= now() and not p.tr_hold
              and o.deleted_at is null loop
    if x.service_key <> 'combo' then perform public._pr_auto_done(x.id, 'https://www.voiceofstartup.bd/read/' || x.slug); end if;
    update pr_order_private set auto = x.auto || '{"state":"done"}', updated_at = now() where order_id = x.id;
  end loop;

  -- paid top story placements, one after another
  if t < coalesce((cfg ->> 'publish_time')::time, '09:00') then return; end if;
  if exists (select 1 from pr_order_private v join posts p on p.id = (v.auto ->> 'post_id')::uuid
              where v.auto ->> 'state' = 'top' and p.top_pin_until > now()) then return; end if;
  for x in select o.id, o.order_no, o.user_id, o.brief, v.auto, min(b.day) as day from pr_orders o
             join pr_bookings b on b.order_id = o.id left join pr_order_private v on v.order_id = o.id
            where o.deleted_at is null and o.service_key = 'top_story' and o.pay_status = 'verified'
              and o.status in ('new', 'confirmed', 'in_progress') and b.day between d - 1 and d
              and coalesce(v.auto ->> 'state', '') in ('', 'problem')
            group by o.id, v.auto order by min(b.day), o.created_at loop
    select * into po from posts where status = 'published' and publish_at <= now() and not tr_hold
       and slug = substring(x.brief::text from 'voiceofstartup\.bd/read/([a-z0-9-]+)');
    if po.id is null then   -- no usable link: the same customer's article that went live for them
      select p.* into po from pr_orders a join pr_order_private w on w.order_id = a.id join posts p on p.id = (w.auto ->> 'post_id')::uuid
       where a.user_id = x.user_id and a.id <> x.id and p.status = 'published' and p.publish_at <= now() and p.publish_at > now() - interval '3 days'
       order by p.publish_at desc limit 1;
    end if;
    if po.id is null then
      if x.auto is null then
        insert into pr_order_private (order_id, auto) values (x.id, '{"state":"problem","note":"no article to place"}')
          on conflict (order_id) do update set auto = excluded.auto, updated_at = now();
        perform public._notify(null, true, 'admin_pr_due', 'Needs you: ' || x.order_no, 'আপনার দেখা দরকার: ' || x.order_no,
          'Top story order has no article link that works. Star the article yourself in Admin > Articles.',
          'টপ স্টোরি অর্ডারের আর্টিকেল লিংক পাওয়া যায়নি। Admin > Articles থেকে স্টার দিন।', '/admin#/pr', jsonb_build_object('order', x.id));
      end if;
      continue;
    end if;
    perform set_config('vosb.auto_pin', '1', true);
    update posts set featured = false where id = po.id and featured;
    update posts set featured = true, top_pin_hours = hrs where id = po.id;
    perform set_config('vosb.auto_pin', '', true);
    insert into pr_order_private (order_id, auto) values (x.id, jsonb_build_object('state', 'top', 'post_id', po.id))
      on conflict (order_id) do update set auto = excluded.auto, updated_at = now();
    perform public._pr_auto_done(x.id, 'https://www.voiceofstartup.bd/read/' || po.slug);
    exit;   -- the next one starts when this slot ends
  end loop;
end $$;

-- the cover pictures to draw (only articles that are already public or go public within 36 hours)
create or replace function public.get_pr_cover_jobs() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.rl_hit('prcovers', 120, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title_bn, 'category', p.category,
            'brand', v.auto ->> 'brand', 'website', v.auto ->> 'website', 'logo', v.auto ->> 'logo')), '[]'::jsonb)
          from pr_order_private v join posts p on p.id = (v.auto ->> 'post_id')::uuid
         where v.auto ->> 'post_id' is not null and v.auto ->> 'state' <> 'top' and p.status = 'published'
           and p.publish_at between now() - interval '7 days' and now() + interval '36 hours');
end $$;

revoke all on function public._pr_auto_queue(), public._pr_auto_save(text, jsonb), public._pr_auto_done(uuid, text), public._pr_auto_tick(), public.get_pr_cover_jobs() from public, anon, authenticated;
grant execute on function public.get_pr_cover_jobs() to anon;

do $$
declare d text := pg_get_functiondef('public.trg_post_top_pin()'::regprocedure);
begin
  if position('vosb.auto_pin' in d) = 0 then
    d := replace(d, 'auth.uid() is not null and', '(auth.uid() is not null or current_setting(''vosb.auto_pin'', true) = ''1'') and');
    execute d;
  end if;
end $$;

-- top story is now a fixed 5-hour slot, so the order form no longer asks for hours
update public.pr_services set extra_fields = '[]'::jsonb, updated_at = now() where key = 'top_story';

select cron.schedule('vosb-pr-auto', '*/5 * * * *', 'select public._pr_auto_tick()');
