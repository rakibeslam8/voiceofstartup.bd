-- update-83 (14 Dec 2026): CENTRAL TRASH + usage meter.
-- Owner: "I want this Trash as the central trash centre — whenever anything is deleted it shows here, and the other trashes work together with it."
-- Things that are already soft-deleted (companies, batches, PR services/coupons/campaigns, charges, suspended people) are read straight from their own tables,
-- so the old trash tabs and the central Trash always agree. Things that were erased for good (articles, ads, newsletters, FAQ answers, company reviews and
-- comments) are now copied into admin_trash_bin the moment an ADMIN deletes them, and can be restored from the central Trash.
-- On purpose NOT kept: subscribers (email addresses) and spam help chats, and anything deleted by a person's own account deletion or by background jobs.

create table if not exists public.admin_trash_bin (
  id           uuid primary key default gen_random_uuid(),
  source_table text not null check (source_table in ('posts','ads','campaigns','help_faq','company_reviews','company_comments')),
  row_id       text not null,
  label        text not null default '',
  data         jsonb not null,
  deleted_at   timestamptz not null default now(),
  deleted_by   uuid
);
create index if not exists admin_trash_bin_at_idx on public.admin_trash_bin (deleted_at desc);
create index if not exists admin_trash_bin_src_idx on public.admin_trash_bin (source_table, deleted_at desc);
alter table public.admin_trash_bin enable row level security;
revoke all on public.admin_trash_bin from public, anon, authenticated;     -- no policies: only the admin functions below can read/write it

create or replace function public.trg_trash_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
declare j jsonb := to_jsonb(old);
begin
  if public.is_admin() then
    insert into public.admin_trash_bin (source_table, row_id, label, data, deleted_by)
    values (tg_table_name, old.id::text,
            left(coalesce(nullif(j->>'title_bn',''), nullif(j->>'title_en',''), nullif(j->>'name',''), nullif(j->>'subject',''), nullif(j->>'q_en',''), nullif(j->>'body',''), '(no title)'), 160),
            j, auth.uid());
  end if;
  return old;
end $$;
revoke all on function public.trg_trash_snapshot() from public, anon, authenticated;

drop trigger if exists trash_snapshot on public.posts;            create trigger trash_snapshot before delete on public.posts            for each row execute function public.trg_trash_snapshot();
drop trigger if exists trash_snapshot on public.ads;              create trigger trash_snapshot before delete on public.ads              for each row execute function public.trg_trash_snapshot();
drop trigger if exists trash_snapshot on public.campaigns;        create trigger trash_snapshot before delete on public.campaigns        for each row execute function public.trg_trash_snapshot();
drop trigger if exists trash_snapshot on public.help_faq;         create trigger trash_snapshot before delete on public.help_faq         for each row execute function public.trg_trash_snapshot();
drop trigger if exists trash_snapshot on public.company_reviews;  create trigger trash_snapshot before delete on public.company_reviews  for each row execute function public.trg_trash_snapshot();
drop trigger if exists trash_snapshot on public.company_comments; create trigger trash_snapshot before delete on public.company_comments for each row execute function public.trg_trash_snapshot();

-- list (paged: 200 at a time by default, up to 1000; counts are exact so the number never stops at a limit)
create or replace function public.admin_trash_bin_list(p_source text default null, p_limit int default 200, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'total',  (select count(*) from public.admin_trash_bin b where p_source is null or b.source_table = p_source),
    'counts', (select coalesce(jsonb_object_agg(s.source_table, s.n), '{}'::jsonb) from (select source_table, count(*) n from public.admin_trash_bin group by 1) s),
    'items',  coalesce((select jsonb_agg(to_jsonb(x) order by x.deleted_at desc) from (
                 select b.id, b.source_table, b.label, b.deleted_at, pg_column_size(b.data) as bytes
                   from public.admin_trash_bin b where p_source is null or b.source_table = p_source
                  order by b.deleted_at desc
                  limit greatest(1, least(coalesce(p_limit, 200), 1000)) offset greatest(0, coalesce(p_offset, 0))) x), '[]'::jsonb));
end $$;

create or replace function public.admin_trash_bin_restore(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r public.admin_trash_bin;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into r from public.admin_trash_bin where id = p_id for update;
  if not found then raise exception 'Not found — it may already be restored.'; end if;
  if r.source_table not in ('posts','ads','campaigns','help_faq','company_reviews','company_comments') then raise exception 'bad table'; end if;
  begin
    execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', r.source_table, r.source_table) using r.data;
  exception
    when unique_violation then raise exception 'Cannot restore: something with the same link/code already exists. Rename or remove that one first.' using errcode = '23505';
    when foreign_key_violation then raise exception 'Cannot restore: the company or person it belonged to no longer exists.' using errcode = '23503';
  end;
  delete from public.admin_trash_bin where id = p_id;
  return jsonb_build_object('table', r.source_table, 'row_id', r.row_id, 'label', r.label);
end $$;

create or replace function public.admin_trash_bin_purge(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  delete from public.admin_trash_bin where id = p_id;
end $$;

-- usage meter for the free plan (database size, file storage, people, biggest log tables)
create or replace function public.admin_usage_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_cron bigint := 0; v_cronrows bigint := 0; v_store bigint := 0; v_objs bigint := 0;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  begin v_cron := pg_total_relation_size('cron.job_run_details'); select count(*) into v_cronrows from cron.job_run_details; exception when others then null; end;
  begin select coalesce(sum((metadata->>'size')::bigint), 0), count(*) into v_store, v_objs from storage.objects; exception when others then null; end;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'storage_bytes', v_store, 'storage_objects', v_objs,
    'users', (select count(*) from auth.users),
    'cron_log_bytes', v_cron, 'cron_log_rows', v_cronrows,
    'trash_rows', (select count(*) from public.admin_trash_bin),
    'top_tables', coalesce((select jsonb_agg(jsonb_build_object('name', t.relname, 'bytes', t.b) order by t.b desc) from (
        select c.relname, pg_total_relation_size(c.oid) b from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 2 desc limit 5) t), '[]'::jsonb));
end $$;

revoke all on function public.admin_trash_bin_list(text, int, int), public.admin_trash_bin_restore(uuid), public.admin_trash_bin_purge(uuid), public.admin_usage_status() from public, anon;
grant execute on function public.admin_trash_bin_list(text, int, int), public.admin_trash_bin_restore(uuid), public.admin_trash_bin_purge(uuid), public.admin_usage_status() to authenticated;
