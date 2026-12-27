-- update-231: backup helper that returns one page of a table already wrapped as {"n": <row count>, "rows": [...]}.
-- The backup edge function then streams the page bytes straight into the compressor WITHOUT parsing them (parsing ~100 MB of JSON used too much CPU: "CPU Time exceeded").
-- Same whitelist and checks as _backup_table (it calls it). Closed helper: only service_role (the edge function) can run it.
create or replace function public._backup_page(t text, off integer, lim integer)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('n', jsonb_array_length(r), 'rows', r) from (select public._backup_table(t, off, lim) as r) x
$$;
revoke all on function public._backup_page(text, integer, integer) from public, anon, authenticated;
grant execute on function public._backup_page(text, integer, integer) to service_role;
