-- update-44: picture quality fix (29 Nov 2026)
-- The first shrink (update-43) made pictures too small for desktop screens (1280 px / quality 76). New rule: only pictures over 600 KB are touched,
-- longest side <= 1600 px, quality 85. Pictures that were already shrunk are put back from the publisher's original (see img-shrink: mode "restore" and "remap").
-- 1) img_restore_map: shrunk picture -> the publisher address it came from (known from the news inbox)
-- 2) img_remap_todo : shrunk pictures of hand-imported stories (address unknown): matched again by looking at the story page
-- 3) img_shrink_todo(): threshold 90 KB -> 600 KB; pictures that are being restored are skipped
-- Only the server (service role) can use these. Safe to run again.

create table if not exists public.img_restore_map (
  name text primary key, src text not null, referer text, post_id uuid, kind text,
  done boolean not null default false, note text, at timestamptz
);
alter table public.img_restore_map enable row level security;   -- no policies: not reachable from the website

create table if not exists public.img_remap_todo (
  name text primary key, post_id uuid, kind text, pos int, source_url text,
  done boolean not null default false, note text, at timestamptz
);
alter table public.img_remap_todo enable row level security;    -- no policies: not reachable from the website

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
    and (o.metadata->>'size')::bigint > 600000
    and not exists (select 1 from public.img_shrink_log l where l.name = o.name)
    and not exists (select 1 from public.img_restore_map r where r.name = o.name)
  order by (o.metadata->>'size')::bigint desc
  limit greatest(1, least(coalesce(p_limit, 8), 20));
$$;
revoke all on function public.img_shrink_todo(int) from public, anon, authenticated;
grant execute on function public.img_shrink_todo(int) to service_role;
