-- update-42: repair glued paragraphs in Daily Star articles (already applied in Supabase as migration "fix_dailystar_glued_paragraphs")
-- Problem: Daily Star page text came in with no blank line between sentences/quotes
--          ("...said.Next sentence", "...”“Quote"). Reading was hard.
-- Fix:     a BEFORE INSERT trigger on posts that adds a blank line in those places for Daily Star posts.
--          (Root cause in news-prepare/extract.ts is still open; this keeps new posts readable meanwhile.)
-- Safe to run again.

create or replace function public._fix_glued_paragraphs() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if coalesce(new.source_url,'') ilike '%thedailystar.net%'
     and coalesce(new.body_en,'') ~ '[a-z0-9%\)][.!?][A-Z“‘"]' then
    new.body_en := regexp_replace(
                     regexp_replace(
                       regexp_replace(new.body_en,
                         '([a-z0-9%\)])([.!?])(?=[A-Z“‘"])', E'\\1\\2\n\n', 'g'),
                       '([.!?,]”)(?=[A-Z“])', E'\\1\n\n', 'g'),
                     '(”)(?=“)', E'\\1\n\n', 'g');
  end if;
  return new;
end $$;

revoke all on function public._fix_glued_paragraphs() from public, anon, authenticated;

drop trigger if exists trg_fix_glued_paragraphs on public.posts;
create trigger trg_fix_glued_paragraphs
  before insert on public.posts
  for each row execute function public._fix_glued_paragraphs();
