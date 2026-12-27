-- update-222: Basic and Pro plans also list "e-paper coverage" as an extra benefit (same ✓ line as Premium, not counted in the "buy separately" price).
-- Data only: pr_plans.perks of the basic and pro plans. Safe to run twice. Edit the wording any time in Admin > PR > Plans > Extra benefits.
update public.pr_plans
   set perks = jsonb_build_array(
         jsonb_build_object('bn', 'ই-পেপারে কভারেজ — আপনার আর্টিকেল ভিওএসবি ই-পেপারেও ছাপা হবে',
                            'en', 'E-paper coverage: your articles are also printed in the VOSB e-paper')
       ) || coalesce((select jsonb_agg(p) from jsonb_array_elements(perks) p where p->>'en' not like 'E-paper coverage%'), '[]'::jsonb),
       updated_at = now()
 where key in ('basic', 'pro') and deleted_at is null
   and not exists (select 1 from jsonb_array_elements(perks) p where p->>'en' like 'E-paper coverage%');
