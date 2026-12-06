-- =====================================================================
-- update 55 — National Startup Competition (batches, application form builder,
-- applications, public voting, judge scoring, results, verifiable certificates)
-- Safe to run more than once. No browser role gets table writes: every write goes
-- through a security-definer function that checks the person and validates input.
-- =====================================================================

-------------------------------------------------------------------- helpers
create or replace function public._comp_stage_rank(s text) returns int language sql immutable set search_path = public as $$
  select case s when 'draft' then 0 when 'announced' then 1 when 'applying' then 2 when 'reviewing' then 3
                when 'voting' then 4 when 'pitching' then 5 when 'results' then 6 when 'closed' then 7 else 0 end $$;

create or replace function public._comp_core_keys() returns text[] language sql immutable set search_path = public as $$
  select array['startup_name','tagline','idea','stage','industry','division','district','applicant_type','founder_name','phone','logo_url','website_url','video_url','team_members'] $$;

-------------------------------------------------------------------- batches
create table if not exists public.comp_batches (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,60}$'),
  code text not null unique check (code ~ '^[A-Z0-9]{3,8}$'),
  year int not null check (year between 2024 and 2100),
  season text not null check (season in ('spring','summer','fall')),
  tier text not null check (tier in ('alpha','bravo')),
  name_en text not null check (char_length(name_en) between 3 and 120),
  name_bn text not null check (char_length(name_bn) between 3 and 120),
  summary_en text check (char_length(summary_en) <= 600), summary_bn text check (char_length(summary_bn) <= 600),
  about_en text check (char_length(about_en) <= 6000), about_bn text check (char_length(about_bn) <= 6000),
  rules_en text check (char_length(rules_en) <= 6000), rules_bn text check (char_length(rules_bn) <= 6000),
  starts_on date not null, ends_on date not null check (ends_on >= starts_on),
  apply_start timestamptz, apply_end timestamptz,
  vote_start timestamptz, vote_end timestamptz,
  pitch_start date, pitch_end date, result_on date,
  stage text not null default 'draft' check (stage in ('draft','announced','applying','reviewing','voting','pitching','results','closed')),
  published boolean not null default false,
  entry_fee numeric not null default 0 check (entry_fee >= 0 and entry_fee <= 100000),
  prize_kind text not null default 'media' check (prize_kind in ('direct_funding','seed_funding','media','mixed','other')),
  prize_en text check (char_length(prize_en) <= 600), prize_bn text check (char_length(prize_bn) <= 600),
  prize_amount numeric check (prize_amount is null or (prize_amount >= 0 and prize_amount <= 1000000000)),
  winners_count int not null default 10 check (winners_count between 1 and 500),
  votes_per_user int not null default 5 check (votes_per_user between 1 and 100),
  judge_weight int not null default 80 check (judge_weight between 0 and 100),
  vote_weight int not null default 20 check (vote_weight between 0 and 100),
  scores_public boolean not null default true,
  votes_public boolean not null default true,
  max_applications int check (max_applications is null or max_applications > 0),
  perks jsonb not null default '[]'::jsonb check (jsonb_typeof(perks) = 'array' and octet_length(perks::text) < 12000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (year, season, tier),
  check (judge_weight + vote_weight = 100)
);
create or replace function public._comp_open(b public.comp_batches) returns boolean language sql stable set search_path = public as $$
  select b.published and b.stage = 'applying' and (b.apply_start is null or now() >= b.apply_start) and (b.apply_end is null or now() <= b.apply_end) $$;
create or replace function public._comp_voting_open(b public.comp_batches) returns boolean language sql stable set search_path = public as $$
  select b.published and b.stage = 'voting' and (b.vote_start is null or now() >= b.vote_start) and (b.vote_end is null or now() <= b.vote_end) $$;

-------------------------------------------------------------------- form builder
create table if not exists public.comp_form_fields (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.comp_batches(id) on delete cascade,     -- null = default template copied to every new batch
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  section text not null default 'startup' check (section in ('startup','founder','traction','extra')),
  type text not null check (type in ('text','textarea','select','multiselect','radio','checkbox','number','url','email','phone','date','image','team','division','district')),
  label_en text not null check (char_length(label_en) between 1 and 160), label_bn text not null check (char_length(label_bn) between 1 and 160),
  help_en text check (char_length(help_en) <= 300), help_bn text check (char_length(help_bn) <= 300),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 60),
  required boolean not null default false,
  core boolean not null default false,
  active boolean not null default true,
  public_answer boolean not null default false,
  sort int not null default 100,
  max_len int check (max_len is null or max_len between 1 and 5000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists comp_fields_batch_key on public.comp_form_fields (batch_id, key) where batch_id is not null;
create unique index if not exists comp_fields_tpl_key on public.comp_form_fields (key) where batch_id is null;

-- core fields keep their key/type and can never be switched off; a few must always be required
create or replace function public.trg_comp_field_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.core := false;
    if new.key = any (public._comp_core_keys()) then
      -- only the seeding below may create core rows (it sets app.comp_seed)
      if coalesce(current_setting('app.comp_seed', true), '') = '1' or new.batch_id is not null and exists (select 1 from public.comp_form_fields t where t.batch_id is null and t.key = new.key and t.core) and coalesce(current_setting('app.comp_copy', true), '') = '1' then
        new.core := true;
      else raise exception 'The key "%" is reserved for a built-in field', new.key; end if;
    end if;
  else
    if old.core then
      new.core := true; new.key := old.key; new.type := old.type; new.active := true; new.batch_id := old.batch_id;
    else new.core := false; new.batch_id := old.batch_id; new.key := old.key; end if;
  end if;
  if new.core and new.key in ('startup_name','founder_name','phone') then new.required := true; end if;
  if new.type in ('select','radio','multiselect') and jsonb_array_length(new.options) = 0 and not (new.core and new.key in ('industry')) then
    raise exception 'Add at least one choice for "%"', new.label_en;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists comp_field_guard on public.comp_form_fields;
create trigger comp_field_guard before insert or update on public.comp_form_fields for each row execute function public.trg_comp_field_guard();

-------------------------------------------------------------------- judging criteria (total 100 by default)
create table if not exists public.comp_criteria (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid references public.comp_batches(id) on delete cascade,     -- null = template
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name_en text not null check (char_length(name_en) between 1 and 100), name_bn text not null check (char_length(name_bn) between 1 and 100),
  desc_en text check (char_length(desc_en) <= 300), desc_bn text check (char_length(desc_bn) <= 300),
  max_points int not null check (max_points between 1 and 100),
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists comp_criteria_batch_key on public.comp_criteria (batch_id, key) where batch_id is not null;
create unique index if not exists comp_criteria_tpl_key on public.comp_criteria (key) where batch_id is null;

-------------------------------------------------------------------- applications
create table if not exists public.comp_applications (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.comp_batches(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'draft' check (status in ('draft','submitted','under_review','changes_requested','approved','waitlist','rejected','withdrawn')),
  startup_name text not null check (char_length(startup_name) between 2 and 100),
  tagline text check (char_length(tagline) <= 160),
  idea text check (char_length(idea) <= 1200),
  stage text, industry text, division text, district text, applicant_type text,
  founder_name text check (char_length(founder_name) <= 100), phone text,
  logo_url text, website_url text, video_url text,
  team_members jsonb not null default '[]'::jsonb check (jsonb_typeof(team_members) = 'array' and jsonb_array_length(team_members) <= 10),
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object' and octet_length(answers::text) < 60000),
  pay_status text not null default 'none' check (pay_status in ('none','pending','verified','rejected','waived')),
  pay_amount numeric not null default 0, pay_method text, pay_sender text, pay_trx text, pay_note text, pay_at timestamptz,
  review_note text check (char_length(review_note) <= 1000),
  feedback text check (char_length(feedback) <= 2000),
  hidden boolean not null default false,
  votes_count int not null default 0,
  judge_total numeric check (judge_total is null or (judge_total >= 0 and judge_total <= 100)),
  scores_updated_at timestamptz,
  pitch_at timestamptz, pitch_link text, pitch_note text,
  result text not null default 'pending' check (result in ('pending','participant','finalist','winner')),
  rank int, award_en text, award_bn text,
  submitted_at timestamptz, approved_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists comp_apps_name_uq on public.comp_applications (batch_id, lower(startup_name)) where status <> 'withdrawn';
create unique index if not exists comp_apps_trx_uq on public.comp_applications (upper(pay_trx)) where pay_trx is not null and pay_status in ('pending','verified');
create index if not exists comp_apps_batch_status on public.comp_applications (batch_id, status);
create index if not exists comp_apps_user on public.comp_applications (user_id);

create table if not exists public.comp_app_notes (
  application_id uuid primary key references public.comp_applications(id) on delete cascade,
  note text check (char_length(note) <= 4000), updated_at timestamptz not null default now()
);

-------------------------------------------------------------------- scores, votes, events, perks
create table if not exists public.comp_scores (
  application_id uuid not null references public.comp_applications(id) on delete cascade,
  criterion_id uuid not null references public.comp_criteria(id) on delete cascade,
  points numeric not null check (points >= 0 and points <= 100),
  note text check (char_length(note) <= 500),
  updated_at timestamptz not null default now(),
  primary key (application_id, criterion_id)
);
create table if not exists public.comp_votes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.comp_applications(id) on delete cascade,
  batch_id uuid not null references public.comp_batches(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  voided boolean not null default false, void_reason text,
  created_at timestamptz not null default now(),
  unique (application_id, user_id)
);
create index if not exists comp_votes_user_batch on public.comp_votes (user_id, batch_id);
create index if not exists comp_votes_app on public.comp_votes (application_id) where not voided;

create table if not exists public.comp_events (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.comp_batches(id) on delete cascade,
  application_id uuid references public.comp_applications(id) on delete cascade,   -- null = public batch update
  kind text not null default 'update',
  title_en text not null check (char_length(title_en) <= 200), title_bn text not null check (char_length(title_bn) <= 200),
  body_en text check (char_length(body_en) <= 1000), body_bn text check (char_length(body_bn) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists comp_events_batch on public.comp_events (batch_id, created_at desc);
create index if not exists comp_events_app on public.comp_events (application_id, created_at desc) where application_id is not null;

create table if not exists public.comp_app_perks (
  application_id uuid not null references public.comp_applications(id) on delete cascade,
  perk_key text not null check (perk_key ~ '^[a-z][a-z0-9_]{1,30}$'),
  done boolean not null default false, note text check (char_length(note) <= 300), done_at timestamptz,
  primary key (application_id, perk_key)
);

-------------------------------------------------------------------- certificates
create table if not exists public.comp_certificates (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^VOSB-[A-Z0-9]{3,8}-[0-9]{3,6}-[0-9A-F]{6}$'),
  batch_id uuid not null references public.comp_batches(id) on delete restrict,
  application_id uuid references public.comp_applications(id) on delete set null,
  seq int not null,
  holder_name text not null check (char_length(holder_name) between 2 and 100),
  holder_role text not null default 'Founder' check (char_length(holder_role) <= 60),
  startup_name text not null,
  kind text not null check (kind in ('participant','finalist','winner')),
  rank int, award_en text, award_bn text,
  status text not null default 'valid' check (status in ('valid','revoked','superseded')),
  revoke_reason text,
  issued_at timestamptz not null default now(),
  unique (batch_id, seq)
);
create unique index if not exists comp_cert_holder_uq on public.comp_certificates (application_id, lower(holder_name)) where status = 'valid' and application_id is not null;

-------------------------------------------------------------------- RLS + grants (reads only; writes go through functions)
do $$ declare t text; begin
  foreach t in array array['comp_batches','comp_form_fields','comp_criteria','comp_applications','comp_app_notes','comp_scores','comp_votes','comp_events','comp_app_perks','comp_certificates'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

drop policy if exists "Public reads published batches" on public.comp_batches;
create policy "Public reads published batches" on public.comp_batches for select to anon, authenticated using (published and stage <> 'draft');
drop policy if exists "Admin manages batches" on public.comp_batches;
create policy "Admin manages batches" on public.comp_batches for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.comp_batches to anon, authenticated;
grant insert, update on public.comp_batches to authenticated;

drop policy if exists "Public reads batch form fields" on public.comp_form_fields;
create policy "Public reads batch form fields" on public.comp_form_fields for select to anon, authenticated using (batch_id is not null and exists (select 1 from public.comp_batches b where b.id = batch_id and b.published and b.stage <> 'draft'));
drop policy if exists "Admin manages form fields" on public.comp_form_fields;
create policy "Admin manages form fields" on public.comp_form_fields for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.comp_form_fields to anon, authenticated;
grant insert, update on public.comp_form_fields to authenticated;

drop policy if exists "Public reads batch criteria" on public.comp_criteria;
create policy "Public reads batch criteria" on public.comp_criteria for select to anon, authenticated using (batch_id is not null and active and exists (select 1 from public.comp_batches b where b.id = batch_id and b.published and b.stage <> 'draft'));
drop policy if exists "Admin manages criteria" on public.comp_criteria;
create policy "Admin manages criteria" on public.comp_criteria for all to authenticated using (public.is_admin()) with check (public.is_admin());
grant select on public.comp_criteria to anon, authenticated;
grant insert, update on public.comp_criteria to authenticated;

drop policy if exists "Owner reads own applications" on public.comp_applications;
create policy "Owner reads own applications" on public.comp_applications for select to authenticated using (user_id = (select auth.uid()) or public.is_admin());
grant select on public.comp_applications to authenticated;

drop policy if exists "Admin reads app notes" on public.comp_app_notes;
create policy "Admin reads app notes" on public.comp_app_notes for select to authenticated using (public.is_admin());
grant select on public.comp_app_notes to authenticated;

drop policy if exists "Owner reads own scores" on public.comp_scores;
create policy "Owner reads own scores" on public.comp_scores for select to authenticated using (public.is_admin() or exists (select 1 from public.comp_applications a where a.id = application_id and a.user_id = (select auth.uid())));
grant select on public.comp_scores to authenticated;

drop policy if exists "Own votes" on public.comp_votes;
create policy "Own votes" on public.comp_votes for select to authenticated using (user_id = (select auth.uid()) or public.is_admin());
grant select on public.comp_votes to authenticated;

drop policy if exists "Public reads batch updates" on public.comp_events;
create policy "Public reads batch updates" on public.comp_events for select to anon, authenticated using (application_id is null and exists (select 1 from public.comp_batches b where b.id = batch_id and b.published and b.stage <> 'draft'));
drop policy if exists "Owner reads own events" on public.comp_events;
create policy "Owner reads own events" on public.comp_events for select to authenticated using (public.is_admin() or (application_id is not null and exists (select 1 from public.comp_applications a where a.id = application_id and a.user_id = (select auth.uid()))));
grant select on public.comp_events to anon, authenticated;

drop policy if exists "Owner reads own perks" on public.comp_app_perks;
create policy "Owner reads own perks" on public.comp_app_perks for select to authenticated using (public.is_admin() or exists (select 1 from public.comp_applications a where a.id = application_id and a.user_id = (select auth.uid())));
grant select on public.comp_app_perks to authenticated;

drop policy if exists "Owner reads own certificates" on public.comp_certificates;
create policy "Owner reads own certificates" on public.comp_certificates for select to authenticated using (public.is_admin() or exists (select 1 from public.comp_applications a where a.id = application_id and a.user_id = (select auth.uid())));
grant select on public.comp_certificates to authenticated;

-- touch updated_at
drop trigger if exists comp_batches_touch on public.comp_batches;
create trigger comp_batches_touch before update on public.comp_batches for each row execute function public.touch_updated_at();
drop trigger if exists comp_apps_touch on public.comp_applications;
create trigger comp_apps_touch before update on public.comp_applications for each row execute function public.touch_updated_at();

-------------------------------------------------------------------- storage: startup logos
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('comp-media', 'comp-media', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "Users upload own comp media" on storage.objects;
create policy "Users upload own comp media" on storage.objects for insert to authenticated with check (bucket_id = 'comp-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
drop policy if exists "Users delete own comp media" on storage.objects;
create policy "Users delete own comp media" on storage.objects for delete to authenticated using (bucket_id = 'comp-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));

-------------------------------------------------------------------- value cleaner for form answers
create or replace function public._comp_val(v jsonb, ftype text, opts jsonb, mx int, lbl text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s text; r jsonb; el jsonb; ids text[]; x text; n numeric; out jsonb := '[]'::jsonb; nm text;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if ftype in ('select','radio','multiselect') then
    select coalesce(array_agg(e ->> 'id'), '{}') into ids from jsonb_array_elements(opts) e;
  end if;
  if ftype = 'checkbox' then
    if jsonb_typeof(v) = 'boolean' then return v; end if;
    return to_jsonb((v #>> '{}') in ('true','1','yes'));
  elsif ftype = 'multiselect' then
    if jsonb_typeof(v) <> 'array' then raise exception 'Check "%": pick from the list', lbl; end if;
    if jsonb_array_length(v) = 0 then return null; end if;
    if jsonb_array_length(v) > 12 then raise exception 'Check "%": too many choices', lbl; end if;
    for el in select * from jsonb_array_elements(v) loop
      x := el #>> '{}';
      if x is null or not (x = any (ids)) then raise exception 'Check "%": pick from the list', lbl; end if;
      out := out || to_jsonb(x);
    end loop;
    return out;
  elsif ftype = 'team' then
    if jsonb_typeof(v) <> 'array' then raise exception 'Check "%": team list is not valid', lbl; end if;
    if jsonb_array_length(v) = 0 then return null; end if;
    if jsonb_array_length(v) > 10 then raise exception 'You can list up to 10 team members'; end if;
    for el in select * from jsonb_array_elements(v) loop
      if jsonb_typeof(el) <> 'object' then continue; end if;
      nm := public._txt(el ->> 'name', 80);
      if nm is null then continue; end if;
      out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('name', nm, 'role', public._txt(el ->> 'role', 60),
               'email', case when lower(coalesce(el ->> 'email','')) ~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' and char_length(el ->> 'email') <= 120 then lower(el ->> 'email') end)));
    end loop;
    if jsonb_array_length(out) = 0 then return null; end if;
    return out;
  end if;
  if jsonb_typeof(v) not in ('string','number') then raise exception 'Check "%"', lbl; end if;
  s := v #>> '{}';
  if ftype = 'textarea' then s := public._txt(s, coalesce(mx, 2000));
  elsif ftype in ('text','division','district') then s := public._txt(regexp_replace(s, '[\r\n]+', ' ', 'g'), coalesce(mx, 200));
  else s := public._txt(regexp_replace(s, '[\r\n]+', ' ', 'g'), 400); end if;
  if s is null then return null; end if;
  if ftype in ('select','radio') then
    if not (s = any (ids)) then raise exception 'Check "%": pick from the list', lbl; end if;
  elsif ftype = 'phone' then
    s := regexp_replace(s, '[\s-]', '', 'g');
    if s !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Check "%": enter a Bangladesh mobile number (01XXXXXXXXX)', lbl; end if;
    s := regexp_replace(s, '^\+?88', '');
  elsif ftype = 'email' then
    s := lower(s);
    if s !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' or char_length(s) > 120 then raise exception 'Check "%": enter a valid email', lbl; end if;
  elsif ftype = 'url' then
    if public._url(s, 300) is null then raise exception 'Check "%": the link must start with https://', lbl; end if;
  elsif ftype = 'image' then
    if public._own_img(s, 'comp-media') is null then raise exception 'Check "%": upload the image again', lbl; end if;
  elsif ftype = 'date' then
    if s !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Check "%": enter a date', lbl; end if;
    begin perform s::date; exception when others then raise exception 'Check "%": enter a real date', lbl; end;
  elsif ftype = 'number' then
    n := public._num(s);
    if n is null or abs(n) > 1000000000000 then raise exception 'Check "%": enter a number', lbl; end if;
    return to_jsonb(n);
  end if;
  return to_jsonb(s);
end $$;

-------------------------------------------------------------------- ranking (internal)
create or replace function public._comp_ranked(p_batch uuid)
returns table (app_id uuid, votes int, judge numeric, final numeric, rnk int)
language sql stable security definer set search_path = public as $$
  with b as (select judge_weight jw, vote_weight vw from public.comp_batches where id = p_batch),
  a as (select id, votes_count v, coalesce(judge_total, 0) j, approved_at, created_at from public.comp_applications where batch_id = p_batch and status = 'approved' and not hidden),
  m as (select greatest(coalesce(max(v), 0), 1) mv from a),
  s as (select a.id, a.v, a.j, a.approved_at, a.created_at, round((a.j * b.jw / 100.0) + ((a.v::numeric / m.mv) * 100 * b.vw / 100.0), 2) f from a, b, m)
  select s.id, s.v, s.j, s.f, (rank() over (order by s.f desc, s.v desc, s.j desc))::int from s $$;

create or replace function public._comp_recalc(p_app uuid) returns void language plpgsql security definer set search_path = public as $$
declare tot numeric; mx numeric; cnt int; upd timestamptz;
begin
  select coalesce(sum(s.points), 0), count(*), max(s.updated_at) into tot, cnt, upd
    from public.comp_scores s join public.comp_criteria c on c.id = s.criterion_id where s.application_id = p_app and c.active;
  select coalesce(sum(c.max_points), 0) into mx from public.comp_criteria c join public.comp_applications a on a.batch_id = c.batch_id where a.id = p_app and c.active;
  update public.comp_applications set judge_total = case when cnt = 0 or mx <= 0 then null else least(100, round(tot / mx * 100, 2)) end where id = p_app;
end $$;

create or replace function public.trg_comp_criteria_recalc() returns trigger language plpgsql security definer set search_path = public as $$
declare bid uuid := coalesce(new.batch_id, old.batch_id); r record;
begin
  if bid is not null then
    for r in select distinct s.application_id from public.comp_scores s join public.comp_applications a on a.id = s.application_id where a.batch_id = bid loop
      perform public._comp_recalc(r.application_id);
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists comp_criteria_recalc on public.comp_criteria;
create trigger comp_criteria_recalc after insert or update or delete on public.comp_criteria for each row execute function public.trg_comp_criteria_recalc();

-- vote counter
create or replace function public.trg_comp_vote_count() returns trigger language plpgsql security definer set search_path = public as $$
declare aid uuid := coalesce(new.application_id, old.application_id);
begin
  update public.comp_applications set votes_count = (select count(*) from public.comp_votes v where v.application_id = aid and not v.voided) where id = aid;
  return null;
end $$;
drop trigger if exists comp_vote_count on public.comp_votes;
create trigger comp_vote_count after insert or update or delete on public.comp_votes for each row execute function public.trg_comp_vote_count();

-------------------------------------------------------------------- copy default form + criteria into every new batch
create or replace function public.trg_comp_batch_new() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.comp_copy', '1', true);
  insert into public.comp_form_fields (batch_id, key, section, type, label_en, label_bn, help_en, help_bn, options, required, core, active, public_answer, sort, max_len)
    select new.id, key, section, type, label_en, label_bn, help_en, help_bn, options, required, core, active, public_answer, sort, max_len from public.comp_form_fields where batch_id is null;
  insert into public.comp_criteria (batch_id, key, name_en, name_bn, desc_en, desc_bn, max_points, sort, active)
    select new.id, key, name_en, name_bn, desc_en, desc_bn, max_points, sort, active from public.comp_criteria where batch_id is null;
  perform set_config('app.comp_copy', '', true);
  if new.perks = '[]'::jsonb then
    update public.comp_batches set perks = public._comp_default_perks() where id = new.id;
  end if;
  return null;
end $$;
create or replace function public._comp_default_perks() returns jsonb language sql immutable set search_path = public as $$
  select jsonb_build_array(
    jsonb_build_object('key','media','icon','📣','en','Media Coverage','bn','মিডিয়া কভারেজ','d_en','30K+ new people get to know your startup through articles, graphic posts and video on VOSB.','d_bn','VOSB-এর আর্টিকেল, গ্রাফিক পোস্ট ও ভিডিওর মাধ্যমে ৩০ হাজার+ নতুন মানুষ আপনার স্টার্টআপকে চিনবে।'),
    jsonb_build_object('key','soft_launch','icon','🚀','en','Product Soft Launch','bn','প্রোডাক্ট সফট লঞ্চ','d_en','We help you launch your product softly to a real audience.','d_bn','আসল দর্শকদের সামনে আপনার প্রোডাক্টের সফট লঞ্চে আমরা সাহায্য করব।'),
    jsonb_build_object('key','certificate','icon','🎓','en','Winner Certificate','bn','বিজয়ী সনদ','d_en','A verified certificate with a unique number that anyone can check online.','d_bn','অনন্য নম্বরসহ যাচাইযোগ্য সনদ — যে কেউ অনলাইনে মিলিয়ে দেখতে পারবে।'),
    jsonb_build_object('key','listing','icon','🏢','en','Company Listing for Funding','bn','ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং','d_en','Your startup is listed in the VOSB company directory where investors look.','d_bn','বিনিয়োগকারীরা যেখানে খোঁজেন, সেই VOSB কোম্পানি ডিরেক্টরিতে আপনার স্টার্টআপ।'),
    jsonb_build_object('key','prize','icon','🏆','en','Prizes & Support','bn','পুরস্কার ও সহায়তা','d_en','Fund or other support, where the batch offers it.','d_bn','ব্যাচে থাকলে ফান্ড বা অন্যান্য সহায়তা।')) $$;
drop trigger if exists comp_batch_new on public.comp_batches;
create trigger comp_batch_new after insert on public.comp_batches for each row execute function public.trg_comp_batch_new();

-------------------------------------------------------------------- stage changes: public update + messages + certificates
create or replace function public.trg_comp_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare t_en text; t_bn text; b_en text; b_bn text; r record; rk int := public._comp_stage_rank(new.stage);
begin
  if new.stage = old.stage then return null; end if;
  select case new.stage when 'announced' then 'New batch announced' when 'applying' then 'Applications are open' when 'reviewing' then 'Applications closed — review has started'
    when 'voting' then 'Voting is open!' when 'pitching' then 'Pitch round has started' when 'results' then 'Results are announced' when 'closed' then 'This batch is closed' else null end,
  case new.stage when 'announced' then 'নতুন ব্যাচ ঘোষণা' when 'applying' then 'আবেদন শুরু হয়েছে' when 'reviewing' then 'আবেদন শেষ — রিভিউ শুরু হয়েছে'
    when 'voting' then 'ভোট শুরু হয়েছে!' when 'pitching' then 'পিচ রাউন্ড শুরু হয়েছে' when 'results' then 'ফলাফল ঘোষণা হয়েছে' when 'closed' then 'ব্যাচটি শেষ হয়েছে' else null end into t_en, t_bn;
  if t_en is null or not new.published then return null; end if;
  b_en := case new.stage when 'voting' then 'Open the startups and vote for your favourites.' when 'results' then 'See the winners, the final scores and your certificate.' when 'applying' then 'Send your startup before the last date.' else null end;
  b_bn := case new.stage when 'voting' then 'স্টার্টআপগুলো দেখুন এবং আপনার পছন্দেরটিকে ভোট দিন।' when 'results' then 'বিজয়ীদের তালিকা, চূড়ান্ত স্কোর ও আপনার সনদ দেখুন।' when 'applying' then 'শেষ তারিখের আগে আপনার স্টার্টআপ জমা দিন।' else null end;
  insert into public.comp_events (batch_id, kind, title_en, title_bn, body_en, body_bn) values (new.id, 'stage', new.name_en || ' — ' || t_en, new.name_bn || ' — ' || t_bn, b_en, b_bn);
  if rk >= 3 then
    for r in select distinct user_id from public.comp_applications where batch_id = new.id and status in ('submitted','under_review','changes_requested','approved','waitlist') loop
      perform public._notify(r.user_id, false, 'comp_stage', new.name_en || ': ' || t_en, new.name_bn || ': ' || t_bn, coalesce(b_en, ''), coalesce(b_bn, ''), '/competition#/my');
    end loop;
  end if;
  if new.stage = 'results' then perform public._comp_issue(new.id); end if;
  return null;
end $$;
drop trigger if exists comp_stage on public.comp_batches;
create trigger comp_stage after update of stage on public.comp_batches for each row execute function public.trg_comp_stage();

-------------------------------------------------------------------- certificate issuing (idempotent)
create or replace function public._comp_issue(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; a record; h record; k text; made int := 0; sup int := 0; seq int; existing public.comp_certificates; lock_k bigint := hashtextextended('comp_issue:' || p_batch::text, 0);
begin
  perform pg_advisory_xact_lock(lock_k);
  select * into b from public.comp_batches where id = p_batch;
  if not found then return jsonb_build_object('issued', 0, 'replaced', 0); end if;
  for a in select * from public.comp_applications where batch_id = p_batch and status = 'approved' and not hidden loop
    k := case a.result when 'winner' then 'winner' when 'finalist' then 'finalist' else 'participant' end;
    for h in
      select distinct on (lower(nm)) nm, rl from (
        select coalesce(public._txt(a.founder_name, 100), 'Founder') nm, 'Founder' rl, 0 o
        union all
        select public._txt(e ->> 'name', 100), coalesce(public._txt(e ->> 'role', 60), 'Co-founder'), 1 from jsonb_array_elements(a.team_members) e
      ) q where nm is not null and char_length(nm) >= 2 order by lower(nm), o
    loop
      select * into existing from public.comp_certificates where application_id = a.id and lower(holder_name) = lower(h.nm) and status = 'valid';
      if found then
        if existing.kind = k and existing.rank is not distinct from (case when k = 'winner' then a.rank end) and existing.award_en is not distinct from a.award_en then continue; end if;
        update public.comp_certificates set status = 'superseded' where id = existing.id; sup := sup + 1;
      end if;
      seq := coalesce((select max(c.seq) from public.comp_certificates c where c.batch_id = p_batch), 0) + 1;
      insert into public.comp_certificates (code, batch_id, application_id, seq, holder_name, holder_role, startup_name, kind, rank, award_en, award_bn)
      values ('VOSB-' || b.code || '-' || lpad(seq::text, 5, '0') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)),
              p_batch, a.id, seq, h.nm, h.rl, a.startup_name, k, case when k = 'winner' then a.rank end, case when k <> 'participant' then a.award_en end, case when k <> 'participant' then a.award_bn end);
      made := made + 1;
    end loop;
  end loop;
  return jsonb_build_object('issued', made, 'replaced', sup);
end $$;

-------------------------------------------------------------------- PUBLIC READ FUNCTIONS
create or replace function public.comp_public_info() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('cert', coalesce((select value from public.site_settings where key = 'comp_cert'), '{}'::jsonb), 'faq', (select value from public.site_settings where key = 'comp_faq')) $$;

create or replace function public.comp_batch_stats(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches;
begin
  if not public.rl_hit('comp_stats', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into b from public.comp_batches where id = p_batch and published and stage <> 'draft';
  if not found then return null; end if;
  return jsonb_build_object(
    'applied', (select count(*) from public.comp_applications where batch_id = b.id and status in ('submitted','under_review','changes_requested','approved','waitlist')),
    'startups', case when public._comp_stage_rank(b.stage) >= 4 then (select count(*) from public.comp_applications where batch_id = b.id and status = 'approved' and not hidden) end,
    'votes', case when b.votes_public or public._comp_stage_rank(b.stage) >= 6 then (select count(*) from public.comp_votes where batch_id = b.id and not voided) end,
    'open', public._comp_open(b), 'voting_open', public._comp_voting_open(b));
end $$;

create or replace function public.comp_batch_updates(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.rl_hit('comp_upd', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select e.id, e.kind, e.title_en, e.title_bn, e.body_en, e.body_bn, e.created_at from public.comp_events e join public.comp_batches b on b.id = e.batch_id
    where e.batch_id = p_batch and e.application_id is null and b.published and b.stage <> 'draft' order by e.created_at desc limit 30) x), '[]'::jsonb);
end $$;

create or replace function public.comp_public_apps(p_batch uuid, p_sort text default 'votes', p_q text default null, p_limit int default 24, p_offset int default 0)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; uid uuid := auth.uid(); q text := lower(coalesce(public._txt(p_q, 60), '')); rk int; showj boolean; showv boolean; showr boolean; tot int; items jsonb; srt text := coalesce(p_sort, 'votes');
begin
  if not public.rl_hit('comp_list', 400, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into b from public.comp_batches where id = p_batch and published and stage <> 'draft';
  rk := public._comp_stage_rank(b.stage);
  if not found or rk < 4 then return jsonb_build_object('total', 0, 'items', '[]'::jsonb, 'visible', false); end if;
  showj := b.scores_public and rk >= 5; showv := b.votes_public or rk >= 6; showr := rk >= 6;
  if srt not in ('votes','rank','new','name') then srt := 'votes'; end if;
  with r as (select * from public._comp_ranked(b.id)),
  l as (select a.*, r.final, r.rnk from public.comp_applications a join r on r.app_id = a.id
        where a.batch_id = b.id and (q = '' or position(q in lower(a.startup_name || ' ' || coalesce(a.tagline, '') || ' ' || coalesce(a.industry, ''))) > 0))
  select (select count(*) from l),
    coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'startup_name', x.startup_name, 'tagline', x.tagline, 'idea', x.idea, 'stage', x.stage, 'industry', x.industry,
        'division', x.division, 'district', x.district, 'logo_url', x.logo_url, 'video_url', x.video_url, 'website_url', x.website_url, 'founder_name', x.founder_name,
        'votes', case when showv then x.votes_count end, 'judge', case when showj then x.judge_total end, 'final', case when showj then x.final end,
        'rank', case when showr and x.result in ('winner','finalist') then x.rank end, 'result', case when showr then x.result end, 'award_en', case when showr then x.award_en end, 'award_bn', case when showr then x.award_bn end,
        'me_voted', exists (select 1 from public.comp_votes v where v.application_id = x.id and v.user_id = uid and not v.voided),
        'mine', x.user_id = uid) order by x.ord) from (
      select l.*, row_number() over (order by
        case when srt = 'votes' and showv then l.votes_count end desc nulls last,
        case when srt = 'rank' and showj then l.final end desc nulls last,
        case when srt = 'new' then extract(epoch from l.approved_at) end desc nulls last,
        lower(l.startup_name), l.id) ord from l
      order by ord limit greatest(1, least(coalesce(p_limit, 24), 60)) offset greatest(0, coalesce(p_offset, 0))) x), '[]'::jsonb)
  into tot, items;
  return jsonb_build_object('total', tot, 'items', items, 'visible', true, 'voting_open', public._comp_voting_open(b));
end $$;

create or replace function public.comp_public_app(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; b public.comp_batches; uid uuid := auth.uid(); rk int; showj boolean; showv boolean; showr boolean; fin record;
begin
  if not public.rl_hit('comp_one', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into a from public.comp_applications where id = p_id and status = 'approved' and not hidden;
  if not found then return null; end if;
  select * into b from public.comp_batches where id = a.batch_id and published and stage <> 'draft';
  rk := public._comp_stage_rank(b.stage);
  if not found or rk < 4 then return null; end if;
  showj := b.scores_public and rk >= 5; showv := b.votes_public or rk >= 6; showr := rk >= 6;
  select * into fin from public._comp_ranked(b.id) where app_id = a.id;
  return jsonb_build_object('id', a.id, 'batch_id', b.id, 'startup_name', a.startup_name, 'tagline', a.tagline, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry,
    'division', a.division, 'district', a.district, 'logo_url', a.logo_url, 'video_url', a.video_url, 'website_url', a.website_url, 'founder_name', a.founder_name,
    'team', (select coalesce(jsonb_agg(jsonb_build_object('name', e ->> 'name', 'role', e ->> 'role')), '[]'::jsonb) from jsonb_array_elements(a.team_members) e),
    'votes', case when showv then a.votes_count end, 'judge', case when showj then a.judge_total end, 'final', case when showj then fin.final end,
    'rank', case when showr and a.result in ('winner','finalist') then a.rank end, 'result', case when showr then a.result end,
    'award_en', case when showr then a.award_en end, 'award_bn', case when showr then a.award_bn end,
    'scores', case when showj then (select coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'name_en', c.name_en, 'name_bn', c.name_bn, 'max', c.max_points, 'points', s.points, 'updated_at', s.updated_at) order by c.sort, c.name_en), '[]'::jsonb)
         from public.comp_criteria c left join public.comp_scores s on s.criterion_id = c.id and s.application_id = a.id where c.batch_id = b.id and c.active) else null end,
    'scores_updated_at', case when showj then a.scores_updated_at end,
    'answers', (select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'type', f.type, 'label_en', f.label_en, 'label_bn', f.label_bn, 'options', f.options, 'value', a.answers -> f.key) order by f.sort), '[]'::jsonb)
         from public.comp_form_fields f where f.batch_id = b.id and f.active and f.public_answer and not f.core and a.answers ? f.key),
    'pitch_at', case when rk >= 5 then a.pitch_at end, 'pitch_link', case when rk >= 6 then a.pitch_link end,
    'me_voted', exists (select 1 from public.comp_votes v where v.application_id = a.id and v.user_id = uid and not v.voided),
    'mine', a.user_id = uid, 'voting_open', public._comp_voting_open(b));
end $$;

create or replace function public.comp_verify_certificate(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare rec record; v_code text := upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'));
begin
  if not public.rl_hit('comp_verify', 20, 600) then raise exception 'Too many checks — please wait a few minutes' using errcode = '54000'; end if;
  if v_code !~ '^VOSB-[A-Z0-9]{3,8}-[0-9]{3,6}-[0-9A-F]{6}$' then return jsonb_build_object('found', false); end if;
  select c.code as ccode, c.holder_name, c.holder_role, c.startup_name, c.kind, c.rank, c.award_en, c.award_bn, c.status, c.issued_at, b.name_en, b.name_bn into rec
    from public.comp_certificates c join public.comp_batches b on b.id = c.batch_id where c.code = v_code;
  if not found then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'code', rec.ccode, 'holder_name', rec.holder_name, 'holder_role', rec.holder_role, 'startup_name', rec.startup_name, 'kind', rec.kind, 'rank', rec.rank,
    'award_en', rec.award_en, 'award_bn', rec.award_bn, 'status', rec.status, 'issued_at', rec.issued_at, 'batch_en', rec.name_en, 'batch_bn', rec.name_bn);
end $$;

-------------------------------------------------------------------- SIGNED-IN FUNCTIONS
create or replace function public.comp_my_votes(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b public.comp_batches; used int;
begin
  if uid is null then return jsonb_build_object('ids', '[]'::jsonb, 'left', 0, 'limit', 0); end if;
  select * into b from public.comp_batches where id = p_batch and published;
  if not found then return jsonb_build_object('ids', '[]'::jsonb, 'left', 0, 'limit', 0); end if;
  select count(*) into used from public.comp_votes where batch_id = b.id and user_id = uid and not voided;
  return jsonb_build_object('ids', coalesce((select jsonb_agg(application_id) from public.comp_votes where batch_id = b.id and user_id = uid and not voided), '[]'::jsonb),
    'left', greatest(b.votes_per_user - used, 0), 'limit', b.votes_per_user);
end $$;

create or replace function public.comp_vote(p_app uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.comp_applications; b public.comp_batches; used int; ins int; v public.comp_votes;
begin
  if uid is null then raise exception 'Please sign in to vote' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Please confirm your email address first'; end if;
  if not public.rl_user('comp_vote', 80, 3600) then raise exception 'Too many votes in a short time, please try again later' using errcode = '54000'; end if;
  select * into a from public.comp_applications where id = p_app and status = 'approved' and not hidden;
  if not found then raise exception 'Startup not found'; end if;
  select * into b from public.comp_batches where id = a.batch_id and published;
  if not found then raise exception 'Startup not found'; end if;
  if not public._comp_voting_open(b) then raise exception 'Voting is not open for this batch'; end if;
  if coalesce(p_on, true) then
    if a.user_id = uid then raise exception 'You cannot vote for your own startup'; end if;
    select * into v from public.comp_votes where application_id = a.id and user_id = uid;
    if found then
      if v.voided then raise exception 'This vote was removed by the VOSB team'; end if;
    else
      select count(*) into used from public.comp_votes where batch_id = b.id and user_id = uid and not voided;
      if used >= b.votes_per_user then raise exception 'You have used all % votes of this batch. Remove one to vote again.', b.votes_per_user; end if;
      insert into public.comp_votes (application_id, batch_id, user_id) values (a.id, b.id, uid);
    end if;
  else
    delete from public.comp_votes where application_id = a.id and user_id = uid and not voided;
  end if;
  select count(*) into used from public.comp_votes where batch_id = b.id and user_id = uid and not voided;
  return jsonb_build_object('voted', exists (select 1 from public.comp_votes where application_id = a.id and user_id = uid and not voided),
    'votes', case when b.votes_public then (select votes_count from public.comp_applications where id = a.id) end, 'left', greatest(b.votes_per_user - used, 0));
end $$;

create or replace function public.comp_save_application(p_batch uuid, p_app uuid, p_data jsonb, p_submit boolean default false, p_pay jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); b public.comp_batches; a public.comp_applications; isnew boolean := false;
  d jsonb := coalesce(p_data, '{}'::jsonb); cur jsonb; f record; v jsonb; cv jsonb; ans jsonb := '{}'::jsonb; core jsonb := '{}'::jsonb;
  miss text[] := '{}'; ck text[] := public._comp_core_keys(); pm text; snd text; trx text; mm jsonb; aid uuid; nm text; cap int;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Please confirm your email address first'; end if;
  if not public.rl_user('comp_save', 60, 3600) then raise exception 'Too many attempts, please try again later' using errcode = '54000'; end if;
  if jsonb_typeof(d) <> 'object' or octet_length(d::text) > 60000 then raise exception 'Invalid form data'; end if;
  if p_app is not null then
    select * into a from public.comp_applications where id = p_app and user_id = uid;
    if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
    select * into b from public.comp_batches where id = a.batch_id;
    if a.status not in ('draft','submitted','changes_requested') then raise exception 'This application can no longer be edited'; end if;
    if a.status = 'draft' then
      if not public._comp_open(b) then raise exception 'Applications are closed for this batch'; end if;
    elsif public._comp_stage_rank(b.stage) not between 2 and 3 then raise exception 'Editing is closed for this batch'; end if;
  else
    select * into b from public.comp_batches where id = p_batch and published;
    if not found then raise exception 'Batch not found'; end if;
    if not public._comp_open(b) then raise exception 'Applications are not open for this batch'; end if;
    if (select count(*) from public.comp_applications where batch_id = b.id and user_id = uid and status <> 'withdrawn') >= 3 then raise exception 'You can send up to 3 startups to one batch'; end if;
    isnew := true;
  end if;

  if isnew then cur := '{}'::jsonb;
  else cur := jsonb_build_object('startup_name', a.startup_name, 'tagline', a.tagline, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry, 'division', a.division, 'district', a.district,
        'applicant_type', a.applicant_type, 'founder_name', a.founder_name, 'phone', a.phone, 'logo_url', a.logo_url, 'website_url', a.website_url, 'video_url', a.video_url, 'team_members', a.team_members) || a.answers;
  end if;
  cur := cur || d;

  for f in select * from public.comp_form_fields where batch_id = b.id and active order by sort loop
    v := cur -> f.key;
    cv := public._comp_val(v, f.type, f.options, f.max_len, f.label_en);
    if cv is null or (f.type = 'checkbox' and f.required and cv <> 'true'::jsonb) then
      if f.required then miss := miss || f.label_en; end if;
    end if;
    if cv is not null then
      if f.key = any (ck) then core := core || jsonb_build_object(f.key, cv); else ans := ans || jsonb_build_object(f.key, cv); end if;
    end if;
  end loop;
  nm := core ->> 'startup_name';
  if nm is null then raise exception 'Please enter your startup name'; end if;

  begin
    if isnew then
      insert into public.comp_applications (batch_id, user_id, startup_name, tagline, idea, stage, industry, division, district, applicant_type, founder_name, phone, logo_url, website_url, video_url, team_members, answers)
      values (b.id, uid, nm, core ->> 'tagline', core ->> 'idea', core ->> 'stage', core ->> 'industry', core ->> 'division', core ->> 'district', core ->> 'applicant_type', core ->> 'founder_name', core ->> 'phone',
              core ->> 'logo_url', core ->> 'website_url', core ->> 'video_url', coalesce(core -> 'team_members', '[]'::jsonb), ans)
      returning * into a;
    else
      update public.comp_applications set startup_name = nm, tagline = core ->> 'tagline', idea = core ->> 'idea', stage = core ->> 'stage', industry = core ->> 'industry', division = core ->> 'division',
        district = core ->> 'district', applicant_type = core ->> 'applicant_type', founder_name = core ->> 'founder_name', phone = core ->> 'phone', logo_url = core ->> 'logo_url',
        website_url = core ->> 'website_url', video_url = core ->> 'video_url', team_members = coalesce(core -> 'team_members', '[]'::jsonb), answers = ans where id = a.id returning * into a;
    end if;
  exception when unique_violation then raise exception 'A startup with this name is already in this batch';
  end;

  if p_submit then
    if array_length(miss, 1) > 0 then
      return jsonb_build_object('id', a.id, 'status', a.status, 'missing', to_jsonb(miss));
    end if;
    if a.status = 'draft' and b.max_applications is not null then
      select count(*) into cap from public.comp_applications where batch_id = b.id and id <> a.id and status in ('submitted','under_review','changes_requested','approved','waitlist');
      if cap >= b.max_applications then raise exception 'This batch has reached its limit of % applications', b.max_applications; end if;
    end if;
    if b.entry_fee > 0 and a.pay_status not in ('pending','verified','waived') then
      pm := p_pay ->> 'method'; trx := upper(regexp_replace(coalesce(p_pay ->> 'trx', ''), '\s', '', 'g')); snd := regexp_replace(coalesce(p_pay ->> 'sender', ''), '[\s-]', '', 'g');
      select value -> pm into mm from public.site_settings where key = 'payment_methods';
      if mm is null or coalesce((mm ->> 'enabled')::boolean, false) is not true then raise exception 'Choose a payment method that is available'; end if;
      if trx !~ '^[A-Z0-9]{8,14}$' then raise exception 'Enter the Transaction ID exactly as shown in your payment SMS (letters and numbers)'; end if;
      if snd !~ '^(\+?88)?01[3-9][0-9]{8}$' then raise exception 'Enter the mobile number you sent money from (01XXXXXXXXX)'; end if;
      snd := regexp_replace(snd, '^\+?88', '');
      if exists (select 1 from public.listing_payments where upper(trx_id) = trx and status <> 'rejected') or exists (select 1 from public.pr_orders where upper(trx_id) = trx and pay_status in ('pending','verified')) then
        raise exception 'This Transaction ID has already been used'; end if;
      begin
        update public.comp_applications set pay_status = 'pending', pay_amount = b.entry_fee, pay_method = pm, pay_sender = snd, pay_trx = trx, pay_at = now(), pay_note = null where id = a.id returning * into a;
      exception when unique_violation then raise exception 'This Transaction ID has already been used';
      end;
    end if;
    if a.status in ('draft','changes_requested') then
      update public.comp_applications set status = 'submitted', submitted_at = coalesce(submitted_at, now()), review_note = case when status = 'changes_requested' then review_note else null end where id = a.id returning * into a;
      insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (b.id, a.id, 'submitted', 'Application received', 'আবেদন জমা হয়েছে',
        'The VOSB team will review it and update you here.', 'VOSB টিম রিভিউ করে এখানে আপডেট জানাবে।');
      perform public._notify(null, true, 'comp_submitted', 'New competition application: ' || a.startup_name, 'নতুন প্রতিযোগিতার আবেদন: ' || a.startup_name, b.name_en || case when a.pay_status = 'pending' then ' · payment to check' else '' end, b.name_bn || case when a.pay_status = 'pending' then ' · পেমেন্ট যাচাই বাকি' else '' end, '/admin');
      perform public._notify(uid, false, 'comp_update', 'Application received: ' || a.startup_name, 'আবেদন জমা হয়েছে: ' || a.startup_name, 'We will review it and update you in My Competition.', 'আমরা রিভিউ করে "আমার প্রতিযোগিতা"-তে জানাব।', '/competition#/my');
    end if;
  end if;
  return jsonb_build_object('id', a.id, 'status', a.status, 'pay_status', a.pay_status, 'missing', '[]'::jsonb);
end $$;

create or replace function public.comp_withdraw_application(p_app uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.comp_applications; b public.comp_batches;
begin
  if uid is null then raise exception 'Please sign in' using errcode = '28000'; end if;
  select * into a from public.comp_applications where id = p_app and user_id = uid;
  if not found then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = a.batch_id;
  if a.status not in ('draft','submitted','changes_requested','under_review','waitlist') or public._comp_stage_rank(b.stage) >= 4 then raise exception 'This application can no longer be withdrawn'; end if;
  update public.comp_applications set status = 'withdrawn' where id = a.id;
  insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn) values (a.batch_id, a.id, 'withdrawn', 'You withdrew this application', 'আপনি আবেদনটি প্রত্যাহার করেছেন');
  return jsonb_build_object('id', a.id, 'status', 'withdrawn');
end $$;

create or replace function public.comp_my_applications() returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(q.x order by q.created_at desc) from (
    select jsonb_build_object(
      'id', a.id, 'batch_id', a.batch_id, 'status', a.status, 'startup_name', a.startup_name, 'tagline', a.tagline, 'logo_url', a.logo_url, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry,
      'founder_name', a.founder_name, 'team_members', a.team_members, 'review_note', a.review_note, 'feedback', a.feedback, 'hidden', a.hidden,
      'pay_status', a.pay_status, 'pay_amount', a.pay_amount, 'pay_method', a.pay_method, 'pay_trx', a.pay_trx, 'pay_note', a.pay_note,
      'votes', a.votes_count, 'judge', a.judge_total, 'scores_updated_at', a.scores_updated_at, 'pitch_at', a.pitch_at, 'pitch_link', a.pitch_link, 'pitch_note', a.pitch_note,
      'result', a.result, 'rank', a.rank, 'award_en', a.award_en, 'award_bn', a.award_bn, 'final', (select r.final from public._comp_ranked(a.batch_id) r where r.app_id = a.id), 'place', (select r.rnk from public._comp_ranked(a.batch_id) r where r.app_id = a.id),
      'created_at', a.created_at, 'submitted_at', a.submitted_at,
      'batch', jsonb_build_object('id', b.id, 'slug', b.slug, 'name_en', b.name_en, 'name_bn', b.name_bn, 'stage', b.stage, 'entry_fee', b.entry_fee, 'perks', b.perks, 'winners_count', b.winners_count, 'scores_public', b.scores_public),
      'scores', (select coalesce(jsonb_agg(jsonb_build_object('name_en', c.name_en, 'name_bn', c.name_bn, 'max', c.max_points, 'points', s.points, 'note', s.note, 'updated_at', s.updated_at) order by c.sort), '[]'::jsonb)
                 from public.comp_criteria c left join public.comp_scores s on s.criterion_id = c.id and s.application_id = a.id where c.batch_id = b.id and c.active),
      'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'title_en', e.title_en, 'title_bn', e.title_bn, 'body_en', e.body_en, 'body_bn', e.body_bn, 'created_at', e.created_at) order by e.created_at desc), '[]'::jsonb)
                 from (select * from public.comp_events e0 where e0.batch_id = b.id and (e0.application_id = a.id or e0.application_id is null) order by e0.created_at desc limit 40) e),
      'perks_done', (select coalesce(jsonb_agg(jsonb_build_object('key', p.perk_key, 'done', p.done, 'note', p.note, 'done_at', p.done_at)), '[]'::jsonb) from public.comp_app_perks p where p.application_id = a.id),
      'certs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'code', c.code, 'holder_name', c.holder_name, 'holder_role', c.holder_role, 'startup_name', c.startup_name, 'kind', c.kind, 'rank', c.rank,
                  'award_en', c.award_en, 'award_bn', c.award_bn, 'issued_at', c.issued_at, 'batch_en', b.name_en, 'batch_bn', b.name_bn) order by c.seq), '[]'::jsonb)
                 from public.comp_certificates c where c.application_id = a.id and c.status = 'valid')
    ) as x, a.created_at
    from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where a.user_id = uid) q), '[]'::jsonb);
end $$;

-------------------------------------------------------------------- ADMIN FUNCTIONS

create or replace function public._comp_msg(p_status text, out t_en text, out t_bn text) language sql immutable set search_path = public as $$
  select case p_status when 'approved' then 'Approved — you are in the competition!' when 'waitlist' then 'You are on the waiting list' when 'rejected' then 'Application not approved'
         when 'changes_requested' then 'Changes needed on your application' when 'under_review' then 'Your application is under review' else 'Application updated' end,
         case p_status when 'approved' then 'অনুমোদিত — আপনি প্রতিযোগিতায় আছেন!' when 'waitlist' then 'আপনি অপেক্ষমাণ তালিকায় আছেন' when 'rejected' then 'আবেদন অনুমোদন হয়নি'
         when 'changes_requested' then 'আপনার আবেদনে পরিবর্তন দরকার' when 'under_review' then 'আপনার আবেদন রিভিউ হচ্ছে' else 'আবেদন আপডেট হয়েছে' end $$;

create or replace function public.admin_comp_review(p_app uuid, p_status text, p_note text default null, p_admin_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; b public.comp_batches; nt text := public._txt(p_note, 1000); m record;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('under_review','changes_requested','approved','waitlist','rejected','submitted') then raise exception 'bad status'; end if;
  if p_status in ('changes_requested','rejected') and nt is null then raise exception 'Please write the reason for the applicant'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found then raise exception 'Application not found'; end if;
  if a.status in ('draft','withdrawn') then raise exception 'This application is not submitted yet'; end if;
  select * into b from public.comp_batches where id = a.batch_id;
  if p_status = 'approved' and b.entry_fee > 0 and a.pay_status not in ('verified','waived') then raise exception 'Verify or waive the payment before approving'; end if;
  update public.comp_applications set status = p_status, review_note = case when p_status in ('approved','under_review','submitted') then coalesce(nt, review_note) else nt end,
    approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end where id = p_app returning * into a;
  if p_admin_note is not null then
    insert into public.comp_app_notes (application_id, note) values (p_app, public._txt(p_admin_note, 4000))
    on conflict (application_id) do update set note = excluded.note, updated_at = now();
  end if;
  select * into m from public._comp_msg(p_status);
  insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'status', m.t_en, m.t_bn, nt, nt);
  perform public._notify(a.user_id, false, 'comp_update', m.t_en || ': ' || a.startup_name, m.t_bn || ': ' || a.startup_name, coalesce(nt, ''), coalesce(nt, ''), '/competition#/my');
  return jsonb_build_object('id', a.id, 'status', a.status);
end $$;

create or replace function public.admin_comp_pay(p_app uuid, p_status text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; nt text := public._txt(p_note, 300);
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_status not in ('pending','verified','rejected','waived') then raise exception 'bad status'; end if;
  if p_status = 'rejected' and nt is null then raise exception 'Please write the reason for the applicant'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found then raise exception 'Application not found'; end if;
  update public.comp_applications set pay_status = p_status, pay_note = case when p_status = 'rejected' then nt else coalesce(nt, pay_note) end where id = p_app returning * into a;
  insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'payment',
    case p_status when 'verified' then 'Payment confirmed' when 'waived' then 'Entry fee waived' when 'rejected' then 'Payment not accepted' else 'Payment is being checked' end,
    case p_status when 'verified' then 'পেমেন্ট নিশ্চিত হয়েছে' when 'waived' then 'এন্ট্রি ফি মওকুফ' when 'rejected' then 'পেমেন্ট গৃহীত হয়নি' else 'পেমেন্ট যাচাই চলছে' end, nt, nt);
  if p_status <> 'pending' then
    perform public._notify(a.user_id, false, 'comp_update', case p_status when 'verified' then 'Payment confirmed' when 'waived' then 'Entry fee waived' else 'Payment not accepted' end || ': ' || a.startup_name,
      case p_status when 'verified' then 'পেমেন্ট নিশ্চিত' when 'waived' then 'এন্ট্রি ফি মওকুফ' else 'পেমেন্ট গৃহীত হয়নি' end || ': ' || a.startup_name, coalesce(nt, ''), coalesce(nt, ''), '/competition#/my');
  end if;
  return jsonb_build_object('id', a.id, 'pay_status', a.pay_status);
end $$;

create or replace function public.admin_comp_hide(p_app uuid, p_hidden boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.comp_applications set hidden = coalesce(p_hidden, false) where id = p_app;
  return jsonb_build_object('id', p_app, 'hidden', coalesce(p_hidden, false));
end $$;

create or replace function public.admin_comp_set_scores(p_app uuid, p_scores jsonb, p_feedback text default null, p_notify boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; e jsonb; cid uuid; pts numeric; mx int; n int := 0;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found or a.status <> 'approved' then raise exception 'Only approved startups can be scored'; end if;
  if jsonb_typeof(coalesce(p_scores, '[]'::jsonb)) <> 'array' then raise exception 'bad scores'; end if;
  for e in select * from jsonb_array_elements(coalesce(p_scores, '[]'::jsonb)) loop
    cid := (e ->> 'criterion_id')::uuid;
    select max_points into mx from public.comp_criteria where id = cid and batch_id = a.batch_id and active;
    if mx is null then raise exception 'Unknown criterion'; end if;
    pts := public._num(e ->> 'points');
    if pts is null then
      delete from public.comp_scores where application_id = a.id and criterion_id = cid;
    else
      if pts < 0 or pts > mx then raise exception 'Marks must be between 0 and %', mx; end if;
      insert into public.comp_scores (application_id, criterion_id, points, note) values (a.id, cid, round(pts, 1), public._txt(e ->> 'note', 500))
      on conflict (application_id, criterion_id) do update set points = excluded.points, note = excluded.note, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  perform public._comp_recalc(a.id);
  update public.comp_applications set scores_updated_at = now(), feedback = case when p_feedback is null then feedback else public._txt(p_feedback, 2000) end where id = a.id returning * into a;
  if coalesce(p_notify, true) and n > 0 then
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'scores', 'Judges updated your marks', 'বিচারকরা আপনার নম্বর আপডেট করেছেন', 'Total: ' || coalesce(a.judge_total::text, '—') || ' / 100', 'মোট: ' || coalesce(a.judge_total::text, '—') || ' / ১০০');
    perform public._notify(a.user_id, false, 'comp_update', 'Your marks were updated: ' || a.startup_name, 'আপনার নম্বর আপডেট হয়েছে: ' || a.startup_name, 'Total ' || coalesce(a.judge_total::text, '—') || ' / 100', 'মোট ' || coalesce(a.judge_total::text, '—') || ' / ১০০', '/competition#/my');
  end if;
  return jsonb_build_object('id', a.id, 'judge_total', a.judge_total, 'scores_updated_at', a.scores_updated_at);
end $$;

create or replace function public.admin_comp_set_pitch(p_app uuid, p_at timestamptz, p_link text default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; w text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_link is not null and btrim(p_link) <> '' and public._url(btrim(p_link), 300) is null then raise exception 'The link must start with https://'; end if;
  update public.comp_applications set pitch_at = p_at, pitch_link = public._url(btrim(coalesce(p_link, '')), 300), pitch_note = public._txt(p_note, 300) where id = p_app and status = 'approved' returning * into a;
  if not found then raise exception 'Only approved startups can get a pitch slot'; end if;
  if p_at is not null then
    w := to_char(p_at at time zone 'Asia/Dhaka', 'DD Mon YYYY, HH12:MI AM');
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'pitch', 'Your pitch is scheduled', 'আপনার পিচের সময় ঠিক হয়েছে', w || coalesce(' · ' || a.pitch_note, ''), w || coalesce(' · ' || a.pitch_note, ''));
    perform public._notify(a.user_id, false, 'comp_update', 'Pitch scheduled: ' || a.startup_name, 'পিচের সময়: ' || a.startup_name, w, w, '/competition#/my');
  end if;
  return jsonb_build_object('id', a.id, 'pitch_at', a.pitch_at);
end $$;

create or replace function public.admin_comp_set_result(p_app uuid, p_result text, p_rank int default null, p_award_en text default null, p_award_bn text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_result not in ('pending','participant','finalist','winner') then raise exception 'bad result'; end if;
  update public.comp_applications set result = p_result, rank = case when p_result in ('winner','finalist') then p_rank else null end,
    award_en = case when p_result in ('winner','finalist') then public._txt(p_award_en, 80) end, award_bn = case when p_result in ('winner','finalist') then public._txt(p_award_bn, 80) end
  where id = p_app and status = 'approved' returning * into a;
  if not found then raise exception 'Only approved startups can get a result'; end if;
  return jsonb_build_object('id', a.id, 'result', a.result, 'rank', a.rank);
end $$;

create or replace function public.admin_comp_auto_rank(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; w int := 0; r record;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch;
  if not found then raise exception 'Batch not found'; end if;
  for r in select x.app_id, row_number() over (order by x.final desc, x.votes desc, x.judge desc, a.approved_at, a.id)::int pos
           from public._comp_ranked(p_batch) x join public.comp_applications a on a.id = x.app_id loop
    update public.comp_applications set rank = r.pos,
      result = case when r.pos <= b.winners_count then 'winner' else 'participant' end,
      award_en = case when r.pos > b.winners_count then null when r.pos = 1 then 'Champion' when r.pos = 2 then '1st Runner-up' when r.pos = 3 then '2nd Runner-up' else 'Winner' end,
      award_bn = case when r.pos > b.winners_count then null when r.pos = 1 then 'চ্যাম্পিয়ন' when r.pos = 2 then '১ম রানার-আপ' when r.pos = 3 then '২য় রানার-আপ' else 'বিজয়ী' end
    where id = r.app_id;
    if r.pos <= b.winners_count then w := w + 1; end if;
  end loop;
  return jsonb_build_object('winners', w);
end $$;

create or replace function public.admin_comp_void_votes(p_batch uuid, p_app uuid, p_user uuid, p_void boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_app is null and p_user is null then raise exception 'Choose a startup or a person'; end if;
  update public.comp_votes set voided = coalesce(p_void, true), void_reason = case when coalesce(p_void, true) then public._txt(p_reason, 200) end
   where batch_id = p_batch and (p_app is null or application_id = p_app) and (p_user is null or user_id = p_user);
  get diagnostics n = row_count;
  return jsonb_build_object('changed', n);
end $$;

create or replace function public.admin_comp_vote_audit(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(to_jsonb(q) order by q.total desc) from (
    select a.id, a.startup_name, count(v.*) filter (where not v.voided) total, count(v.*) filter (where v.voided) voided,
      count(v.*) filter (where not v.voided and u.created_at > v.created_at - interval '24 hours') fresh_accounts,
      coalesce((select max(c) from (select count(*) c from public.comp_votes v2 where v2.application_id = a.id and not v2.voided group by date_trunc('minute', v2.created_at)) m), 0) max_per_minute,
      count(distinct split_part(lower(u.email), '@', 2)) filter (where not v.voided) email_domains
    from public.comp_applications a left join public.comp_votes v on v.application_id = a.id left join auth.users u on u.id = v.user_id
    where a.batch_id = p_batch and a.status = 'approved' group by a.id, a.startup_name) q), '[]'::jsonb);
end $$;

create or replace function public.admin_comp_stats(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, c) from (select status, count(*) c from public.comp_applications where batch_id = p_batch group by status) s), '{}'::jsonb),
    'pay_pending', (select count(*) from public.comp_applications where batch_id = p_batch and pay_status = 'pending'),
    'pay_verified', (select coalesce(sum(pay_amount), 0) from public.comp_applications where batch_id = p_batch and pay_status = 'verified'),
    'votes', (select count(*) from public.comp_votes where batch_id = p_batch and not voided),
    'voters', (select count(distinct user_id) from public.comp_votes where batch_id = p_batch and not voided),
    'voided', (select count(*) from public.comp_votes where batch_id = p_batch and voided),
    'scored', (select count(*) from public.comp_applications where batch_id = p_batch and judge_total is not null),
    'winners', (select count(*) from public.comp_applications where batch_id = p_batch and result = 'winner'),
    'certs', (select count(*) from public.comp_certificates where batch_id = p_batch and status = 'valid'));
end $$;

create or replace function public.admin_comp_set_perk(p_app uuid, p_key text, p_done boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; pn text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found then raise exception 'Application not found'; end if;
  if p_key !~ '^[a-z][a-z0-9_]{1,30}$' then raise exception 'bad perk'; end if;
  if not exists (select 1 from public.comp_batches b, jsonb_array_elements(b.perks) e where b.id = a.batch_id and e ->> 'key' = p_key) then raise exception 'This perk is not part of the batch'; end if;
  insert into public.comp_app_perks (application_id, perk_key, done, note, done_at) values (p_app, p_key, coalesce(p_done, false), public._txt(p_note, 300), case when coalesce(p_done, false) then now() end)
  on conflict (application_id, perk_key) do update set done = excluded.done, note = excluded.note, done_at = case when excluded.done then coalesce(public.comp_app_perks.done_at, now()) end;
  select e ->> 'en' into pn from public.comp_batches b, jsonb_array_elements(b.perks) e where b.id = a.batch_id and e ->> 'key' = p_key;
  if coalesce(p_done, false) then
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (a.batch_id, a.id, 'perk', 'Delivered: ' || coalesce(pn, p_key), 'প্রদান সম্পন্ন: ' || coalesce(pn, p_key), public._txt(p_note, 300), public._txt(p_note, 300));
    perform public._notify(a.user_id, false, 'comp_update', 'Winner perk delivered: ' || coalesce(pn, p_key), 'বিজয়ী সুবিধা সম্পন্ন: ' || coalesce(pn, p_key), a.startup_name, a.startup_name, '/competition#/my');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_comp_issue_certs(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return public._comp_issue(p_batch);
end $$;

create or replace function public.admin_comp_revoke_cert(p_id uuid, p_revoke boolean, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if coalesce(p_revoke, true) and public._txt(p_reason, 200) is null then raise exception 'Please write the reason'; end if;
  update public.comp_certificates set status = case when coalesce(p_revoke, true) then 'revoked' else 'valid' end, revoke_reason = case when coalesce(p_revoke, true) then public._txt(p_reason, 200) end
   where id = p_id and status <> 'superseded';
  if not found then raise exception 'Certificate not found or already replaced'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_comp_announce(p_batch uuid, p_title_en text, p_title_bn text, p_body_en text default null, p_body_bn text default null, p_notify boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; te text := public._txt(p_title_en, 200); tb text := public._txt(p_title_bn, 200); r record; n int := 0;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch;
  if not found then raise exception 'Batch not found'; end if;
  if te is null and tb is null then raise exception 'Write a title'; end if;
  insert into public.comp_events (batch_id, kind, title_en, title_bn, body_en, body_bn) values (p_batch, 'news', coalesce(te, tb), coalesce(tb, te), public._txt(p_body_en, 1000), public._txt(p_body_bn, 1000));
  if coalesce(p_notify, false) then
    for r in select distinct user_id from public.comp_applications where batch_id = p_batch and status in ('submitted','under_review','changes_requested','approved','waitlist') loop
      perform public._notify(r.user_id, false, 'comp_stage', coalesce(te, tb), coalesce(tb, te), coalesce(public._txt(p_body_en, 300), ''), coalesce(public._txt(p_body_bn, 300), ''), '/competition#/my'); n := n + 1;
    end loop;
  end if;
  return jsonb_build_object('notified', n);
end $$;

-- admin fixes a typo or a field on someone's application
create or replace function public.admin_comp_edit_application(p_app uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; cur jsonb; f record; cv jsonb; core jsonb := '{}'::jsonb; ans jsonb := '{}'::jsonb; ck text[] := public._comp_core_keys();
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found then raise exception 'Application not found'; end if;
  cur := jsonb_build_object('startup_name', a.startup_name, 'tagline', a.tagline, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry, 'division', a.division, 'district', a.district,
        'applicant_type', a.applicant_type, 'founder_name', a.founder_name, 'phone', a.phone, 'logo_url', a.logo_url, 'website_url', a.website_url, 'video_url', a.video_url, 'team_members', a.team_members) || a.answers || coalesce(p_data, '{}'::jsonb);
  for f in select * from public.comp_form_fields where batch_id = a.batch_id and active loop
    cv := public._comp_val(cur -> f.key, f.type, f.options, f.max_len, f.label_en);
    if cv is not null then if f.key = any (ck) then core := core || jsonb_build_object(f.key, cv); else ans := ans || jsonb_build_object(f.key, cv); end if; end if;
  end loop;
  if core ->> 'startup_name' is null then raise exception 'The startup name cannot be empty'; end if;
  begin
    update public.comp_applications set startup_name = core ->> 'startup_name', tagline = core ->> 'tagline', idea = core ->> 'idea', stage = core ->> 'stage', industry = core ->> 'industry', division = core ->> 'division',
      district = core ->> 'district', applicant_type = core ->> 'applicant_type', founder_name = core ->> 'founder_name', phone = core ->> 'phone', logo_url = core ->> 'logo_url',
      website_url = core ->> 'website_url', video_url = core ->> 'video_url', team_members = coalesce(core -> 'team_members', '[]'::jsonb), answers = ans where id = a.id;
  exception when unique_violation then raise exception 'A startup with this name is already in this batch';
  end;
  return jsonb_build_object('id', a.id);
end $$;

-------------------------------------------------------------------- function privileges
revoke all on function
  public._comp_stage_rank(text), public._comp_core_keys(), public._comp_open(public.comp_batches), public._comp_voting_open(public.comp_batches), public._comp_val(jsonb, text, jsonb, int, text),
  public._comp_ranked(uuid), public._comp_recalc(uuid), public._comp_issue(uuid), public._comp_default_perks(), public._comp_msg(text),
  public.trg_comp_field_guard(), public.trg_comp_criteria_recalc(), public.trg_comp_vote_count(), public.trg_comp_batch_new(), public.trg_comp_stage()
  from public, anon, authenticated;
revoke all on function
  public.comp_public_info(), public.comp_batch_stats(uuid), public.comp_batch_updates(uuid), public.comp_public_apps(uuid, text, text, int, int), public.comp_public_app(uuid), public.comp_verify_certificate(text),
  public.comp_my_votes(uuid), public.comp_vote(uuid, boolean), public.comp_save_application(uuid, uuid, jsonb, boolean, jsonb), public.comp_withdraw_application(uuid), public.comp_my_applications(),
  public.admin_comp_review(uuid, text, text, text), public.admin_comp_pay(uuid, text, text), public.admin_comp_hide(uuid, boolean), public.admin_comp_set_scores(uuid, jsonb, text, boolean),
  public.admin_comp_set_pitch(uuid, timestamptz, text, text), public.admin_comp_set_result(uuid, text, int, text, text), public.admin_comp_auto_rank(uuid), public.admin_comp_void_votes(uuid, uuid, uuid, boolean, text),
  public.admin_comp_vote_audit(uuid), public.admin_comp_stats(uuid), public.admin_comp_set_perk(uuid, text, boolean, text), public.admin_comp_issue_certs(uuid), public.admin_comp_revoke_cert(uuid, boolean, text),
  public.admin_comp_announce(uuid, text, text, text, text, boolean), public.admin_comp_edit_application(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.comp_public_info(), public.comp_batch_stats(uuid), public.comp_batch_updates(uuid), public.comp_public_apps(uuid, text, text, int, int), public.comp_public_app(uuid), public.comp_verify_certificate(text) to anon, authenticated;
grant execute on function
  public.comp_my_votes(uuid), public.comp_vote(uuid, boolean), public.comp_save_application(uuid, uuid, jsonb, boolean, jsonb), public.comp_withdraw_application(uuid), public.comp_my_applications(),
  public.admin_comp_review(uuid, text, text, text), public.admin_comp_pay(uuid, text, text), public.admin_comp_hide(uuid, boolean), public.admin_comp_set_scores(uuid, jsonb, text, boolean),
  public.admin_comp_set_pitch(uuid, timestamptz, text, text), public.admin_comp_set_result(uuid, text, int, text, text), public.admin_comp_auto_rank(uuid), public.admin_comp_void_votes(uuid, uuid, uuid, boolean, text),
  public.admin_comp_vote_audit(uuid), public.admin_comp_stats(uuid), public.admin_comp_set_perk(uuid, text, boolean, text), public.admin_comp_issue_certs(uuid), public.admin_comp_revoke_cert(uuid, boolean, text),
  public.admin_comp_announce(uuid, text, text, text, text, boolean), public.admin_comp_edit_application(uuid, jsonb)
  to authenticated;

-------------------------------------------------------------------- seeds: default form (template), judging criteria, certificate settings
select set_config('app.comp_seed', '1', true);
insert into public.comp_form_fields (batch_id, key, section, type, label_en, label_bn, help_en, help_bn, options, required, public_answer, sort, max_len) values
 (null, 'startup_name', 'startup', 'text', 'Startup / business name', 'স্টার্টআপ / ব্যবসার নাম', null, null, '[]', true, false, 10, 100),
 (null, 'tagline', 'startup', 'text', 'One-line tagline', 'এক লাইনে পরিচয়', 'What does your startup do, in one short line?', 'আপনার স্টার্টআপ কী করে — এক লাইনে।', '[]', true, false, 20, 160),
 (null, 'idea', 'startup', 'textarea', 'Your idea in short', 'আপনার আইডিয়া সংক্ষেপে', 'This short text is shown to everyone on your voting card. Keep it simple and clear.', 'এই লেখাটি ভোটিং কার্ডে সবাই দেখবে। সহজ ও পরিষ্কারভাবে লিখুন।', '[]', true, false, 30, 600),
 (null, 'stage', 'startup', 'select', 'Stage', 'পর্যায়', null, null, '[{"id":"idea","en":"Idea stage","bn":"আইডিয়া পর্যায়"},{"id":"running","en":"Running business","bn":"চলমান ব্যবসা"},{"id":"scaling","en":"Scaling business","bn":"স্কেলিং ব্যবসা"}]', true, false, 40, null),
 (null, 'industry', 'startup', 'select', 'Industry', 'খাত', null, null, '[{"id":"fintech","en":"Fintech","bn":"ফিনটেক"},{"id":"ecommerce","en":"E-commerce","bn":"ই-কমার্স"},{"id":"saas","en":"Software & SaaS","bn":"সফটওয়্যার ও SaaS"},{"id":"ai","en":"AI & Data","bn":"এআই ও ডেটা"},{"id":"edtech","en":"Edtech","bn":"এডটেক"},{"id":"healthtech","en":"Healthtech","bn":"হেলথটেক"},{"id":"agritech","en":"Agritech","bn":"এগ্রিটেক"},{"id":"logistics","en":"Logistics","bn":"লজিস্টিকস"},{"id":"food","en":"Food & Beverage","bn":"খাদ্য ও পানীয়"},{"id":"fashion","en":"Fashion & Lifestyle","bn":"ফ্যাশন ও লাইফস্টাইল"},{"id":"manufacturing","en":"Manufacturing","bn":"ম্যানুফ্যাকচারিং"},{"id":"energy","en":"Energy & Cleantech","bn":"এনার্জি ও ক্লিনটেক"},{"id":"realestate","en":"Real estate & Construction","bn":"রিয়েল এস্টেট ও কনস্ট্রাকশন"},{"id":"media","en":"Media & Entertainment","bn":"মিডিয়া ও এন্টারটেইনমেন্ট"},{"id":"travel","en":"Travel & Hospitality","bn":"ট্রাভেল ও হসপিটালিটি"},{"id":"services","en":"Services & Consulting","bn":"সার্ভিস ও কনসাল্টিং"},{"id":"other","en":"Other","bn":"অন্যান্য"}]', true, false, 50, null),
 (null, 'logo_url', 'startup', 'image', 'Logo or photo', 'লোগো বা ছবি', 'Square image, up to 2 MB (JPG, PNG or WebP).', 'চৌকো ছবি, সর্বোচ্চ ২ MB (JPG, PNG বা WebP)।', '[]', false, false, 60, null),
 (null, 'website_url', 'startup', 'url', 'Website or Facebook page', 'ওয়েবসাইট বা ফেসবুক পেজ', 'Start with https://', 'https:// দিয়ে শুরু করুন', '[]', false, false, 70, null),
 (null, 'video_url', 'startup', 'url', 'Short video link (optional)', 'ছোট ভিডিওর লিংক (ঐচ্ছিক)', 'YouTube / Facebook video link that explains your idea.', 'আপনার আইডিয়া বোঝানোর YouTube / Facebook ভিডিও লিংক।', '[]', false, false, 80, null),
 (null, 'founder_name', 'founder', 'text', 'Founder full name', 'প্রতিষ্ঠাতার পূর্ণ নাম', 'This name is printed on your certificate — write it exactly.', 'এই নামটি সনদে ছাপা হবে — ঠিকভাবে লিখুন।', '[]', true, false, 90, 100),
 (null, 'applicant_type', 'founder', 'select', 'You are a', 'আপনি', null, null, '[{"id":"student","en":"Student","bn":"শিক্ষার্থী"},{"id":"job_holder","en":"Job holder","bn":"চাকরিজীবী"},{"id":"founder","en":"Founder / entrepreneur","bn":"প্রতিষ্ঠাতা / উদ্যোক্তা"},{"id":"business_owner","en":"Business owner","bn":"ব্যবসায়ী"},{"id":"other","en":"Other","bn":"অন্যান্য"}]', true, false, 100, null),
 (null, 'phone', 'founder', 'phone', 'Mobile number', 'মোবাইল নম্বর', 'Only the VOSB team can see this.', 'শুধু VOSB টিম দেখতে পাবে।', '[]', true, false, 110, null),
 (null, 'division', 'founder', 'division', 'Division', 'বিভাগ', null, null, '[]', true, false, 120, null),
 (null, 'district', 'founder', 'district', 'District', 'জেলা', null, null, '[]', true, false, 130, null),
 (null, 'team_members', 'founder', 'team', 'Co-founders / team members', 'কো-ফাউন্ডার / টিম সদস্য', 'Add the people who should also get a certificate.', 'যাদের নামেও সনদ দিতে চান, তাদের যোগ করুন।', '[]', false, false, 140, null),
 (null, 'problem', 'traction', 'textarea', 'What problem do you solve?', 'আপনি কোন সমস্যার সমাধান করছেন?', null, null, '[]', true, true, 150, 1000),
 (null, 'solution', 'traction', 'textarea', 'What is your solution?', 'আপনার সমাধান কী?', null, null, '[]', true, true, 160, 1000),
 (null, 'target_market', 'traction', 'textarea', 'Who are your customers?', 'আপনার গ্রাহক কারা?', null, null, '[]', false, false, 170, 600),
 (null, 'business_model', 'traction', 'textarea', 'How do you earn money?', 'আপনি কীভাবে আয় করেন / করবেন?', null, null, '[]', false, false, 180, 800),
 (null, 'traction', 'traction', 'textarea', 'What have you achieved so far?', 'এখন পর্যন্ত কী অর্জন করেছেন?', 'Customers, users, sales, awards, partners — real proof.', 'গ্রাহক, ইউজার, বিক্রি, পুরস্কার, পার্টনার — বাস্তব প্রমাণ।', '[]', false, false, 190, 800),
 (null, 'funding_need', 'traction', 'select', 'How much funding do you need?', 'কত ফান্ডিং দরকার?', null, null, '[{"id":"none","en":"Not looking for funding","bn":"ফান্ডিং খুঁজছি না"},{"id":"lt5","en":"Under ৳5 lakh","bn":"৫ লাখ টাকার কম"},{"id":"5to25","en":"৳5–25 lakh","bn":"৫–২৫ লাখ টাকা"},{"id":"25to100","en":"৳25 lakh – 1 crore","bn":"২৫ লাখ – ১ কোটি টাকা"},{"id":"gt100","en":"Over ৳1 crore","bn":"১ কোটি টাকার বেশি"}]', false, false, 200, null),
 (null, 'pitch_deck_url', 'traction', 'url', 'Pitch deck link (optional)', 'পিচ ডেকের লিংক (ঐচ্ছিক)', 'Google Drive / Canva link with sharing turned on.', 'শেয়ারিং চালু করা Google Drive / Canva লিংক।', '[]', false, false, 210, null),
 (null, 'why_join', 'extra', 'textarea', 'Why do you want to join?', 'কেন প্রতিযোগিতায় অংশ নিতে চান?', null, null, '[]', false, false, 220, 600),
 (null, 'heard_from', 'extra', 'select', 'How did you hear about us?', 'আমাদের সম্পর্কে কীভাবে জানলেন?', null, null, '[{"id":"facebook","en":"Facebook","bn":"ফেসবুক"},{"id":"friend","en":"Friend or family","bn":"বন্ধু বা পরিবার"},{"id":"campus","en":"University / campus","bn":"বিশ্ববিদ্যালয় / ক্যাম্পাস"},{"id":"news","en":"VOSB news","bn":"VOSB-এর খবর"},{"id":"other","en":"Other","bn":"অন্যান্য"}]', false, false, 230, null),
 (null, 'agree_rules', 'extra', 'checkbox', 'I confirm that my information is true and I accept the competition rules.', 'আমি নিশ্চিত করছি আমার তথ্য সত্য এবং আমি প্রতিযোগিতার নিয়ম মেনে নিচ্ছি।', null, null, '[]', true, false, 240, null)
on conflict do nothing;
select set_config('app.comp_seed', '', true);

insert into public.comp_criteria (batch_id, key, name_en, name_bn, desc_en, desc_bn, max_points, sort) values
 (null, 'problem_solution', 'Problem & solution', 'সমস্যা ও সমাধান', 'Is the problem real and is the solution clear and useful?', 'সমস্যাটি কি বাস্তব, আর সমাধানটি কি পরিষ্কার ও কাজের?', 15, 10),
 (null, 'market', 'Market size', 'বাজারের আকার', 'How many people or businesses need this?', 'কতজন মানুষ বা ব্যবসার এটি দরকার?', 10, 20),
 (null, 'business_model', 'Business model & revenue', 'ব্যবসায়িক মডেল ও আয়', 'Can it earn money and keep growing?', 'এটি কি আয় করতে ও বাড়তে পারবে?', 15, 30),
 (null, 'traction', 'Traction & progress', 'অগ্রগতি ও প্রমাণ', 'Customers, users, sales or other real proof so far.', 'গ্রাহক, ইউজার, বিক্রি বা অন্য বাস্তব প্রমাণ।', 15, 40),
 (null, 'team', 'Team & execution', 'টিম ও বাস্তবায়ন', 'Can this team really build it?', 'এই টিম কি সত্যিই এটি গড়তে পারবে?', 15, 50),
 (null, 'innovation', 'Innovation', 'নতুনত্ব', 'What is new or better than what exists?', 'বর্তমানের চেয়ে নতুন বা ভালো কী?', 10, 60),
 (null, 'impact', 'Impact on Bangladesh', 'বাংলাদেশে প্রভাব', 'Jobs, savings, access, or other good for the country.', 'কর্মসংস্থান, সাশ্রয়, সুযোগ বা দেশের অন্য কল্যাণ।', 10, 70),
 (null, 'pitch', 'Pitch & Q&A', 'পিচ ও প্রশ্নোত্তর', 'How clearly and confidently the founder presents and answers.', 'প্রতিষ্ঠাতা কত পরিষ্কার ও আত্মবিশ্বাসের সঙ্গে উপস্থাপন ও উত্তর দেন।', 10, 80)
on conflict do nothing;

insert into public.site_settings (key, value) values
 ('comp_cert', '{"signatory_name":"","signatory_title_en":"Voice of Startup Bangladesh","signatory_title_bn":"ভয়েস অব স্টার্টআপ বাংলাদেশ","signatory2_name":"","signatory2_title_en":"","signatory2_title_bn":"","title_en":"National Startup Competition","title_bn":"জাতীয় স্টার্টআপ প্রতিযোগিতা"}')
on conflict (key) do nothing;
-- six batches for 2027 (all start unpublished: the owner checks them and presses Publish)
insert into public.comp_batches (slug, code, year, season, tier, name_en, name_bn, summary_en, summary_bn, about_en, about_bn, rules_en, rules_bn, starts_on, ends_on, apply_start, apply_end, vote_start, vote_end, pitch_start, pitch_end, result_on)
select v.slug, v.code, 2027, v.season, v.tier, v.name_en, v.name_bn,
  'Open to every Bangladeshi — students, job holders, founders and business owners. Idea, running or scaling business: all can join.',
  'প্রতিটি বাংলাদেশির জন্য উন্মুক্ত — শিক্ষার্থী, চাকরিজীবী, প্রতিষ্ঠাতা ও ব্যবসায়ী। আইডিয়া, চলমান বা স্কেলিং ব্যবসা — সবাই অংশ নিতে পারবেন।',
  E'The National Startup Competition is the Bangladeshi way to be seen, scored and backed. Send your startup, let the public vote, pitch to our judges and win real attention.\n\nEvery startup that joins gets a verified participation certificate. Winners also get media coverage, a product soft launch, a company listing for funding and prizes where available.',
  E'জাতীয় স্টার্টআপ প্রতিযোগিতা — দেখা দেওয়ার, মূল্যায়িত হওয়ার এবং পাশে পাওয়ার বাংলাদেশি মঞ্চ। আপনার স্টার্টআপ জমা দিন, জনগণের ভোট নিন, বিচারকদের সামনে পিচ করুন।\n\nঅংশ নেওয়া প্রতিটি স্টার্টআপ পাবে যাচাইযোগ্য অংশগ্রহণ সনদ। বিজয়ীরা পাবেন মিডিয়া কভারেজ, প্রোডাক্ট সফট লঞ্চ, ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং এবং সম্ভব হলে পুরস্কার।',
  E'Anyone living in Bangladesh can apply: students, job holders, founders and business owners.\nYour idea can be at idea stage, running or scaling.\nAll information must be true. A false application is removed and its certificate is cancelled.\nThe VOSB team approves applications. Approved startups are published for public voting.\nEach person can vote for a limited number of startups, once each. Fake or bought votes are removed.\nThen every approved founder pitches to the judges, who give marks out of 100.\nFinal score = judges'' marks + public votes, using the weights shown on the batch page.\nAll joined startups get a participation certificate. Winners get the winner perks.\nThe VOSB team''s decision is final.',
  E'বাংলাদেশে থাকা যে কেউ আবেদন করতে পারবেন: শিক্ষার্থী, চাকরিজীবী, প্রতিষ্ঠাতা ও ব্যবসায়ী।\nআপনার ব্যবসা আইডিয়া, চলমান বা স্কেলিং — যেকোনো পর্যায়ে হতে পারে।\nসব তথ্য সত্য হতে হবে। মিথ্যা আবেদন বাতিল হবে এবং সনদ বাতিল করা হবে।\nVOSB টিম আবেদন অনুমোদন করবে। অনুমোদিত স্টার্টআপ জনগণের ভোটের জন্য প্রকাশ হবে।\nপ্রত্যেকে সীমিত সংখ্যক স্টার্টআপকে একবার করে ভোট দিতে পারবেন। ভুয়া বা কেনা ভোট বাতিল হবে।\nএরপর অনুমোদিত প্রতিষ্ঠাতারা বিচারকদের সামনে পিচ করবেন; বিচারকরা ১০০-এর মধ্যে নম্বর দেবেন।\nচূড়ান্ত স্কোর = বিচারকদের নম্বর + জনগণের ভোট (ব্যাচ পেজে দেখানো অনুপাতে)।\nঅংশ নেওয়া সবাই অংশগ্রহণ সনদ পাবেন। বিজয়ীরা পাবেন বিজয়ী সুবিধা।\nVOSB টিমের সিদ্ধান্তই চূড়ান্ত।',
  v.s::date, (v.s::date + v.len), ((v.s::date)::timestamp at time zone 'Asia/Dhaka'), (((v.s::date + 14) + 1)::timestamp at time zone 'Asia/Dhaka') - interval '1 second',
  ((v.s::date + 20)::timestamp at time zone 'Asia/Dhaka'), (((v.s::date + 35) + 1)::timestamp at time zone 'Asia/Dhaka') - interval '1 second',
  (v.s::date + 38), (v.s::date + 50), (v.s::date + v.len - 1)
from (values
 ('spring-alpha-2027','SPA27','spring','alpha','Spring Alpha Batch 2027','স্প্রিং আলফা ব্যাচ ২০২৭','2027-01-01', 58),
 ('spring-bravo-2027','SPB27','spring','bravo','Spring Bravo Batch 2027','স্প্রিং ব্রাভো ব্যাচ ২০২৭','2027-03-01', 60),
 ('summer-alpha-2027','SUA27','summer','alpha','Summer Alpha Batch 2027','সামার আলফা ব্যাচ ২০২৭','2027-05-01', 60),
 ('summer-bravo-2027','SUB27','summer','bravo','Summer Bravo Batch 2027','সামার ব্রাভো ব্যাচ ২০২৭','2027-07-01', 61),
 ('fall-alpha-2027','FAA27','fall','alpha','Fall Alpha Batch 2027','ফল আলফা ব্যাচ ২০২৭','2027-09-01', 60),
 ('fall-bravo-2027','FAB27','fall','bravo','Fall Bravo Batch 2027','ফল ব্রাভো ব্যাচ ২০২৭','2027-11-01', 60)
) as v(slug, code, season, tier, name_en, name_bn, s, len)
on conflict (year, season, tier) do nothing;
