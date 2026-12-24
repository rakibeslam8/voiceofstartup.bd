-- update-153: put the Premium "1 company listing for funding free (normally 1000)" perk back.
-- At 24 Dec 07:36 Dhaka the owner saved the Premium plan from an admin screen that was opened before update-152, so the saved perk list (old copy) replaced the new one.
-- His other change in that save (a "hiring" item) is kept. Same safe statement as update-152 (adds the line only if it is missing).
update public.pr_plans
   set perks = jsonb_build_array(jsonb_build_object(
         'bn', '১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং (সাধারণ মূল্য ৳১,০০০)',
         'en', '1 company listing for funding — free (normally ৳1,000)')) || coalesce(perks, '[]'::jsonb)
 where key = 'premium' and deleted_at is null
   and not exists (select 1 from jsonb_array_elements(coalesce(perks, '[]'::jsonb)) e where e->>'en' like '1 company listing for funding%');
