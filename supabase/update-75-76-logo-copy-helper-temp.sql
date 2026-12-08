-- 8 Dec 2026 — TEMPORARY helper used once to copy logos/covers of the 25 new curated companies into storage (bucket company-logos, folder curated/).
-- Applied as update_75 (vault secret + logo_copy_secret_ok + _logo_copy_run, used with the one-off edge function "logo-copy") and removed again as update_76.
-- The edge function "logo-copy" is now a stub that answers 410. This file keeps the record only; nothing here needs to be run again.
drop function if exists public._logo_copy_run(jsonb);
drop function if exists public.logo_copy_secret_ok(text);
delete from vault.secrets where name = 'logo_copy_once';
