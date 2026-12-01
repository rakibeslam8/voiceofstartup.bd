-- 1 Dec 2026 security hardening (owner: "protect this website, and every future change the same way")
-- 1) Private tables (RLS on, no policy = nobody from the browser) also lose the raw table grants of anon / authenticated.
--    RLS already denied access; this is the second lock (defence in depth). Server code (security-definer functions, service role) is unaffected.
do $$ declare t text; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
              and not exists (select 1 from pg_policies pl where pl.schemaname = 'public' and pl.tablename = c.relname) loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;

-- 2) Secure by default for everything created from now on: new tables / functions / sequences are NOT usable by the browser roles
--    until a migration grants exactly what is needed (policy + grant for tables, grant execute for each RPC).
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

-- 3) The two public "unsubscribe" functions get the same per-IP rate limit as every other public function.
create or replace function public.push_unsubscribe(p_endpoint text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.rl_hit('pu', 30, 600) then return; end if;
  update public.push_subscriptions set disabled_at = now() where endpoint = p_endpoint;
end $$;

create or replace function public.unsubscribe_newsletter(p_token uuid) returns boolean language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.rl_hit('un', 30, 600) then return false; end if;
  update public.subscribers set status = 'unsubscribed', unsubscribed_at = now() where token = p_token and status = 'active';
  get diagnostics n = row_count;
  return n > 0 or exists (select 1 from public.subscribers where token = p_token);
end $$;
