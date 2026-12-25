-- update-194: Future Startup rules now follow THEIR section labels (arrive as the story's keywords), replacing the title-based "interview" guess of update-193.
--   "Founder Stories" / "Founder Story" / "The Art of Enterprise" (their founder series)  -> our Founder story topic (id 'founder')
--   "Insight" / "Business Deep Dive"                                                       -> our Business topic (id 'business')
--   "Brand Story" (their sponsored brand stories)                                          -> skipped (not republished; can be moved back by hand in News inbox)
--   titles "FS Letter ..." / "Introducing FS ..." (own newsletter / own promos)            -> skipped (as in update-193)
-- Anything with none of these labels keeps the automatic keyword topic (default business).
create or replace function public._news_fs_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  kw text := ', ' || lower(regexp_replace(coalesce(new.keywords, ''), '\s*,\s*', ', ', 'g')) || ',';
begin
  if new.section is distinct from 'futurestartup-all' then return new; end if;
  if new.status = 'new' and (new.title ~* '^\s*(FS Letter|Introducing FS)\y' or kw like '%, brand story,%') then
    new.status := 'skipped'; new.handled_by := 'rule: not news'; new.handled_at := now();
    return new;
  end if;
  if new.draft is not null and new.draft ? 'category' then
    if kw like '%, founder stories,%' or kw like '%, founder story,%' or kw like '%, the art of enterprise,%' then
      new.draft := jsonb_set(jsonb_set(jsonb_set(new.draft, '{category}', '"founder"'), '{categoryFit}', '"good"'), '{categoryWhy}', '"Future Startup section: founder stories"');
    elsif kw like '%, insight,%' or kw like '%, business deep dive,%' then
      new.draft := jsonb_set(jsonb_set(jsonb_set(new.draft, '{category}', '"business"'), '{categoryFit}', '"good"'), '{categoryWhy}', '"Future Startup section: insight"');
    end if;
  end if;
  return new;
end $$;
revoke all on function public._news_fs_rules() from public, anon, authenticated;
-- re-run the rules on the Future Startup rows already in the inbox (new ones only)
update public.news_inbox set title = title where section = 'futurestartup-all' and status = 'new';
