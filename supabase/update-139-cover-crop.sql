-- update-139: cut the publisher's banner strip (bdnews24 / The Daily Star / TBS) off the bottom of auto-published cover pictures.
-- Private log (what was changed, so it can be undone) + a helper that lists posts still to check. No browser access to either.
create table if not exists public.cover_crop_log (
  id bigserial primary key,
  post_id uuid not null,
  site text,
  old_url text,
  new_url text,
  status text not null check (status in ('cropped','none','error','undone')),
  crop_y int, w int, h int,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists cover_crop_log_post_idx on public.cover_crop_log (post_id);
alter table public.cover_crop_log enable row level security;
revoke all on table public.cover_crop_log from public, anon, authenticated;
revoke all on sequence public.cover_crop_log_id_seq from public, anon, authenticated;

create or replace function public.img_crop_todo(p_limit int default 3)
returns table (post_id uuid, site text, image_url text)
language sql security definer set search_path = public as $$
  select p.id, n.site, p.image_url
  from public.news_inbox n
  join public.posts p on p.id = n.auto_post_id
  where n.site in ('bdnews24.com','thedailystar.net','tbsnews.net')
    and p.image_url like '%/storage/v1/object/public/post-images/%'
    and not exists (select 1 from public.cover_crop_log l where l.post_id = p.id)
  order by p.created_at desc
  limit greatest(1, least(coalesce(p_limit, 3), 10));
$$;
revoke all on function public.img_crop_todo(int) from public, anon, authenticated;
grant execute on function public.img_crop_todo(int) to service_role;

-- every minute: crop up to 6 new covers (the img-crop function does the work; secret read from the vault, never written here)
select cron.schedule('vosb-img-crop', '* * * * *', $$ select net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/img-crop', headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'news_cron_secret')), body := '{"mode":"apply","limit":6}'::jsonb, timeout_milliseconds := 120000); $$);
