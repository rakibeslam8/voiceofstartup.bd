-- update-57: National Startup Competition — two rounds (Round 1 preliminary selection → Round 2 final).
-- Approved applications are "in the preliminary round". The admin then selects who goes to the final. Only selected ("finalist") startups appear in the
-- public gallery, can receive votes, judge marks and pitch slots, and can be ranked or win. Every approved startup (selected or not) still gets a certificate.
-- Applied live as migration "update_57_competition_prelim". Safe to re-run (create or replace / if not exists).

alter table public.comp_applications
  add column if not exists prelim text not null default 'pending',
  add column if not exists prelim_note text,
  add column if not exists prelim_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'comp_apps_prelim_chk') then
    alter table public.comp_applications add constraint comp_apps_prelim_chk check (prelim in ('pending','selected','not_selected'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'comp_apps_prelim_note_len') then
    alter table public.comp_applications add constraint comp_apps_prelim_note_len check (prelim_note is null or char_length(prelim_note) <= 500);
  end if;
end $$;
create index if not exists comp_apps_batch_prelim on public.comp_applications (batch_id, prelim) where status = 'approved';

create or replace function public._comp_ranked(p_batch uuid)
returns table (app_id uuid, votes int, judge numeric, final numeric, rnk int)
language sql stable security definer set search_path = public as $$
  with b as (select judge_weight jw, vote_weight vw from public.comp_batches where id = p_batch),
  a as (select id, votes_count v, coalesce(judge_total, 0) j, approved_at, created_at from public.comp_applications where batch_id = p_batch and status = 'approved' and prelim = 'selected' and not hidden),
  m as (select greatest(coalesce(max(v), 0), 1) mv from a),
  s as (select a.id, a.v, a.j, a.approved_at, a.created_at, round((a.j * b.jw / 100.0) + ((a.v::numeric / m.mv) * 100 * b.vw / 100.0), 2) f from a, b, m)
  select s.id, s.v, s.j, s.f, (rank() over (order by s.f desc, s.v desc, s.j desc))::int from s $$;

create or replace function public.comp_batch_stats(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches;
begin
  if not public.rl_hit('comp_stats', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into b from public.comp_batches where id = p_batch and published and stage <> 'draft';
  if not found then return null; end if;
  return jsonb_build_object(
    'applied', (select count(*) from public.comp_applications where batch_id = b.id and status in ('submitted','under_review','changes_requested','approved','waitlist')),
    'startups', case when public._comp_stage_rank(b.stage) >= 4 then (select count(*) from public.comp_applications where batch_id = b.id and status = 'approved' and prelim = 'selected' and not hidden) end,
    'votes', case when b.votes_public or public._comp_stage_rank(b.stage) >= 6 then (select count(*) from public.comp_votes where batch_id = b.id and not voided) end,
    'open', public._comp_open(b), 'voting_open', public._comp_voting_open(b));
end $$;

create or replace function public.comp_public_app(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; b public.comp_batches; uid uuid := auth.uid(); rk int; showj boolean; showv boolean; showr boolean; fin record;
begin
  if not public.rl_hit('comp_one', 300, 600) then raise exception 'Too many requests' using errcode = '54000'; end if;
  select * into a from public.comp_applications where id = p_id and status = 'approved' and prelim = 'selected' and not hidden;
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

create or replace function public.comp_vote(p_app uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); a public.comp_applications; b public.comp_batches; used int; ins int; v public.comp_votes;
begin
  if uid is null then raise exception 'Please sign in to vote' using errcode = '28000'; end if;
  if not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then raise exception 'Please confirm your email address first'; end if;
  if not public.rl_user('comp_vote', 80, 3600) then raise exception 'Too many votes in a short time, please try again later' using errcode = '54000'; end if;
  select * into a from public.comp_applications where id = p_app and status = 'approved' and prelim = 'selected' and not hidden;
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

create or replace function public.comp_my_applications() returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(q.x order by q.created_at desc) from (
    select jsonb_build_object(
      'id', a.id, 'batch_id', a.batch_id, 'status', a.status, 'prelim', a.prelim, 'prelim_note', a.prelim_note, 'prelim_at', a.prelim_at, 'startup_name', a.startup_name, 'tagline', a.tagline, 'logo_url', a.logo_url, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry,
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

create or replace function public._comp_msg(p_status text, out t_en text, out t_bn text) language sql immutable set search_path = public as $$
  select case p_status when 'approved' then 'Application approved — you are in the preliminary round' when 'waitlist' then 'You are on the waiting list' when 'rejected' then 'Application not approved'
         when 'changes_requested' then 'Changes needed on your application' when 'under_review' then 'Your application is under review' else 'Application updated' end,
         case p_status when 'approved' then 'আবেদন অনুমোদিত — আপনি প্রাথমিক বাছাইয়ে আছেন' when 'waitlist' then 'আপনি অপেক্ষমাণ তালিকায় আছেন' when 'rejected' then 'আবেদন অনুমোদন হয়নি'
         when 'changes_requested' then 'আপনার আবেদনে পরিবর্তন দরকার' when 'under_review' then 'আপনার আবেদন রিভিউ হচ্ছে' else 'আবেদন আপডেট হয়েছে' end $$;

create or replace function public.trg_comp_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare t_en text; t_bn text; b_en text; b_bn text; r record; rk int := public._comp_stage_rank(new.stage);
begin
  if new.stage = old.stage then return null; end if;
  select case new.stage when 'announced' then 'New batch announced' when 'applying' then 'Applications are open' when 'reviewing' then 'Applications closed — preliminary selection has started'
    when 'voting' then 'Final round — voting is open!' when 'pitching' then 'Final pitch round has started' when 'results' then 'Results are announced' when 'closed' then 'This batch is closed' else null end,
  case new.stage when 'announced' then 'নতুন ব্যাচ ঘোষণা' when 'applying' then 'আবেদন শুরু হয়েছে' when 'reviewing' then 'আবেদন শেষ — প্রাথমিক বাছাই শুরু হয়েছে'
    when 'voting' then 'ফাইনাল রাউন্ড — ভোট শুরু হয়েছে!' when 'pitching' then 'ফাইনাল পিচ রাউন্ড শুরু হয়েছে' when 'results' then 'ফলাফল ঘোষণা হয়েছে' when 'closed' then 'ব্যাচটি শেষ হয়েছে' else null end into t_en, t_bn;
  if t_en is null or not new.published then return null; end if;
  b_en := case new.stage when 'reviewing' then 'We are choosing the startups for the final round. You will get a message with your result.' when 'voting' then 'Meet the finalists and vote for your favourites.' when 'results' then 'See the winners, the final scores and your certificate.' when 'applying' then 'Send your startup before the last date.' else null end;
  b_bn := case new.stage when 'reviewing' then 'ফাইনাল রাউন্ডের জন্য স্টার্টআপ বাছাই চলছে। আপনার ফলাফল আপনাকে জানানো হবে।' when 'voting' then 'ফাইনালিস্টদের দেখুন এবং আপনার পছন্দেরটিকে ভোট দিন।' when 'results' then 'বিজয়ীদের তালিকা, চূড়ান্ত স্কোর ও আপনার সনদ দেখুন।' when 'applying' then 'শেষ তারিখের আগে আপনার স্টার্টআপ জমা দিন।' else null end;
  insert into public.comp_events (batch_id, kind, title_en, title_bn, body_en, body_bn) values (new.id, 'stage', new.name_en || ' — ' || t_en, new.name_bn || ' — ' || t_bn, b_en, b_bn);
  if rk >= 3 then
    for r in select distinct user_id from public.comp_applications where batch_id = new.id and status in ('submitted','under_review','changes_requested','approved','waitlist') loop
      perform public._notify(r.user_id, false, 'comp_stage', new.name_en || ': ' || t_en, new.name_bn || ': ' || t_bn, coalesce(b_en, ''), coalesce(b_bn, ''), '/competition#/my');
    end loop;
  end if;
  if new.stage = 'results' then perform public._comp_issue(new.id); end if;
  return null;
end $$;

create or replace function public.admin_comp_set_scores(p_app uuid, p_scores jsonb, p_feedback text default null, p_notify boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a public.comp_applications; e jsonb; cid uuid; pts numeric; mx int; n int := 0;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into a from public.comp_applications where id = p_app;
  if not found or a.status <> 'approved' or a.prelim <> 'selected' then raise exception 'Only startups selected for the final can be scored'; end if;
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
  update public.comp_applications set pitch_at = p_at, pitch_link = public._url(btrim(coalesce(p_link, '')), 300), pitch_note = public._txt(p_note, 300) where id = p_app and status = 'approved' and prelim = 'selected' returning * into a;
  if not found then raise exception 'Only startups selected for the final can get a pitch slot'; end if;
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
  where id = p_app and status = 'approved' and (prelim = 'selected' or p_result in ('pending','participant')) returning * into a;
  if not found then raise exception 'Only startups selected for the final can be winners or finalists'; end if;
  return jsonb_build_object('id', a.id, 'result', a.result, 'rank', a.rank);
end $$;

create or replace function public.admin_comp_stats(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, c) from (select status, count(*) c from public.comp_applications where batch_id = p_batch group by status) s), '{}'::jsonb),
    'prelim', coalesce((select jsonb_object_agg(prelim, c) from (select prelim, count(*) c from public.comp_applications where batch_id = p_batch and status = 'approved' group by prelim) s), '{}'::jsonb),
    'pay_pending', (select count(*) from public.comp_applications where batch_id = p_batch and pay_status = 'pending'),
    'pay_verified', (select coalesce(sum(pay_amount), 0) from public.comp_applications where batch_id = p_batch and pay_status = 'verified'),
    'votes', (select count(*) from public.comp_votes where batch_id = p_batch and not voided),
    'voters', (select count(distinct user_id) from public.comp_votes where batch_id = p_batch and not voided),
    'voided', (select count(*) from public.comp_votes where batch_id = p_batch and voided),
    'scored', (select count(*) from public.comp_applications where batch_id = p_batch and judge_total is not null),
    'winners', (select count(*) from public.comp_applications where batch_id = p_batch and result = 'winner'),
    'certs', (select count(*) from public.comp_certificates where batch_id = p_batch and status = 'valid'));
end $$;


create or replace function public.admin_comp_prelim(p_ids uuid[], p_result text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; b public.comp_batches; n int := 0; skipped int := 0; nt text := public._txt(p_note, 500); rk int;
  te text; tb text; be text; bb text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_result not in ('pending','selected','not_selected') then raise exception 'bad result'; end if;
  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Choose at least one startup'; end if;
  if array_length(p_ids, 1) > 500 then raise exception 'Choose up to 500 at a time'; end if;
  for r in select * from public.comp_applications where id = any (p_ids) order by created_at, id loop
    select * into b from public.comp_batches where id = r.batch_id;
    rk := public._comp_stage_rank(b.stage);
    if r.status <> 'approved' or rk >= 6 then skipped := skipped + 1; continue; end if;                       -- only approved entries; locked once results are out
    if r.prelim = p_result then continue; end if;
    if r.prelim = 'selected' and (r.votes_count > 0 or r.judge_total is not null or exists (select 1 from public.comp_votes v where v.application_id = r.id)) then
      skipped := skipped + 1; continue;                                                                       -- already has votes or marks: do not pull it from the final
    end if;
    update public.comp_applications set prelim = p_result, prelim_note = case when p_result = 'pending' then null else nt end, prelim_at = case when p_result = 'pending' then null else now() end where id = r.id;
    n := n + 1;
    if p_result = 'pending' then continue; end if;
    if p_result = 'selected' then
      te := 'Selected for the Final Round 🎉'; tb := 'ফাইনাল রাউন্ডের জন্য নির্বাচিত 🎉';
      be := coalesce(nt, 'Congratulations! Your startup is in the final round — public voting and the pitch come next.');
      bb := coalesce(nt, 'অভিনন্দন! আপনার স্টার্টআপ ফাইনাল রাউন্ডে — এরপর জনগণের ভোট ও পিচ।');
    else
      te := 'Preliminary result'; tb := 'প্রাথমিক বাছাইয়ের ফলাফল';
      be := coalesce(nt || ' ', '') || 'Thank you for joining. You were not selected for the final this time — better luck next time! You will still get a verified participation certificate.';
      bb := coalesce(nt || ' ', '') || 'অংশ নেওয়ার জন্য ধন্যবাদ। এবার ফাইনালে জায়গা হয়নি — পরের বার শুভকামনা! আপনি যাচাইযোগ্য অংশগ্রহণ সনদ পাবেন।';
    end if;
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (r.batch_id, r.id, 'prelim', te, tb, left(be, 1000), left(bb, 1000));
    perform public._notify(r.user_id, false, 'comp_update', te || ': ' || r.startup_name, tb || ': ' || r.startup_name, left(be, 300), left(bb, 300), '/competition#/my');
  end loop;
  return jsonb_build_object('changed', n, 'skipped', skipped);
end $$;

revoke all on function public.admin_comp_prelim(uuid[], text, text) from public, anon;
grant execute on function public.admin_comp_prelim(uuid[], text, text) to authenticated;
