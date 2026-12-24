-- update-157: get_pr_plans() also returns the company listing fee (site_settings.listing_fee, default 1000) inside "settings",
-- so the plan cards can show the free funding listing as a tick line "... (normally ৳1,000)" with the real fee.
-- Everything else in the function is unchanged (same rate limit, same plan data).
create or replace function public.get_pr_plans()
returns jsonb language plpgsql security definer set search_path = public as $$
declare cfg jsonb := public._sub_cfg(); on_ boolean := coalesce((public._sub_cfg() ->> 'enabled')::boolean, false); r jsonb := '[]'::jsonb; fee numeric;
begin
  if auth.uid() is null and not public.rl_hit('prplans', 600, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  select coalesce(nullif(regexp_replace(value #>> '{}', '[^0-9.]', '', 'g'), '')::numeric, 1000) into fee from public.site_settings where key = 'listing_fee';
  fee := coalesce(fee, 1000);
  if on_ then
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'key', p.key, 'name_bn', p.name_bn, 'name_en', p.name_en, 'tag_bn', p.tag_bn, 'tag_en', p.tag_en, 'price', p.price, 'days', p.period_days,
        'perks', p.perks, 'bulk', p.bulk, 'badge_bn', p.badge_bn, 'badge_en', p.badge_en, 'popular', p.popular, 'seats', p.seats,
        'seats_left', case when p.seats is null then null else greatest(p.seats - public._sub_seats_used(p.id), 0) end,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('svc', i ->> 'svc', 'qty', (i ->> 'qty')::int, 'name_bn', s.name_bn, 'name_en', s.name_en, 'icon', s.icon, 'price', s.price, 'unit_bn', s.unit_bn, 'unit_en', s.unit_en) order by t.ord), '[]'::jsonb)
                    from jsonb_array_elements(p.items) with ordinality t(i, ord) left join public.pr_services s on s.key = i ->> 'svc')
      ) order by p.sort, p.created_at), '[]'::jsonb)
      into r from public.pr_plans p where p.active and p.deleted_at is null;
  end if;
  return jsonb_build_object('enabled', on_, 'settings', (cfg - 'enabled') || jsonb_build_object('listing_fee', fee), 'plans', r);
end $$;
