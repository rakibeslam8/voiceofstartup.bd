-- 8 Dec 2026 — TEMPORARY helper used once to copy logos/covers of the 25 new curated companies into storage (bucket company-logos, folder curated/).
-- Applied as update_75 (vault secret + logo_copy_secret_ok + _logo_copy_run, used with the one-off edge function "logo-copy") and removed again as update_76.
-- The edge function "logo-copy" is now a stub that answers 410. This file keeps the record only; nothing here needs to be run again.
drop function if exists public._logo_copy_run(jsonb);
drop function if exists public.logo_copy_secret_ok(text);
delete from vault.secrets where name = 'logo_copy_once';

-- Second use (8 Dec 2026, later): update_77 created the same temporary helper again, update_78 dropped it again.
-- Logos for 12 more companies and sharper replacements for 6 were copied in; see claude/update-2026-12-08-vote-button-scroll-logos2.md.

-- Third use (11 Dec 2026): update_79 created the same temporary helper (secret logo_copy_once + logo_copy_secret_ok + _logo_copy_run) and the edge function was redeployed
-- with a one-time secret check. Two covers were copied (ACI Limited, Paperfly). The function is a 410 stub again (v6, verify_jwt on).
-- update_80 (the drops below) was SENT but the database tool waited for a confirmation that was not answered, so the helpers were still present at the time of writing.
-- Run once to finish the clean-up (safe, idempotent):
drop function if exists public._logo_copy_run(jsonb);
drop function if exists public.logo_copy_secret_ok(text);
delete from vault.secrets where name = 'logo_copy_once';
