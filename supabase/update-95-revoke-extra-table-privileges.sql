-- update-95 — least privilege: take TRUNCATE / TRIGGER / REFERENCES away from the browser roles (15 Dec 2026, security audit)
-- Why: 26 public tables still carried these three table rights for the "authenticated" role (left over from an old blanket grant).
-- The site API (PostgREST) never uses them and row-level security does not cover TRUNCATE, so they are removed for every public table.
-- Nothing the site does needs them: reads/writes still go through the SELECT/INSERT/UPDATE/DELETE grants + row-level security policies + RPCs.
do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, trigger, references on table public.%I from anon, authenticated', t.relname);
  end loop;
end $$;
