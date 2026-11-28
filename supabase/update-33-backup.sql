-- Weekly encrypted backup (applied as migrations "backup_export_support" and "backup_token_for_owner").
-- backup_config: public RSA key (the PRIVATE key only ever exists in the owner's key file) + last-run status.
create table if not exists public.backup_config (
  id int primary key default 1 check (id = 1),
  public_key jsonb, key_id text, key_set_at timestamptz,
  last_run_at timestamptz, last_status text, last_bytes bigint, last_rows int
);
insert into public.backup_config (id) values (1) on conflict do nothing;
alter table public.backup_config enable row level security;
drop policy if exists "Admin reads backup config" on public.backup_config;
create policy "Admin reads backup config" on public.backup_config for select to authenticated using (public.is_admin());
revoke all on public.backup_config from anon;
revoke insert, update, delete on public.backup_config from authenticated;

-- owner stores the PUBLIC key (private keys are rejected)
create or replace function public.admin_backup_set_key(p_jwk jsonb, p_kid text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_jwk is null or p_jwk ->> 'kty' <> 'RSA' or coalesce(p_jwk ->> 'e', '') = '' or char_length(coalesce(p_jwk ->> 'n', '')) < 400 or p_jwk ? 'd' then raise exception 'That is not a valid PUBLIC backup key.'; end if;
  update public.backup_config set public_key = jsonb_build_object('kty', 'RSA', 'n', p_jwk ->> 'n', 'e', p_jwk ->> 'e', 'alg', 'RSA-OAEP-256', 'ext', true, 'key_ops', jsonb_build_array('encrypt')),
    key_id = left(coalesce(p_kid, ''), 40), key_set_at = now() where id = 1;
end $$;

-- token the GitHub Action sends to the backup-export edge function (kept in the vault)
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'backup_token') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'backup_token', 'token the weekly GitHub backup workflow sends to the backup-export edge function');
  end if;
end $$;
create or replace function public.backup_token_ok(p text) returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select p is not null and char_length(p) >= 32 and exists (select 1 from vault.decrypted_secrets where name = 'backup_token' and decrypted_secret = p) $$;
create or replace function public.admin_backup_token() returns text language plpgsql stable security definer set search_path to 'public', 'vault' as $$
declare t text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select decrypted_secret into t from vault.decrypted_secrets where name = 'backup_token';
  return t;
end $$;

-- service-role-only helpers used by the edge function (NOT callable by logged-in users)
-- _backup_table(t, off, lim)  whitelisted tables -> jsonb page ;  _backup_auth_users(off, lim) (no password hashes)
-- _backup_storage(off, lim)   file names/sizes only ;            _backup_mark(status, bytes, rows)
-- (full bodies: see the applied migration "backup_export_support")
revoke all on function public.admin_backup_set_key(jsonb, text), public.backup_token_ok(text), public.admin_backup_token() from public, anon;
grant execute on function public.admin_backup_set_key(jsonb, text), public.admin_backup_token() to authenticated;

-- Second migration "backup_auth_with_passwords": member accounts WITH password hashes + identities (service role only, ends up inside the ENCRYPTED backup)
-- _backup_auth_users(off, lim): id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at, last_sign_in_at, banned_until, is_anonymous
-- _backup_auth_identities(off, lim): id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at
-- both: revoke all from public, anon, authenticated.
-- Pictures & files: edge function mode {"files":true} returns signed links; tools/backup_files.mjs (run by the GitHub Action) zips + encrypts them.

-- Third migration "backup_add_analytics_tables": _backup_table whitelist now also covers the visitor / page-view / dashboard data and notification data:
-- site_visits, site_visitors, post_views, stats_daily_dim, company_view_days, company_view_stats, app_events, notifications, notif_state, push_subscriptions, push_outbox, admin_meta, admin_field_defs
-- (deliberately NOT backed up: rate_limits [temporary], posts_excerpt_backup and posts_title_en_backup_20261119 [old manual copies]).

-- Fourth migration "backup_schema_and_vault": _backup_schema() returns the whole database STRUCTURE as one SQL script (extensions, types, tables, functions,
-- constraints, indexes, RLS + policies [public + storage], triggers, views, grants, sequences, realtime, cron jobs, storage buckets);
-- _backup_vault() returns the vault secrets (name, description, secret). Both: service role only (revoked from public, anon, authenticated).
-- Full bodies: see the applied migration. Tested 29 Nov: 60 tables + 489 constraint/index/policy statements ran with 0 errors in a scratch schema.
