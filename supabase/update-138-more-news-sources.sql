-- update-138: three more free news sources (business / tech only), all allowed by the site's robots.txt.
--   Dhaka Tribune Business  (Google News sitemap, only /business paths)
--   The Business Standard Tech (RSS)
--   Prothom Alo Technology  (same news sitemap Prothom Alo Business already uses)
-- Data only: no table or permission changes. Collector checks robots.txt again on every run.
insert into public.news_sources (site, section, label_bn, label_en, active, method, host, feed_url, path_prefix, topic)
select v.site, v.section, v.label_bn, v.label_en, true, v.method, v.host, v.feed_url, v.path_prefix, v.topic
from (values
  ('dhakatribune.com', 'dhakatribune-business', 'ঢাকা ট্রিবিউন — ব্যবসা', 'Dhaka Tribune — Business', 'feed', 'www.dhakatribune.com', 'https://www.dhakatribune.com/news-sitemap.xml', '/business', 'business'),
  ('tbsnews.net', 'tbsnews-tech', 'দ্য বিজনেস স্ট্যান্ডার্ড — প্রযুক্তি', 'The Business Standard — Tech', 'feed', 'www.tbsnews.net', 'https://www.tbsnews.net/tech/rss.xml', '', 'tech'),
  ('prothomalo.com', 'technology', 'প্রথম আলো — প্রযুক্তি', 'Prothom Alo — Technology', 'quintype', 'www.prothomalo.com', 'https://www.prothomalo.com/news_sitemap.xml', '', 'tech')
) as v(site, section, label_bn, label_en, method, host, feed_url, path_prefix, topic)
where not exists (select 1 from public.news_sources s where s.section = v.section);

-- Dhaka Tribune answered 403 (blocks our server although robots.txt allows it): switched OFF, not worked around.
update public.news_sources set active = false where section = 'dhakatribune-business';
