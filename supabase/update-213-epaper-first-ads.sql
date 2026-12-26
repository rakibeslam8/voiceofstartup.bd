-- update-213: the first three e-paper ads (wide banners made in tools/epaper-ads/banners.html, files in assets/ads/epaper-*.jpg).
-- Run AFTER update-212 and after the images are live on the site. Pages are automatic (spread over the issue); change them in Admin -> Ads.
insert into public.ads (name, placement, kind, image_url, link_url, headline, lang, is_active, priority, epaper_page)
select v.name, 'epaper', 'image', v.img, v.link, v.hl, 'all', true, v.pri, null
from (values
  ('E-paper: monthly service plans', 'https://www.voiceofstartup.bd/assets/ads/epaper-monthly-plans.jpg',   'https://www.voiceofstartup.bd/pr#subscription',        'মাসিক সার্ভিস প্ল্যান — আপনার ব্যবসার গল্প নিয়মিত পৌঁছে দিন', 9),
  ('E-paper: company listing',      'https://www.voiceofstartup.bd/assets/ads/epaper-company-listing.jpg', 'https://www.voiceofstartup.bd/list-your-company',     'ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং — মাত্র ৳১,০০০',            8),
  ('E-paper: Facebook posts and reels', 'https://www.voiceofstartup.bd/assets/ads/epaper-facebook-reels.jpg', 'https://www.voiceofstartup.bd/pr',                  'ফেসবুক পোস্ট ও রিলসে আপনার প্রচার VOSB-এর সাথে',                7)
) as v(name, img, link, hl, pri)
where not exists (select 1 from public.ads a where a.name = v.name);
