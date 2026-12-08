-- 8 Dec 2026 — curated companies: more funding rounds and team-size facts, each with a source.
-- Rule: only facts a news outlet or a named data provider published; a team size is a lower bound ("450+"), never a guess; blank stays blank.
update public.companies set
  highlights = E'• April 2019 — Founded.\n• 2020 — US$275,000 pre-seed from LearnStart and strategic angel investors.\n• July 2021 — US$1.3 million seed led by LearnStart (Learn Capital) and Anchorless Bangladesh, with Wavemaker Partners and Teachable founder Ankur Nagpal.\n• March 2022 — A further US$4 million seed, bringing the total seed to US$5.3 million (The Daily Star).\n• March 2023 — US$0.9 million from Goodwater, Sturgeon Capital, Black Kite Capital and SAJIDA Foundation; total funding then reported as US$6.5 million (TBS News).\n• May 2025 — New investment from Startup Bangladesh Limited and local investors, taking total funding past US$8 million (Dhaka Tribune).\n• About 450 employees (PitchBook estimate, not a company figure).',
  highlights_bn = E'• ২০১৯ এপ্রিল — প্রতিষ্ঠা।\n• ২০২০ — লার্নস্টার্ট ও কৌশলগত এঞ্জেল বিনিয়োগকারীদের কাছ থেকে ২.৭৫ লাখ ডলার প্রি-সিড।\n• ২০২১ জুলাই — লার্নস্টার্ট (লার্ন ক্যাপিটাল) ও অ্যাংকরলেস বাংলাদেশের নেতৃত্বে ১৩ লাখ ডলারের সিড; সঙ্গে ওয়েভমেকার পার্টনার্স ও টিচেবলের প্রতিষ্ঠাতা অঙ্কুর নাগপাল।\n• ২০২২ মার্চ — আরও ৪০ লাখ ডলারের সিড; সিড মিলিয়ে মোট ৫৩ লাখ ডলার (দ্য ডেইলি স্টার)।\n• ২০২৩ মার্চ — গুডওয়াটার, স্টার্জন ক্যাপিটাল, ব্ল্যাক কাইট ক্যাপিটাল ও সাজিদা ফাউন্ডেশন থেকে ৯ লাখ ডলার; তখন মোট সংগ্রহ ৬৫ লাখ ডলার বলা হয় (টিবিএস নিউজ)।\n• ২০২৫ মে — স্টার্টআপ বাংলাদেশ লিমিটেড ও দেশীয় বিনিয়োগকারীদের নতুন বিনিয়োগ; মোট তহবিল ৮০ লাখ ডলার ছাড়িয়েছে (ঢাকা ট্রিবিউন)।\n• প্রায় ৪৫০ কর্মী (পিচবুকের অনুমান, প্রতিষ্ঠানের নিজস্ব তথ্য নয়)।',
  team_size = '450+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"The Daily Star — Shikho closes seed investment of USD 5.3 million","url":"https://www.thedailystar.net/node/2993191"},{"title":"TBS News — Shikho raises $0.9m in new investment","url":"https://www.tbsnews.net/node/602834"},{"title":"Dhaka Tribune — Shikho raises funds from Startup Bangladesh","url":"https://www.dhakatribune.com/business/380604/shikho-raises-funds-to-accelerate-ai-powered"},{"title":"PitchBook — Shikho overview (employee estimate)","url":"https://pitchbook.com/profiles/company/458184-52"}]'::jsonb
where slug = 'shikho' and curated;

update public.companies set
  highlights = E'• 17 May 2015 — Website launched.\n• January 2022 — US$2 million seed from Surge, Sequoia India''s (now Peak XV) scale-up programme.\n• October 2023 — US$5.5 million pre-Series A led by Conjunction Capital, taking the total raised to US$7.5 million; it was described as the largest seed-stage round by a Bangladeshi startup at the time (Future Startup, TechCrunch).\n• About 300 employees (PitchBook estimate, not a company figure).',
  highlights_bn = E'• ২০১৫ সালের ১৭ মে — ওয়েবসাইট চালু।\n• ২০২২ জানুয়ারি — সিকোয়া ইন্ডিয়ার (বর্তমানে পিক এক্সভি) স্কেল-আপ কর্মসূচি ‘সার্জ’ থেকে ২০ লাখ ডলারের সিড।\n• ২০২৩ অক্টোবর — কনজাংশন ক্যাপিটালের নেতৃত্বে ৫৫ লাখ ডলারের প্রি-সিরিজ এ; মোট সংগ্রহ ৭৫ লাখ ডলার; তখন বাংলাদেশের কোনো স্টার্টআপের সবচেয়ে বড় সিড-স্তরের বিনিয়োগ বলা হয় (ফিউচার স্টার্টআপ, টেকক্রাঞ্চ)।\n• প্রায় ৩০০ কর্মী (পিচবুকের অনুমান, প্রতিষ্ঠানের নিজস্ব তথ্য নয়)।',
  team_size = '250+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"Future Startup — 10 Minute School raises $5.5Mn in Pre-Series A","url":"https://futurestartup.com/2023/10/12/10-minute-school-raises-5-5mn-in-pre-series-a-to-take-high-quality-and-affordable-education-to-millions-of-students-nationwide/"},{"title":"Entrepreneur — 10 Minute School raises $2 million seed from Surge","url":"https://www.entrepreneur.com/article/419856"},{"title":"PitchBook — 10 Minute School overview (employee estimate)","url":"https://pitchbook.com/profiles/company/267900-40"}]'::jsonb
where slug = '10-minute-school' and curated;

update public.companies set
  highlights = highlights || E'\n• About 220 employees in 2022 (The Daily Star).',
  highlights_bn = highlights_bn || E'\n• ২০২২ সালে প্রায় ২২০ জন কর্মী (দ্য ডেইলি স্টার)।',
  team_size = '220+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"The Daily Star — Shajgoj raises Tk 21 crore seed funding","url":"https://images.thedailystar.net/node/2947191"}]'::jsonb
where slug = 'shajgoj' and curated;

update public.companies set
  highlights = highlights || E'\n• Its parent company DataBird reported more than 160 employees (Bangladesh Monitor).',
  highlights_bn = highlights_bn || E'\n• মূল প্রতিষ্ঠান ডেটাবার্ডের ১৬০ জনের বেশি কর্মী (বাংলাদেশ মনিটর)।',
  team_size = '160+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"Bangladesh Monitor — DataBird, parent company of ShareTrip","url":"https://www.bangladeshmonitor.com.bd/en/databird-parent-company-of-sharetrip-supporting-startups-to-grow"}]'::jsonb
where slug = 'sharetrip' and curated;

update public.companies set
  highlights = highlights || E'\n• Third-party headcount estimates run from about 1,800 to 5,000 people (BounceWatch, Dealroom; not a company figure).',
  highlights_bn = highlights_bn || E'\n• তৃতীয় পক্ষের অনুমানে কর্মী প্রায় ১,৮০০ থেকে ৫,০০০ জন (বাউন্সওয়াচ, ডিলরুম; প্রতিষ্ঠানের নিজস্ব তথ্য নয়)।',
  team_size = '1,000+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"Dealroom — Pathao (headcount range)","url":"https://dealroom.co/companies/pathao/"}]'::jsonb
where slug = 'pathao' and curated;

update public.companies set
  highlights = highlights || E'\n• Third-party estimates put the team at about 200 to 500 people (not a company figure).',
  highlights_bn = highlights_bn || E'\n• তৃতীয় পক্ষের অনুমানে কর্মী প্রায় ২০০ থেকে ৫০০ জন (প্রতিষ্ঠানের নিজস্ব তথ্য নয়)।',
  team_size = '200+', info_as_of = '2026-12-08', i18n_at = now(), i18n_stale = false,
  sources = coalesce(sources, '[]'::jsonb) || '[{"title":"Revelio Labs — SSLCOMMERZ workforce estimate","url":"https://www.reveliolabs.com/companies/sslcommerz/employees"}]'::jsonb
where slug = 'sslcommerz' and curated;

-- Chaldal: its own highlights already say 2,300+ employees (2023); make the team-size field agree
update public.companies set team_size = '2,300+', info_as_of = '2026-12-08' where slug = 'chaldal' and curated;

-- the English reading copy follows the edited text
update public.companies set highlights_en = highlights where curated and slug in ('shikho','10-minute-school','shajgoj','sharetrip','pathao','sslcommerz') and highlights_en is distinct from highlights;
