# If Supabase is lost — what is where, and what is NOT in the weekly backup

## In the weekly encrypted backup (Admin → Backup, open at /restore with your key file)
- **Database copy** (`vosb-backup-DATE.enc.json`; since 27 Dec 2026 it is made of ~200 small encrypted parts that /restore joins for you, older copies are one piece and still open): every table's rows (articles, companies, orders, payments, members, subscribers, CRM, audit log, visitor/page-view logs, push subscriptions …), member accounts incl. password hashes, and
  - `schema_sql` → button "Database structure (schema.sql)": tables, functions, security rules (RLS), triggers, grants, scheduled jobs (pg_cron), storage buckets.
  - `secrets` → button "Secrets (JSON)": database-vault secrets (web-push keys `vapid_private`/`vapid_public`, cron secrets, `backup_token`) and the edge-function secrets (e-mail provider key, MAIL_FROM, …).
- **Pictures & files ZIP** (`vosb-files-DATE-pN.enc`, split into parts of at most 60 MB — open every part): every file in every storage bucket.

## NOT in the backup — keep these yourself
- **Supabase Authentication settings** (Authentication → URL Configuration: Site URL + redirect URLs; Providers; SMTP / e-mail templates; rate limits). Take screenshots once. The two e-mail templates are in this repo: `supabase/email-templates/`.
- **Supabase project API keys** (new project = new keys → update `js/config.js`: URL + anon key; GitHub secrets if used).
- **GitHub repository settings**: secret `BACKUP_TOKEN` (value = vault secret `backup_token`, also inside the Secrets file), GitHub Pages settings, custom domain.
- **DNS / domain / e-mail provider (Resend or Brevo) account settings**, Google Analytics/Search Console, social-media app credentials outside the database.
- **Your private backup key file** `vosb-backup-KEY-<id>.json` — without it no backup can be opened.
- **Edge-function code** lives in this repo: `supabase/functions/` (admin-digest, backup-export, company-i18n, import-article, send-newsletter, send-push). Two retired helpers (brand-find, brand-scout) do nothing and need no restore.

## Restore order (new Supabase project)
1. Create project → run `schema.sql` in the SQL editor (read it first; extensions, tables, functions, policies, triggers, grants, buckets, cron jobs).
2. Re-create vault secrets and edge-function secrets from the Secrets file.
3. Import table rows (CSV/JSON from /restore), then member accounts into `auth.users` / `auth.identities`.
4. Upload the pictures from the ZIP into the same bucket names/paths.
5. Deploy the edge functions from `supabase/functions/`, update `js/config.js` with the new URL/keys, set Authentication settings, re-add the GitHub secret `BACKUP_TOKEN`.
