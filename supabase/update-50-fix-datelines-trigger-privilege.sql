-- update 50 (2 Dec 2026) — fix "permission denied for function _strip_datelines" when the owner saves an article.
-- Cause: update 49 (hardening) closed helper functions to browser roles. trg_strip_datelines (update 47) ran as the
-- person saving (security invoker) and called the closed helper _strip_datelines -> every save from the admin editor failed.
-- Fix: run the trigger function with the owner's rights like the other trigger functions, fixed search_path.
-- The helper stays closed to browser roles; trigger functions cannot be called from the browser.
alter function public.trg_strip_datelines() security definer set search_path = public, pg_temp;
revoke all on function public.trg_strip_datelines() from public, anon, authenticated;
-- Rule for the future: a trigger function that calls a helper function must be SECURITY DEFINER (or the helper must be
-- granted on purpose). Test the real save path as role authenticated with the owner's JWT before shipping.
