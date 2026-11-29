-- update-41: translation quality flag (applied live as migration update_41_translation_quality_flag, 29 Nov 2026)
-- tr_pro tells the translation worker how an article's translation was made:
--   0 = machine only (free Google/MyMemory worker, literal)
--   1 = headline + summary written by a person/Claude (professional newsroom English)
--   2 = headline + summary + full text written by a person/Claude
-- The machine worker only fills a language that is MISSING or WRONG; it never overwrites a field that is already
-- in the right language, so tr_pro 1/2 text is never replaced by machine output.
alter table public.posts add column if not exists tr_pro smallint not null default 0;
alter table public.posts add column if not exists tr_pro_at timestamptz;
