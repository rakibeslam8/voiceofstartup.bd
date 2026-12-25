-- update-192: five more free news sources (Daily Sun was removed again the same day: it answers 403 to our server, see the end of this file) (business / economy / tech / jobs / startup only), all allowed by the site's robots.txt (checked 25 Dec 2026).
--   Daily Sun — Business and Sci & Tech   (Google News sitemap, headline + date + keywords, path prefixes /business, /sci-tech)
--   Dhaka Post — Economy and Jobs & Career (Google News sitemap, headline + date + image, path prefixes /economy, /jobs-career)
--   Future Startup (Bangladesh startup publication, RSS)
-- Data only: no table or permission changes. The collector checks robots.txt again on every run and never works around a block.
-- Not added: Jago News (robots disallow), UNB (no sitemap/feed we can read), Dhaka Tribune (403, removed in update-191).
insert into public.news_sources (site, section, label_bn, label_en, active, method, host, feed_url, path_prefix, topic)
select v.site, v.section, v.label_bn, v.label_en, true, v.method, v.host, v.feed_url, v.path_prefix, v.topic
from (values
  ('daily-sun.com', 'dailysun-business', 'ডেইলি সান — ব্যবসা', 'Daily Sun — Business', 'sitemap', 'www.daily-sun.com', 'https://www.daily-sun.com/news_sitemap.xml', '/business', 'business'),
  ('daily-sun.com', 'dailysun-sci-tech', 'ডেইলি সান — বিজ্ঞান ও প্রযুক্তি', 'Daily Sun — Sci & Tech', 'sitemap', 'www.daily-sun.com', 'https://www.daily-sun.com/news_sitemap.xml', '/sci-tech', 'tech'),
  ('dhakapost.com', 'dhakapost-economy', 'ঢাকা পোস্ট — অর্থনীতি', 'Dhaka Post — Economy', 'sitemap', 'www.dhakapost.com', 'https://www.dhakapost.com/sitemaps/news-sitemap.xml', '/economy', 'business'),
  ('dhakapost.com', 'dhakapost-jobs', 'ঢাকা পোস্ট — চাকরি', 'Dhaka Post — Jobs & Career', 'sitemap', 'www.dhakapost.com', 'https://www.dhakapost.com/sitemaps/news-sitemap.xml', '/jobs-career', 'opportunity'),
  ('futurestartup.com', 'futurestartup-all', 'ফিউচার স্টার্টআপ', 'Future Startup', 'feed', 'futurestartup.com', 'https://futurestartup.com/feed', '', 'founder')
) as v(site, section, label_bn, label_en, method, host, feed_url, path_prefix, topic)
where not exists (select 1 from public.news_sources s where s.section = v.section);

-- Daily Sun answered 403 to our server on the first check (16:30 Dhaka, robots.txt allows it): not worked around, both rows removed again.
delete from public.news_sources where section in ('dailysun-business', 'dailysun-sci-tech');
