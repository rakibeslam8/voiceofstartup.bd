-- update-221: Premium plan now lists "e-paper coverage" as an extra benefit (a ✓ line, not counted in the "buy separately" price).
-- Data only: pr_plans.perks of the premium plan. Safe to run twice. The line sits before "30-day support". Edit the wording any time in Admin > PR > Plans > Extra benefits.
update public.pr_plans
   set perks = jsonb_build_array(
         jsonb_build_object('bn', 'ই-পেপারে কভারেজ — আপনার আর্টিকেল ভিওএসবি ই-পেপারেও ছাপা হবে',
                            'en', 'E-paper coverage: your articles are also printed in the VOSB e-paper')
       ) || coalesce((select jsonb_agg(p) from jsonb_array_elements(perks) p where p->>'en' not like 'E-paper coverage%'), '[]'::jsonb),
       updated_at = now()
 where key = 'premium' and deleted_at is null
   and not exists (select 1 from jsonb_array_elements(perks) p where p->>'en' like 'E-paper coverage%');
