-- update-152: Premium plan gets a perk line (owner, 24 Dec 2026): 1 company listing for funding is free (normally the listing fee, 1000 taka).
-- Text only: shown in the plan's perk list on /pr and wherever plan perks are shown. The free listing itself is given with a 100% company-listing coupon
-- (Admin -> Ads & PR -> Coupons, scope "company listing only"), which the existing listing payment already supports.
update public.pr_plans
   set perks = jsonb_build_array(jsonb_build_object(
         'bn', '১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং (সাধারণ মূল্য ৳১,০০০)',
         'en', '1 company listing for funding — free (normally ৳1,000)')) || coalesce(perks, '[]'::jsonb)
 where key = 'premium' and deleted_at is null
   and not exists (select 1 from jsonb_array_elements(coalesce(perks, '[]'::jsonb)) e where e->>'en' like '1 company listing for funding%');
