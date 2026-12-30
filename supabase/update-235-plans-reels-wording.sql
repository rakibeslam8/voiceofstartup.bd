-- update-235 (30 Dec 2026): the owner took the reel out of Pro and left one in Premium.
-- Wording that suggested every monthly plan has reels is corrected. Data only, safe to run twice.
update public.site_settings
   set value = jsonb_set(jsonb_set(value,
         '{intro_bn}', to_jsonb(replace(value ->> 'intro_bn', 'আর্টিকেল, ফেসবুক পোস্ট ও রিলস।', 'আর্টিকেল ও ফেসবুক পোস্ট, আর Premium-এ রিলসও।'))),
         '{intro_en}', to_jsonb(replace(value ->> 'intro_en', 'for articles, Facebook posts and reels.', 'for articles and Facebook posts, with reels in Premium.')))
 where key = 'pr_subs';
-- new address for the redrawn e-paper banner, so that browsers do not keep the old picture
update public.ads set image_url = 'https://www.voiceofstartup.bd/assets/ads/epaper-monthly-plans.jpg?v=20261230'
 where placement = 'epaper' and image_url like 'https://www.voiceofstartup.bd/assets/ads/epaper-monthly-plans.jpg%';
