-- 2 Dec 2026: Bangla articles (machine-translated Daily Star / TBS imports) showed date lines again at the top of the text:
--   "প্রকাশিতঃ 2 ডিসেম্বর 2026", a lone "•", "আপডেট করা হয়েছে: 1 ডিসেম্বর 2026, 23:02৷", "সর্বশেষ সংশোধিত: 01 ডিসেম্বর, 2026, 06:53 pm".
-- Why they stayed: the old Bangla rules only knew a few labels, only the ":" colon (not the visarga "ঃ"),
-- and only Bangla digits (the translation leaves Latin digits).
-- This version knows more labels, both ":" and "ঃ", both digit kinds, an optional time (24h / am-pm / Bangla period word) and a closing "।" or "৷".
-- Still only WHOLE LINES that are just a label + date (+ time) are removed; real sentences are never touched.
create or replace function public._strip_datelines(t text) returns text language plpgsql immutable set search_path = public as $$
declare o text := t;
begin
  if t is null or t = '' then return t; end if;
  if t !~ '[0-9০-৯]{4}' then return t; end if;
  -- English: "Published : 1 December 2026", "Updated : 30 November 2026, 23:08", "Last modified: 30 November, 2026, 11:33 pm"
  t := regexp_replace(t, E'(^|\\n)[ \\t]*(Published|Updated|Last updated|Last modified|Last edited)[ \\t]*:[ \\t]*[0-9]{1,2}[ \\t]+[A-Za-z]+,?[ \\t]+[0-9]{4}[^\\n]{0,40}(?=\\n|$)', E'\\1', 'g');
  -- English: a line that is only a date and time, "30 November, 2026, 11:30 pm"
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[0-9]{1,2}[ \\t]+[A-Za-z]+,?[ \\t]+[0-9]{4}[ \\t]*,?[ \\t]*[0-9]{1,2}:[0-9]{2}[ \\t]*([AaPp][Mm])?[ \\t]*(?=\\n|$)', E'\\1', 'g');
  -- Bangla: label + ":" or "ঃ" + date (Bangla or Latin digits) + optional time, whole line only
  t := regexp_replace(t, E'(^|\\n)[ \\t]*(প্রথম প্রকাশ|প্রকাশিত|প্রকাশ|হালনাগাদকৃত|হালনাগাদ|সর্বশেষ আপডেট|সর্বশেষ হালনাগাদ|সর্বশেষ সম্পাদনা|সর্বশেষ সংশোধিত|সর্বশেষ সংশোধন|আপডেট করা হয়েছে|আপডেটেড|আপডেট)[ \\t]*[:ঃ][ \\t]*[0-9০-৯]{1,2}[ \\t]+[^ \\t\\n,0-9০-৯:]+,?[ \\t]+[0-9০-৯]{4}[^\\n]{0,40}(?=\\n|$)', E'\\1', 'g');
  -- Bangla: a line that is only a date and a time of day: "৩০ নভেম্বর, ২০২৬, রাত ১১:৩০" or "1 ডিসেম্বর 2026, 23:02"
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[0-9০-৯]{1,2}[ \\t]+[^ \\t\\n,0-9০-৯:]+,?[ \\t]+[0-9০-৯]{4}[ \\t]*,?[ \\t]*(সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|ভোর)[^\\n]{0,24}(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[0-9০-৯]{1,2}[ \\t]+[^ \\t\\n,0-9০-৯:]+,?[ \\t]+[0-9০-৯]{4}[ \\t]*,[ \\t]*[0-9০-৯]{1,2}:[0-9০-৯]{2}[ \\t]*([AaPp][Mm])?[ \\t]*[।৷.]?[ \\t]*(?=\\n|$)', E'\\1', 'g');
  if t = o then return o; end if;
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[•·][ \\t]*(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'\\n{3,}', E'\n\n', 'g');
  return btrim(t, E'\n \t');
end $$;
revoke all on function public._strip_datelines(text) from public, anon, authenticated;

-- one-off clean-up of the existing articles (run live, see claude/article-datelines-status.md)
-- update public.posts set body_en = body_en, body_bn = body_bn where body_en <> public._strip_datelines(body_en) or body_bn <> public._strip_datelines(body_bn);
