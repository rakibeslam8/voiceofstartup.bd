-- update-195: Future Startup — the automatic topic guesser (keyword score, runs for every source) keeps working together with the section labels.
--   "Founder Stories" / "The Art of Enterprise"  -> always our Founder story topic (owner's rule)
--   "Insight" / "Business Deep Dive"             -> Business ONLY when the guesser is not sure (fit "weak"); when the guess is "good"
--                                                   (e.g. an insight about AI -> Tech, about a funding round -> Funding) the guess is kept
-- Everything else of update-194 is unchanged (Brand Story / FS Letter / Introducing FS skipped).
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
    elsif (kw like '%, insight,%' or kw like '%, business deep dive,%') and coalesce(new.draft->>'categoryFit', '') <> 'good' then
      new.draft := jsonb_set(jsonb_set(jsonb_set(new.draft, '{category}', '"business"'), '{categoryFit}', '"good"'), '{categoryWhy}', '"Future Startup section: insight (the keyword guess was not sure)"');
    end if;
  end if;
  return new;
end $$;
revoke all on function public._news_fs_rules() from public, anon, authenticated;
