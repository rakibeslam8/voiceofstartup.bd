-- update-43: lighter pictures (storage + backup growth)
-- 1) img_shrink_log: remembers which old pictures were already made lighter by the img-shrink function (once per file)
-- 2) img_shrink_todo(): the next old auto-imported pictures (folder import/ in bucket post-images) that are not logged yet, biggest first
-- Only the server (service role) can use these. Safe to run again.

create table if not exists public.img_shrink_log (
  name text primary key,
  before_bytes int not null,
  after_bytes int not null,
  note text,
  at timestamptz not null default now()
);
alter table public.img_shrink_log enable row level security;   -- no policies: not reachable from the website

create or replace function public.img_shrink_todo(p_limit int default 8)
returns table(name text, size bigint)
language sql
security definer
set search_path = public, storage, pg_temp
as $$
  select o.name, (o.metadata->>'size')::bigint
  from storage.objects o
  where o.bucket_id = 'post-images'
    and o.name like 'import/%'
    and (o.metadata->>'size')::bigint > 90000
    and not exists (select 1 from public.img_shrink_log l where l.name = o.name)
  order by (o.metadata->>'size')::bigint desc
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;
revoke all on function public.img_shrink_todo(int) from public, anon, authenticated;
grant execute on function public.img_shrink_todo(int) to service_role;
