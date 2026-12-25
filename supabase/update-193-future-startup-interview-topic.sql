-- update-193: Future Startup stories (news source section 'futurestartup-all'):
--   * interviews ("Interview with ...", "... Conversation with ...", Q&A) go to the Interviews & Opinion topic (id 'interview');
--   * everything else keeps the automatic topic (keywords), with 'business' as the default instead of 'founder';
--   * the site's own newsletter digest ("FS Letter ...") and its own product promos ("Introducing FS ...") are skipped, they are not news.
-- Works on top of the collector/prepare functions without redeploying them: a row trigger on news_inbox for this one source only.
-- Internal trigger function: no browser role can run it (revoked), only the table owner/service paths fire it.
create or replace function public._news_fs_rules() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t text := coalesce(new.draft->>'title', new.title, '');
begin
  if new.section is distinct from 'futurestartup-all' then return new; end if;
  -- own newsletter / own product promos: not published
  if new.status = 'new' and new.title ~* '^\s*(FS Letter|Introducing FS)\y' then
    new.status := 'skipped'; new.handled_by := 'rule: not news'; new.handled_at := now();
    return new;
  end if;
  -- interviews -> Interviews & Opinion
  if new.draft is not null and new.draft ? 'category'
     and t ~* '(\minterview\M|\mconversation with\M|\min conversation\M|\mq\s*&\s*a\M)' then
    new.draft := jsonb_set(jsonb_set(jsonb_set(new.draft, '{category}', '"interview"'), '{categoryFit}', '"good"'), '{categoryWhy}', '"interview (the title says so) · Future Startup"');
  end if;
  return new;
end $$;
revoke all on function public._news_fs_rules() from public, anon, authenticated;
create or replace trigger trg_news_fs_rules before insert or update on public.news_inbox
  for each row when (new.section = 'futurestartup-all') execute function public._news_fs_rules();
update public.news_sources set topic = 'business' where section = 'futurestartup-all';
