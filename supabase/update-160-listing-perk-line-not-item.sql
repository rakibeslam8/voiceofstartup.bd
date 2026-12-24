-- update-160: owner: the free funding listing belongs in "Extra benefits" (tick lines), NOT in the numbered Items list (24 Dec 2026, 08:35).
-- Pro and Premium: the funding_listing item is removed from items and the tick line is put first in perks (once, idempotent).
-- Other items, prices, discounts and the existing perks ("30-day support") are kept. Already-paid subscription months are not touched.
update public.pr_plans
set items = coalesce((select jsonb_agg(i order by o) from jsonb_array_elements(items) with ordinality t(i, o) where i ->> 'svc' <> 'funding_listing'), '[]'::jsonb),
    perks = case when perks @> '[{"en":"1 company listing for funding — free (normally ৳1,000)"}]'::jsonb then perks
                 else jsonb_build_array(jsonb_build_object('bn', '১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং (সাধারণ মূল্য ৳১,০০০)', 'en', '1 company listing for funding — free (normally ৳1,000)')) || coalesce(perks, '[]'::jsonb) end,
    updated_at = now()
where key in ('pro', 'premium') and deleted_at is null;
