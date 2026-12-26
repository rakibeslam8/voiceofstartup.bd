-- update-205: ই-পেপার phase 2.
--   * PDF + page pictures of each issue: files live in the public storage bucket "epaper" (uploaded by the GitHub job through the edge function epaper-upload);
--     the table remembers when they were made (pdf_at, imgs_n) so the reader only shows buttons for files that exist.
--   * Announce a new issue: a push alert to every device and an e-mail to the members who asked for it (profiles.epaper_mail). Once per issue (announced_at).
--   * Search all issues (epaper_search). Ads: placement "epaper" for the existing Ads page.
--   * Owner switches for push / e-mail (site_settings key epaper_cfg).
alter table public.epaper_editions add column if not exists announced_at timestamptz, add column if not exists pdf_at timestamptz, add column if not exists imgs_n int;
alter table public.profiles add column if not exists epaper_mail boolean not null default false;

-- storage bucket for the files (public read, no browser writes: only the service role writes)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('epaper', 'epaper', true, 8388608, array['application/pdf', 'image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 8388608, allowed_mime_types = array['application/pdf', 'image/jpeg'];

-- ads: new placement for the e-paper
alter table public.ads drop constraint if exists ads_placement_check;
alter table public.ads add constraint ads_placement_check check (placement = any (array['popup','header','feed','in_article','after_article','footer','epaper']));

-- the weekly backup copies every stored file; the e-paper files are re-made by the job, so leave them out
create or replace function public._backup_storage(off integer, lim integer) returns jsonb
language sql stable security definer set search_path = public, storage as $$
  select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from (select bucket_id, name, created_at, updated_at, (metadata ->> 'size')::bigint as size, metadata ->> 'mimetype' as mimetype
    from storage.objects where bucket_id <> 'epaper' order by bucket_id, name offset greatest(off, 0) limit least(greatest(lim, 1), 2000)) x;
$$;

-- ---------------------------------------------------------------- announce a new issue (push + e-mail), once
create or replace function public._epaper_announce(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e record; cfg jsonb; today date := (now() at time zone 'Asia/Dhaka')::date; ds text; lead_t text; lines text := ''; it jsonb; k int := 0; r record; tb text; te text; bb text; be text;
  months text[] := array['জানুয়ারি','ফেব্রুয়ারি','মার্চ','এপ্রিল','মে','জুন','জুলাই','আগস্ট','সেপ্টেম্বর','অক্টোবর','নভেম্বর','ডিসেম্বর'];
  en_m text[] := array['January','February','March','April','May','June','July','August','September','October','November','December'];
begin
  begin
    update public.epaper_editions set announced_at = now() where id = p_id and announced_at is null and status = 'live' and edition_date = today returning * into e;
    if not found then return; end if;
    cfg := coalesce((select value from public.site_settings where key = 'epaper_cfg'), '{}'::jsonb);
    ds := translate(to_char(e.edition_date, 'FMDD'), '0123456789', '০১২৩৪৫৬৭৮৯') || ' ' || months[extract(month from e.edition_date)::int] || ' ' || translate(to_char(e.edition_date, 'YYYY'), '0123456789', '০১২৩৪৫৬৭৮৯');
    lead_t := e.pages -> 0 -> 'items' -> 0 ->> 't';
    for it in select value from jsonb_array_elements(coalesce(e.pages -> 0 -> 'items', '[]'::jsonb)) loop
      exit when k >= 6;
      lines := lines || '• ' || (it ->> 't') || E'\n'; k := k + 1;
    end loop;
    if coalesce((cfg ->> 'push')::boolean, true) then
      insert into public.push_outbox (kind, audience, title_bn, title_en, body_bn, body_en, url, created_by)
      values ('announce', 'all', 'আজকের ই-পেপার প্রস্তুত', 'Today''s e-paper is ready', left(coalesce(lead_t, ''), 180), left(coalesce(lead_t, ''), 180), '/epaper', 'e-paper');
      perform public.push_tick();
    end if;
    if coalesce((cfg ->> 'mail')::boolean, true) then
      tb := 'আজকের ই-পেপার · ' || ds; te := 'Today''s e-paper · ' || e.edition_date::text;
      bb := 'আজকের সংখ্যার প্রধান খবর:' || E'\n' || lines || E'\n' || 'পুরো সংখ্যা (৮ পাতা) পড়ুন। এই ইমেইল বন্ধ করতে ই-পেপার পাতায় “ইমেইলে ই-পেপার” বোতামে আবার ট্যাপ করুন।';
      be := 'Top stories in today''s issue:' || E'\n' || lines || E'\n' || 'Read the full 8-page issue. To stop these e-mails, tap the e-mail button on the e-paper page again.';
      for r in select p.id from public.profiles p join auth.users u on u.id = p.id
               where p.epaper_mail and p.disabled_at is null and u.email_confirmed_at is not null order by p.id limit 1500 loop
        insert into public.notifications (user_id, for_admin, kind, title_en, title_bn, body_en, body_bn, link, data)
        values (r.id, false, 'site_update', left(te, 160), left(tb, 160), left(be, 2000), left(bb, 2000), '/epaper?d=' || e.edition_date::text, jsonb_build_object('email', true, 'epaper', true));
      end loop;
    end if;
  exception when others then null;
  end;
end $$;

create or replace function public._epaper_go_live(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update public.epaper_editions
     set status = 'live', live_at = coalesce(live_at, now()),
         issue_no = coalesce(issue_no, (select coalesce(max(issue_no), 0) + 1 from public.epaper_editions))
   where id = p_id;
  if not found then return false; end if;
  perform public._epaper_announce(p_id);
  return true;
end $$;

-- ---------------------------------------------------------------- file bookkeeping (service role only: called by the epaper-upload function)
create or replace function public._epaper_files_mark(p_date date, p_pdf boolean, p_imgs int) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.epaper_editions set pdf_at = case when p_pdf then now() else pdf_at end, imgs_n = case when p_imgs is not null then least(greatest(p_imgs, 0), 8) else imgs_n end where edition_date = p_date;
end $$;
create or replace function public._epaper_files_prune(p_cutoff date) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.epaper_editions set pdf_at = null, imgs_n = null where edition_date < p_cutoff and (pdf_at is not null or imgs_n is not null);
end $$;
revoke all on function public._epaper_announce(uuid), public._epaper_go_live(uuid), public._epaper_files_mark(date, boolean, int), public._epaper_files_prune(date) from public, anon, authenticated;
grant execute on function public._epaper_files_mark(date, boolean, int), public._epaper_files_prune(date) to service_role;

-- ---------------------------------------------------------------- public reading (adds the file flags)
create or replace function public.epaper_get(p_date date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; prev_d date; next_d date;
begin
  if not public.rl_hit('epaper_get', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return jsonb_build_object('none', true); end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return jsonb_build_object('none', true, 'date', d); end if;
  select max(edition_date) into prev_d from public.epaper_editions where status = 'live' and edition_date < d;
  select min(edition_date) into next_d from public.epaper_editions where status = 'live' and edition_date > d and edition_date <= today;
  if e.edition_date < today - 30 and auth.uid() is null then
    return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', true, 'prev', prev_d, 'next', next_d);
  end if;
  return jsonb_build_object('date', e.edition_date, 'issue_no', e.issue_no, 'locked', false, 'pages', e.pages, 'editorial', e.editorial, 'prev', prev_d, 'next', next_d,
                            'pdf', e.pdf_at is not null, 'imgs', coalesce(e.imgs_n, 0));
end $$;

create or replace function public.epaper_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Asia/Dhaka')::date; guest boolean := auth.uid() is null;
begin
  if not public.rl_hit('epaper_list', 60, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('d', edition_date, 'n', issue_no, 'lock', guest and edition_date < today - 30,
                        'pdf', pdf_at is not null, 'imgs', coalesce(imgs_n, 0),
                        'ver', extract(epoch from greatest(coalesce(live_at, built_at), coalesce(edited_at, built_at), built_at))::bigint,
                        'made', case when pdf_at is null then 0 else extract(epoch from pdf_at)::bigint end) order by edition_date desc)
                     from (select * from public.epaper_editions where status = 'live' and edition_date <= today order by edition_date desc limit 800) x), '[]'::jsonb);
end $$;
revoke all on function public.epaper_get(date), public.epaper_list() from public;
grant execute on function public.epaper_get(date), public.epaper_list() to anon, authenticated;

-- search every issue (headline or summary). Guests: last 30 days only.
create or replace function public.epaper_search(p_q text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := left(btrim(translate(coalesce(p_q, ''), '%_\', '   ')), 60); today date := (now() at time zone 'Asia/Dhaka')::date;
begin
  if not public.rl_hit('epaper_search', 40, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if length(t) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('d', q.d, 'p', q.p, 'i', q.i, 't', q.t, 's', q.s) order by q.d desc, q.p, q.i)
                     from (select * from (
                            select e.edition_date as d, pg.ord::int as p, (it.ord - 1)::int as i, it.value ->> 't' as t, it.value ->> 's' as s
                              from public.epaper_editions e,
                                   jsonb_array_elements(e.pages) with ordinality as pg(page, ord),
                                   jsonb_array_elements(coalesce(pg.page -> 'items', '[]'::jsonb)) with ordinality as it(value, ord)
                             where e.status = 'live' and e.edition_date <= today and (auth.uid() is not null or e.edition_date >= today - 30)
                               and ((it.value ->> 't') ilike '%' || t || '%' or (it.value ->> 'x') ilike '%' || t || '%')) z
                            order by z.d desc, z.p, z.i limit 30) q), '[]'::jsonb);
end $$;
revoke all on function public.epaper_search(text) from public;
grant execute on function public.epaper_search(text) to anon, authenticated;

-- ---------------------------------------------------------------- "send me the e-paper by e-mail" (signed-in member, own row only)
create or replace function public.epaper_mail_get() returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  return coalesce((select epaper_mail from public.profiles where id = auth.uid()), false);
end $$;
create or replace function public.epaper_mail_set(p_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not public.rl_hit('epaper_mail', 30, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  update public.profiles set epaper_mail = coalesce(p_on, false) where id = auth.uid();
  return coalesce(p_on, false);
end $$;
revoke all on function public.epaper_mail_get(), public.epaper_mail_set(boolean) from public, anon;
grant execute on function public.epaper_mail_get(), public.epaper_mail_set(boolean) to authenticated;

-- ---------------------------------------------------------------- owner desk
create or replace function public.admin_epaper_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'today', (now() at time zone 'Asia/Dhaka')::date,
    'cfg', jsonb_build_object('push', coalesce((select (value ->> 'push')::boolean from public.site_settings where key = 'epaper_cfg'), true),
                              'mail', coalesce((select (value ->> 'mail')::boolean from public.site_settings where key = 'epaper_cfg'), true)),
    'mail_members', (select count(*) from public.profiles where epaper_mail and disabled_at is null),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'd', edition_date, 'n', issue_no, 'status', status, 'hold', hold, 'built_at', built_at, 'live_at', live_at, 'edited_at', edited_at,
                        'pdf', pdf_at is not null, 'imgs', coalesce(imgs_n, 0), 'announced', announced_at is not null,
                        'stories', (select coalesce(sum(jsonb_array_length(pg -> 'items')), 0) from jsonb_array_elements(pages) pg)) order by edition_date desc)
                        from (select * from public.epaper_editions order by edition_date desc limit 40) x), '[]'::jsonb));
end $$;

create or replace function public.admin_epaper_cfg_set(p_push boolean, p_mail boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  insert into public.site_settings (key, value, updated_at) values ('epaper_cfg', jsonb_build_object('push', coalesce(p_push, true), 'mail', coalesce(p_mail, true)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;
revoke all on function public.admin_epaper_overview(), public.admin_epaper_cfg_set(boolean, boolean) from public, anon;
grant execute on function public.admin_epaper_overview(), public.admin_epaper_cfg_set(boolean, boolean) to authenticated;

-- 205b: Postgres regular expressions do not know \p{L}; the two search functions now just blank out the LIKE wildcards (% _ \) instead.
create or replace function public.admin_epaper_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t text := translate(coalesce(p_q, ''), '%_\', '   ');
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  t := left(btrim(t), 60);
  if length(t) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public._epaper_item(q.p) order by q.at desc) from (
            select p, p.publish_at as at from public.posts p
             where p.status = 'published' and p.publish_at <= now() and p.title_bn is not null and p.title_bn ilike '%' || t || '%'
             order by p.publish_at desc limit 15) q), '[]'::jsonb);
end $$;
revoke all on function public.admin_epaper_search(text) from public, anon;
grant execute on function public.admin_epaper_search(text) to authenticated;
