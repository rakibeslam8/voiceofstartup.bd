-- update-96 — defence in depth (15 Dec 2026 security audit): a company / competition-batch slug may never contain characters that could break out of
-- an HTML attribute or a URL path (quotes, < > &, spaces, / \ ? # %). Articles already have posts_slug_format. All existing rows already pass (checked: 0 odd slugs).
alter table public.companies add constraint companies_slug_safe check (slug ~ '^[^"''<>&\s\\/?#%]+$') not valid;
alter table public.companies validate constraint companies_slug_safe;
alter table public.comp_batches add constraint comp_batches_slug_safe check (slug ~ '^[^"''<>&\s\\/?#%]+$') not valid;
alter table public.comp_batches validate constraint comp_batches_slug_safe;
