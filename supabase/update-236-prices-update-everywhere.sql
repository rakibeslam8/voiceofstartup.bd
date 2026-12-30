-- update-236 (30 Dec 2026): change a package, service price or the listing fee once, and every place follows.
-- 1. "{plan_services}" in the monthly-plans intro is filled from the live plans.
-- 2. The company listing fee and the "company listing for funding" service price are kept equal (either one can be edited).
-- 3. Help answers and the e-paper ad text that quote the fee or the plans button name are rewritten when those change.

create or replace function public._pr_plan_services(p_lang text) returns text
language plpgsql stable security definer set search_path = public as $$
declare n int; bn boolean := p_lang = 'bn'; t record; base text[] := '{}'; extra text[] := '{}'; s text;
begin
  select count(*) into n from pr_plans where active and deleted_at is null;
  for t in
    select x.k, x.bn_name, x.en_name, count(p.id) c, array_agg(case when bn then p.name_bn else p.name_en end order by p.sort) filter (where p.id is not null) plans
      from (values ('article', 'আর্টিকেল', 'articles', 1), ('post', 'ফেসবুক পোস্ট', 'Facebook posts', 2), ('reel', 'রিলস', 'reels', 3)) x(k, bn_name, en_name, o)
      left join pr_plans p on p.active and p.deleted_at is null and exists (select 1 from jsonb_array_elements(p.items) i where i ->> 'svc' = x.k and coalesce((i ->> 'qty')::int, 0) > 0)
     group by x.k, x.bn_name, x.en_name, x.o order by x.o
  loop
    if t.c = 0 then continue; end if;
    if t.c = n then base := base || (case when bn then t.bn_name else t.en_name end);
    else extra := extra || (case when bn then array_to_string(t.plans, ' ও ') || '-এ ' || t.bn_name || 'ও' else t.en_name || ' in ' || array_to_string(t.plans, ' and ') end);
    end if;
  end loop;
  if cardinality(base) = 0 then return case when bn then 'আর্টিকেল ও ফেসবুক পোস্ট' else 'articles and Facebook posts' end; end if;
  s := case when cardinality(base) = 1 then base[1]
            else array_to_string(base[1:cardinality(base) - 1], ', ') || (case when bn then ' ও ' else ' and ' end) || base[cardinality(base)] end;
  if cardinality(extra) > 0 then
    s := s || (case when bn then ', আর ' else ', with ' end) || array_to_string(extra, case when bn then ', ' else ' and ' end);
  end if;
  return s;
end $$;

create or replace function public._pr_fill_cfg(p jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select p || jsonb_strip_nulls(jsonb_build_object(
    'intro_bn', replace(p ->> 'intro_bn', '{plan_services}', public._pr_plan_services('bn')),
    'intro_en', replace(p ->> 'intro_en', '{plan_services}', public._pr_plan_services('en'))))
$$;
revoke all on function public._pr_plan_services(text), public._pr_fill_cfg(jsonb) from public, anon, authenticated;

do $$
declare d text := pg_get_functiondef('public.get_pr_plans()'::regprocedure);
begin
  if position('_pr_fill_cfg' in d) = 0 then
    if position('(cfg - ''enabled'') ||' in d) = 0 then raise exception 'get_pr_plans has changed: patch by hand'; end if;
    execute replace(d, '(cfg - ''enabled'') ||', 'public._pr_fill_cfg(cfg - ''enabled'') ||');
  end if;
end $$;

create or replace function public._money_txt(n numeric, bn boolean) returns text
language sql immutable set search_path = public as $$
  select '৳' || case when bn then translate(to_char(n, 'FM99,999,999'), '0123456789', '০১২৩৪৫৬৭৮৯') else to_char(n, 'FM99,999,999') end
$$;

-- replace one quoted piece of text in the help answers and the e-paper ad lines
create or replace function public._quoted_text_swap(p_old text, p_new text, p_only text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(p_old, '') = '' or coalesce(p_new, '') = '' or p_old = p_new then return; end if;
  update help_faq set a_bn = replace(a_bn, p_old, p_new), a_en = replace(a_en, p_old, p_new)
   where (position(p_old in coalesce(a_bn, '')) > 0 or position(p_old in coalesce(a_en, '')) > 0)
     and (p_only = '' or coalesce(q_en, '') || ' ' || coalesce(a_en, '') || ' ' || coalesce(a_bn, '') ~* p_only);
  update ads set headline = replace(headline, p_old, p_new) where placement = 'epaper' and position(p_old in coalesce(headline, '')) > 0;
end $$;
revoke all on function public._quoted_text_swap(text, text, text), public._money_txt(numeric, boolean) from public, anon, authenticated;

create or replace function public._site_settings_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare o numeric; n numeric;
begin
  if new.key = 'listing_fee' then
    o := case when tg_op = 'UPDATE' then nullif(regexp_replace(old.value #>> '{}', '[^0-9.]', '', 'g'), '')::numeric end;
    n := nullif(regexp_replace(new.value #>> '{}', '[^0-9.]', '', 'g'), '')::numeric;
    if n > 0 and n is distinct from o then
      if o > 0 then
        perform public._quoted_text_swap(public._money_txt(o, false), public._money_txt(n, false), 'listing|লিস্টিং|তালিকাভুক্ত');
        perform public._quoted_text_swap(public._money_txt(o, true), public._money_txt(n, true), 'listing|লিস্টিং|তালিকাভুক্ত');
      end if;
      if pg_trigger_depth() = 1 then update pr_services set price = n, updated_at = now() where key = 'funding_listing' and price is distinct from n; end if;
    end if;
  elsif new.key = 'pr_subs' and tg_op = 'UPDATE' then
    perform public._quoted_text_swap(old.value ->> 'btn_bn', new.value ->> 'btn_bn');
    perform public._quoted_text_swap(old.value ->> 'btn_en', new.value ->> 'btn_en');
  end if;
  return new;
end $$;

create or replace function public._pr_service_fee_follow() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.key = 'funding_listing' and new.price > 0 and new.price is distinct from old.price and pg_trigger_depth() = 1 then
    update site_settings set value = to_jsonb(new.price::int), updated_at = now() where key = 'listing_fee';
  end if;
  return new;
end $$;
revoke all on function public._site_settings_follow(), public._pr_service_fee_follow() from public, anon, authenticated;

drop trigger if exists trg_site_settings_follow on public.site_settings;
create trigger trg_site_settings_follow after insert or update of value on public.site_settings for each row execute function public._site_settings_follow();
drop trigger if exists trg_pr_service_fee_follow on public.pr_services;
create trigger trg_pr_service_fee_follow after update of price on public.pr_services for each row execute function public._pr_service_fee_follow();

-- use the automatic words in the intro, and bring the old button name in the help answers up to date
update public.site_settings set value = jsonb_set(jsonb_set(value,
   '{intro_bn}', to_jsonb(replace(value ->> 'intro_bn', 'আর্টিকেল ও ফেসবুক পোস্ট, আর Premium-এ রিলসও', '{plan_services}'))),
   '{intro_en}', to_jsonb(replace(value ->> 'intro_en', 'articles and Facebook posts, with reels in Premium', '{plan_services}'))), updated_at = now()
 where key = 'pr_subs';
select public._quoted_text_swap('অল্প মূল্যে মাসিক সেবা নিন', value ->> 'btn_bn'), public._quoted_text_swap('Get monthly service for less', value ->> 'btn_en') from public.site_settings where key = 'pr_subs';
