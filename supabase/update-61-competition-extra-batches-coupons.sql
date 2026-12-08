-- (APPLIED live 8 Dec 2026)
-- 8 Dec 2026 — competition: extra / urgent batches, clone setup, coupons for the entry fee
-- (applied live in parts 61a, 61b)

-------------------------------------------------------------------- 61a · extra / urgent batches
alter table public.comp_batches add column if not exists kind text not null default 'regular';
alter table public.comp_batches drop constraint if exists comp_batches_kind_chk;
alter table public.comp_batches add constraint comp_batches_kind_chk check (kind in ('regular', 'extra'));
-- only the six regular slots of a year are unique; an extra / urgent batch can sit in any season
alter table public.comp_batches drop constraint if exists comp_batches_year_season_tier_key;
create unique index if not exists comp_batches_slot_uq on public.comp_batches (year, season, tier) where kind = 'regular';

-- copy the application form + judging marks of one batch into a NEW batch (no applications yet)
create or replace function public.admin_comp_clone_setup(p_from uuid, p_to uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nf int; nc int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from = p_to then raise exception 'Choose a different batch to copy from'; end if;
  if not exists (select 1 from public.comp_batches where id = p_from) or not exists (select 1 from public.comp_batches where id = p_to) then raise exception 'Batch not found'; end if;
  if exists (select 1 from public.comp_applications where batch_id = p_to) then raise exception 'This batch already has applications — its form can no longer be replaced'; end if;
  perform set_config('app.comp_copy', '1', true);
  delete from public.comp_form_fields where batch_id = p_to;
  delete from public.comp_criteria where batch_id = p_to;
  insert into public.comp_form_fields (batch_id, key, section, type, label_en, label_bn, help_en, help_bn, options, required, core, active, public_answer, sort, max_len)
    select p_to, key, section, type, label_en, label_bn, help_en, help_bn, options, required, core, active, public_answer, sort, max_len from public.comp_form_fields where batch_id = p_from;
  get diagnostics nf = row_count;
  insert into public.comp_criteria (batch_id, key, name_en, name_bn, desc_en, desc_bn, max_points, sort, active)
    select p_to, key, name_en, name_bn, desc_en, desc_bn, max_points, sort, active from public.comp_criteria where batch_id = p_from;
  get diagnostics nc = row_count;
  perform set_config('app.comp_copy', '', true);
  return jsonb_build_object('fields', nf, 'criteria', nc);
end $$;
revoke all on function public.admin_comp_clone_setup(uuid, uuid) from public, anon;
grant execute on function public.admin_comp_clone_setup(uuid, uuid) to authenticated;

-------------------------------------------------------------------- 61b · coupons for the entry fee
alter table public.pr_coupons drop constraint if exists pr_coupons_scope_check;
alter table public.pr_coupons add constraint pr_coupons_scope_check check (scope in ('pr', 'listing', 'all', 'competition'));
alter table public.comp_applications add column if not exists coupon_code text, add column if not exists pay_discount numeric not null default 0, add column if not exists pay_base numeric;
create index if not exists comp_apps_coupon_idx on public.comp_applications (coupon_code) where coupon_code is not null;

-- one coupon check for PR, company listing AND competition (target 'comp:<batch slug>'). Scope 'all' keeps meaning PR + listing only.
create or replace function public._coupon_check(p_uid uuid, p_code text, p_target text, p_base numeric)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare cc text := upper(btrim(coalesce(p_code, ''))); cd public.pr_coupons; used int; usedu int; disc numeric; keys_ok boolean; ok boolean; is_comp boolean := coalesce(p_target, '') like 'comp:%';
begin
  if cc = '' then return jsonb_build_object('coupon', null, 'discount', 0, 'error', null); end if;
  select * into cd from public.pr_coupons where code = cc and deleted_at is null;
  if cd.id is null or not cd.active then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_invalid'); end if;
  keys_ok := cd.service_keys is null or cardinality(cd.service_keys) = 0 or p_target = any(cd.service_keys);
  ok := case cd.scope when 'listing' then p_target = 'listing' when 'competition' then is_comp and keys_ok when 'pr' then p_target <> 'listing' and not is_comp and keys_ok else not is_comp and keys_ok end;
  if not ok then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_not_for_service'); end if;
  if cd.starts_at is not null and cd.starts_at > now() then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_not_started'); end if;
  if cd.expires_at is not null and cd.expires_at <= now() then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_expired'); end if;
  if p_base < cd.min_amount then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_min_amount'); end if;
  select (select count(*) from public.pr_orders where coupon_code = cc and status not in ('cancelled','rejected') and deleted_at is null)
       + (select count(*) from public.listing_payments where coupon_code = cc and status in ('pending','verified'))
       + (select count(*) from public.comp_applications where coupon_code = cc and status <> 'withdrawn' and pay_status in ('pending','verified','waived')),
         (select count(*) from public.pr_orders where coupon_code = cc and user_id = p_uid and status not in ('cancelled','rejected') and deleted_at is null)
       + (select count(*) from public.listing_payments where coupon_code = cc and user_id = p_uid and status in ('pending','verified'))
       + (select count(*) from public.comp_applications where coupon_code = cc and user_id = p_uid and status <> 'withdrawn' and pay_status in ('pending','verified','waived'))
    into used, usedu;
  if cd.max_uses is not null and used >= cd.max_uses then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_used_up'); end if;
  if usedu >= cd.per_user then return jsonb_build_object('coupon', null, 'discount', 0, 'error', 'coupon_already_used'); end if;
  disc := case when cd.kind = 'percent' then round(p_base * cd.value / 100) else least(cd.value, p_base) end;
  if cd.max_discount is not null then disc := least(disc, cd.max_discount); end if;
  disc := least(greatest(disc, 0), p_base);
  return jsonb_build_object('coupon', cc, 'discount', disc, 'error', null);
end $$;
revoke all on function public._coupon_check(uuid, text, text, numeric) from public, anon, authenticated;

create or replace function public.comp_fee_quote(p_batch uuid, p_code text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b public.comp_batches; ck jsonb; disc numeric;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_user('comp_quote', 40, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  select * into b from public.comp_batches where id = p_batch and published and deleted_at is null;
  if not found then raise exception 'Batch not found'; end if;
  ck := public._coupon_check(uid, p_code, 'comp:' || b.slug, b.entry_fee);
  disc := coalesce((ck ->> 'discount')::numeric, 0);
  return jsonb_build_object('fee', b.entry_fee, 'discount', disc, 'amount', greatest(b.entry_fee - disc, 0), 'coupon', ck ->> 'coupon', 'coupon_error', ck ->> 'error');
end $$;
revoke all on function public.comp_fee_quote(uuid, text) from public, anon;
grant execute on function public.comp_fee_quote(uuid, text) to authenticated;

-- the application save: the payment step now understands a coupon (full coupon = fee waived, no payment)
create or replace function public.comp_save_application(p_batch uuid, p_app uuid, p_data jsonb, p_submit boolean default false, p_pay jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); b public.comp_batches; a public.comp_applications; isnew boolean := false;
  d jsonb := coalesce(p_data, '{}'::jsonb); cur jsonb; f record; v jsonb; cv jsonb; ans jsonb := '{}'::jsonb; core jsonb := '{}'::jsonb;
  miss text[] := '{}'; ck text[] := public._comp_core_keys(); pm text; snd text; trx text; mm jsonb; nm text; cap int;
  cc text; fee numeric; disc numeric := 0; cj jsonb; net numeric;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Please confirm your email address first'; end if;
  if not public.rl_user('comp_save', 60, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if jsonb_typeof(d) <> 'object' or octet_length(d::text) > 60000 then raise exception 'Invalid form data'; end if;
  if p_app is not null then
    select * into a from public.comp_applications where id = p_app and user_id = uid;
    if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
    select * into b from public.comp_batches where id = a.batch_id;
    if a.status not in ('draft','submitted','changes_requested') then raise exception 'This application can no longer be edited'; end if;
    if a.status = 'draft' then
      if not public._comp_open(b) then raise exception 'Applications are closed for this batch'; end if;
    elsif public._comp_stage_rank(b.stage) not between 2 and 3 then raise exception 'Editing is closed for this batch'; end if;
  else
    select * into b from public.comp_batches where id = p_batch and published;
    if not found then raise exception 'Batch not found'; end if;
    if not public._comp_open(b) then raise exception 'Applications are not open for this batch'; end if;
    if (select count(*) from public.comp_applications where batch_id = b.id and user_id = uid and status <> 'withdrawn') >= 3 then raise exception 'You can send up to 3 startups to one batch'; end if;
    isnew := true;
  end if;

  if isnew then cur := '{}'::jsonb;
  else cur := jsonb_build_object('startup_name', a.startup_name, 'tagline', a.tagline, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry, 'division', a.division, 'district', a.district,
        'applicant_type', a.applicant_type, 'founder_name', a.founder_name, 'phone', a.phone, 'logo_url', a.logo_url, 'website_url', a.website_url, 'video_url', a.video_url, 'team_members', a.team_members) || a.answers;
  end if;
  cur := cur || d;

  for f in select * from public.comp_form_fields where batch_id = b.id and active order by sort loop
    v := cur -> f.key;
    cv := public._comp_val(v, f.type, f.options, f.max_len, f.label_en);
    if cv is null or (f.type = 'checkbox' and f.required and cv <> 'true'::jsonb) then
      if f.required then miss := miss || f.label_en; end if;
    end if;
    if cv is not null then
      if f.key = any (ck) then core := core || jsonb_build_object(f.key, cv); else ans := ans || jsonb_build_object(f.key, cv); end if;
    end if;
  end loop;
  nm := core ->> 'startup_name';
  if nm is null then raise exception 'Please enter your startup name'; end if;

  begin
    if isnew then
      insert into public.comp_applications (batch_id, user_id, startup_name, tagline, idea, stage, industry, division, district, applicant_type, founder_name, phone, logo_url, website_url, video_url, team_members, answers)
      values (b.id, uid, nm, core ->> 'tagline', core ->> 'idea', core ->> 'stage', core ->> 'industry', core ->> 'division', core ->> 'district', core ->> 'applicant_type', core ->> 'founder_name', core ->> 'phone',
              core ->> 'logo_url', core ->> 'website_url', core ->> 'video_url', coalesce(core -> 'team_members', '[]'::jsonb), ans)
      returning * into a;
    else
      update public.comp_applications set startup_name = nm, tagline = core ->> 'tagline', idea = core ->> 'idea', stage = core ->> 'stage', industry = core ->> 'industry', division = core ->> 'division',
        district = core ->> 'district', applicant_type = core ->> 'applicant_type', founder_name = core ->> 'founder_name', phone = core ->> 'phone', logo_url = core ->> 'logo_url',
        website_url = core ->> 'website_url', video_url = core ->> 'video_url', team_members = coalesce(core -> 'team_members', '[]'::jsonb), answers = ans where id = a.id returning * into a;
    end if;
  exception when unique_violation then raise exception 'A startup with this name is already in this batch';
  end;

  if p_submit then
    if array_length(miss, 1) > 0 then
      return jsonb_build_object('id', a.id, 'status', a.status, 'missing', to_jsonb(miss));
    end if;
    if a.status = 'draft' and b.max_applications is not null then
      select count(*) into cap from public.comp_applications where batch_id = b.id and id <> a.id and status in ('submitted','under_review','changes_requested','approved','waitlist');
      if cap >= b.max_applications then raise exception 'This batch has reached its limit of % applications', b.max_applications; end if;
    end if;
    if b.entry_fee > 0 and a.pay_status not in ('pending','verified','waived') then
      fee := b.entry_fee; cc := upper(btrim(coalesce(p_pay ->> 'coupon', '')));
      if cc <> '' then
        perform pg_advisory_xact_lock(hashtext('prcoupon:' || cc));
        cj := public._coupon_check(uid, cc, 'comp:' || b.slug, fee);
        if cj ->> 'error' is not null then raise exception 'Coupon: %', cj ->> 'error'; end if;
        disc := coalesce((cj ->> 'discount')::numeric, 0);
      end if;
      net := greatest(fee - disc, 0);
      if cc <> '' and net <= 0 then
        -- the coupon covers the whole fee: nothing to pay, the fee is recorded as waived
        update public.comp_applications set pay_status = 'waived', pay_amount = 0, pay_method = 'coupon', pay_sender = null, pay_trx = null, pay_at = now(), pay_note = 'Coupon ' || cc,
          coupon_code = cc, pay_discount = disc, pay_base = fee where id = a.id returning * into a;
      else
        pm := p_pay ->> 'method'; trx := upper(regexp_replace(coalesce(p_pay ->> 'trx', ''), '\s', '', 'g')); snd := regexp_replace(coalesce(p_pay ->> 'sender', ''), '[\s-]', '', 'g');
        select value -> pm into mm from public.site_settings where key = 'payment_methods';
        if mm is null or coalesce((mm ->> 'enabled')::boolean, false) is not true then raise exception 'Choose a payment method that is available'; end if;
        if trx !~ '^[A-Z0-9]{8,14}$' then raise exception 'Enter the Transaction ID exactly as shown in your payment SMS (letters and numbers)'; end if;
        if snd !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter the mobile number you sent money from (01XXXXXXXXX)'; end if;
        snd := regexp_replace(snd, '^\+?88', '');
        if exists (select 1 from public.listing_payments where upper(trx_id) = trx and status <> 'rejected') or exists (select 1 from public.pr_orders where upper(trx_id) = trx and pay_status in ('pending','verified')) then
          raise exception 'This Transaction ID has already been used'; end if;
        begin
          update public.comp_applications set pay_status = 'pending', pay_amount = net, pay_method = pm, pay_sender = snd, pay_trx = trx, pay_at = now(), pay_note = null,
            coupon_code = nullif(cc, ''), pay_discount = disc, pay_base = fee where id = a.id returning * into a;
        exception when unique_violation then raise exception 'This Transaction ID has already been used';
        end;
      end if;
    end if;
    if a.status in ('draft','changes_requested') then
      update public.comp_applications set status = 'submitted', submitted_at = coalesce(submitted_at, now()), review_note = case when status = 'changes_requested' then review_note else null end where id = a.id returning * into a;
      insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (b.id, a.id, 'submitted', 'Application received', 'আবেদন জমা হয়েছে',
        'The VOSB team will review it and update you here.', 'VOSB টিম রিভিউ করে এখানে আপডেট জানাবে।');
      perform public._notify(null, true, 'comp_submitted', 'New competition application: ' || a.startup_name, 'নতুন প্রতিযোগিতার আবেদন: ' || a.startup_name,
        b.name_en || case when a.pay_status = 'pending' then ' · payment to check' when a.pay_method = 'coupon' then ' · fee waived by coupon ' || coalesce(a.coupon_code, '') else '' end,
        b.name_bn || case when a.pay_status = 'pending' then ' · পেমেন্ট যাচাই বাকি' when a.pay_method = 'coupon' then ' · কুপনে ফি মওকুফ ' || coalesce(a.coupon_code, '') else '' end, '/admin');
      perform public._notify(uid, false, 'comp_update', 'Application received: ' || a.startup_name, 'আবেদন জমা হয়েছে: ' || a.startup_name, 'We will review it and update you in My Competition.', 'আমরা রিভিউ করে "আমার প্রতিযোগিতা"-তে জানাব।', '/competition#/my');
    end if;
  end if;
  return jsonb_build_object('id', a.id, 'status', a.status, 'pay_status', a.pay_status, 'missing', '[]'::jsonb);
end $$;
revoke all on function public.comp_save_application(uuid, uuid, jsonb, boolean, jsonb) from public, anon;
grant execute on function public.comp_save_application(uuid, uuid, jsonb, boolean, jsonb) to authenticated;

-- "My competition" also shows the coupon and the discount
do $$ declare def text; begin
  select pg_get_functiondef('public.comp_my_applications'::regproc) into def;
  if def not like '%coupon_code%' then
    def := replace(def, '''pay_status'', a.pay_status,', '''coupon_code'', a.coupon_code, ''pay_discount'', a.pay_discount, ''pay_base'', a.pay_base, ''pay_status'', a.pay_status,');
    execute def;
  end if;
end $$;

-------------------------------------------------------------------- 61c · competition customers list (admin only)
-- one row per person who applied (drafts are not counted as customers): contact, applications, money paid, coupons used
create or replace function public.admin_comp_customers()
returns table (user_id uuid, email text, full_name text, phone text, apps int, approved int, finalists int, winners int, paid numeric, waived int, discount numeric, coupons text[], batches int, first_at timestamptz, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return query
    select a.user_id, u.email::text, max(p.full_name), coalesce(max(p.phone), max(a.phone)),
      count(*) filter (where a.status <> 'draft')::int,
      count(*) filter (where a.status = 'approved')::int,
      count(*) filter (where a.prelim = 'selected' and a.status = 'approved')::int,
      count(*) filter (where a.result = 'winner')::int,
      coalesce(sum(a.pay_amount) filter (where a.pay_status = 'verified'), 0),
      count(*) filter (where a.pay_status = 'waived')::int,
      coalesce(sum(a.pay_discount) filter (where a.coupon_code is not null and a.status <> 'withdrawn' and a.pay_status in ('pending', 'verified', 'waived')), 0),
      coalesce(array_agg(distinct a.coupon_code) filter (where a.coupon_code is not null), '{}'),
      count(distinct a.batch_id)::int, min(a.created_at), max(coalesce(a.submitted_at, a.created_at))
    from public.comp_applications a
    join public.comp_batches b on b.id = a.batch_id and not b.is_sample
    left join auth.users u on u.id = a.user_id
    left join public.profiles p on p.id = a.user_id
    where a.status <> 'draft'
    group by a.user_id, u.email
    order by max(coalesce(a.submitted_at, a.created_at)) desc;
end $$;
revoke all on function public.admin_comp_customers() from public, anon;
grant execute on function public.admin_comp_customers() to authenticated;
