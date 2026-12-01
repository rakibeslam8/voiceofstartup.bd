-- 1 Dec 2026: imported articles (Daily Star, Business Standard) carried date lines inside the text
-- ("Published : 1 December 2026 • Updated : …", "30 November, 2026, 11:30 pm / Last modified: …", Bangla "প্রকাশ: … হালনাগাদ: …").
-- The article page already shows the date above the cover picture, so the lines are removed:
--   * once from every existing article (65 rows were cleaned),
--   * for ever after by the trigger below (any insert / update of the text: auto-publish, translation, admin editor).
-- Only whole lines that are just a date (or "Published/Updated/Last modified : <date>") are removed; real sentences are kept.
create or replace function public._strip_datelines(t text) returns text language plpgsql immutable set search_path = public as $$
declare o text := t;
begin
  if t is null or t = '' then return t; end if;
  if t !~ '[0-9০-৯]{4}' then return t; end if;
  t := regexp_replace(t, E'(^|\\n)[ \\t]*(Published|Updated|Last updated|Last modified|Last edited)[ \\t]*:[ \\t]*[0-9]{1,2}[ \\t]+[A-Za-z]+,?[ \\t]+[0-9]{4}[^\\n]{0,40}(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[0-9]{1,2}[ \\t]+[A-Za-z]+,?[ \\t]+[0-9]{4}[ \\t]*,?[ \\t]*[0-9]{1,2}:[0-9]{2}[ \\t]*([AaPp][Mm])?[ \\t]*(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'(^|\\n)[ \\t]*(প্রকাশিত|প্রকাশ|হালনাগাদ|আপডেট|সর্বশেষ আপডেট|সর্বশেষ হালনাগাদ|সর্বশেষ সম্পাদনা|সর্বশেষ সংশোধিত)[ \\t]*:[ \\t]*[০-৯]{1,2}[ \\t]+[^ \\t\\n,]+,?[ \\t]+[০-৯]{4}[^\\n]{0,40}(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[০-৯]{1,2}[ \\t]+[^ \\t\\n,]+,?[ \\t]+[০-৯]{4}[ \\t]*,?[ \\t]*(সকাল|দুপুর|বিকাল|বিকেল|সন্ধ্যা|রাত|ভোর)[^\\n]{0,24}(?=\\n|$)', E'\\1', 'g');
  if t = o then return o; end if;
  t := regexp_replace(t, E'(^|\\n)[ \\t]*[•·][ \\t]*(?=\\n|$)', E'\\1', 'g');
  t := regexp_replace(t, E'\\n{3,}', E'\n\n', 'g');
  return btrim(t, E'\n \t');
end $$;
revoke all on function public._strip_datelines(text) from public, anon, authenticated;

create or replace function public.trg_strip_datelines() returns trigger language plpgsql set search_path = public as $$
begin
  new.body_en := public._strip_datelines(new.body_en);
  new.body_bn := public._strip_datelines(new.body_bn);
  return new;
end $$;
revoke all on function public.trg_strip_datelines() from public, anon, authenticated;
drop trigger if exists trg_strip_datelines on public.posts;
create trigger trg_strip_datelines before insert or update of body_en, body_bn on public.posts for each row execute function public.trg_strip_datelines();

-- one-off clean-up of the existing articles (already run live)
-- update public.posts set body_en = body_en, body_bn = body_bn where body_en <> public._strip_datelines(body_en) or body_bn <> public._strip_datelines(body_bn);
