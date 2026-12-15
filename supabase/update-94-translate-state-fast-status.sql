-- update-94 — News inbox "Translation" card timed out ("canceling statement due to statement timeout").
-- Cause: the card (and the worker's queue) re-read and regex-scanned the text of EVERY auto-published article on each call (~6 s per scan, the card scans twice; the browser limit is 8 s).
-- Fix: remember per article whether a translation is still needed (post_tr_state.bad), refreshed by a trigger whenever the article text changes.
-- What counts as "needs translation" is exactly the same rule as before (_tr_wrong on title/body/excerpt in both directions); nothing about translating itself changes.
-- Articles without a state row (should not happen) fall back to the old full check, so nothing can be missed.

create table if not exists public.post_tr_state (
  post_id uuid primary key references public.posts(id) on delete cascade,
  bad boolean not null default false,
  checked_at timestamptz not null default now()
);
alter table public.post_tr_state enable row level security;     -- no policies: only the database functions below touch it
revoke all on public.post_tr_state from public, anon, authenticated;
create index if not exists post_tr_state_bad_idx on public.post_tr_state (post_id) where bad;
create index if not exists news_inbox_auto_post_idx on public.news_inbox (auto_post_id) where auto_post_id is not null;

-- the same five checks translate_pending always used
create or replace function public._tr_post_bad(tb text, te text, xb text, xe text, bb text, be text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select (btrim(coalesce(tb, '')) <> '' and public._tr_wrong('en', te))
      or (btrim(coalesce(bb, '')) <> '' and public._tr_wrong('en', be))
      or (btrim(coalesce(xb, '')) <> '' and public._tr_wrong('en', xe))
      or (btrim(coalesce(te, '')) <> '' and public._tr_wrong('bn', tb))
      or (btrim(coalesce(be, '')) <> '' and public._tr_wrong('bn', bb)) $$;
revoke all on function public._tr_post_bad(text, text, text, text, text, text) from public, anon, authenticated;

-- keeps the state fresh. It must never block an article save, so any problem inside is swallowed.
create or replace function public.trg_tr_state() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.post_tr_state (post_id, bad, checked_at)
    values (new.id, public._tr_post_bad(new.title_bn, new.title_en, new.excerpt_bn, new.excerpt_en, new.body_bn, new.body_en), now())
    on conflict (post_id) do update set bad = excluded.bad, checked_at = excluded.checked_at;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.trg_tr_state() from public, anon, authenticated;
drop trigger if exists trg_tr_state on public.posts;
create trigger trg_tr_state after insert or update of title_bn, title_en, excerpt_bn, excerpt_en, body_bn, body_en on public.posts
  for each row execute function public.trg_tr_state();

-- first fill for the articles that exist now (writes only the new table; posts is not touched, so no other trigger runs)
insert into public.post_tr_state (post_id, bad)
select p.id, public._tr_post_bad(p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en) from public.posts p
on conflict (post_id) do update set bad = excluded.bad, checked_at = now();

-- the worker's queue: same rows, same order, same limits as before — the text scan is only done for an article that has no remembered state
create or replace function public.translate_pending(n integer default 3, include_failed boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  return coalesce((select jsonb_agg(to_jsonb(x)) from (
    select p.id, p.slug, p.status, p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en, p.image_alt_bn, p.image_alt_en, p.image_alt, p.tr_tries
      from public.posts p left join public.post_tr_state s on s.post_id = p.id
     where p.status = 'published' and exists (select 1 from public.news_inbox i where i.auto_post_id = p.id)
       and (include_failed or p.tr_tries < 6)
       and (s.bad or (s.post_id is null and public._tr_post_bad(p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en)))
     order by p.publish_at desc limit greatest(1, least(coalesce(n, 3), 50))) x), '[]'::jsonb);
end $$;

-- the card: one cheap pass, exact counts (no 50 cap needed any more)
create or replace function public.admin_translate_status() returns jsonb language plpgsql stable security definer set search_path = public as $$
declare pend integer; tot integer; last_run record;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select count(*) filter (where p.tr_tries < 6), count(*) into pend, tot
    from public.posts p left join public.post_tr_state s on s.post_id = p.id
   where p.status = 'published' and exists (select 1 from public.news_inbox i where i.auto_post_id = p.id)
     and (s.bad or (s.post_id is null and public._tr_post_bad(p.title_bn, p.title_en, p.excerpt_bn, p.excerpt_en, p.body_bn, p.body_en)));
  select * into last_run from public.translate_runs order by id desc limit 1;
  return jsonb_build_object('waiting', pend, 'failed', greatest(0, tot - pend), 'capped', false,
    'last_run_at', last_run.finished_at, 'last_done', last_run.done, 'last_failed', last_run.failed, 'last_engine', last_run.engine, 'last_note', last_run.note,
    'last_work_at', (select max(finished_at) from public.translate_runs where done > 0 or failed > 0),
    'auto_total', (select count(*) from public.news_inbox where auto_post_id is not null),
    'token_set', exists (select 1 from vault.secrets where name = 'translate_token'));
end $$;
revoke all on function public.admin_translate_status() from public, anon;
grant execute on function public.admin_translate_status() to authenticated;
