-- update-59: National Startup Competition — Updates center (one-click publish + messages to any group + e-mail copies + dashboard numbers).
-- Applied live as migration "update_59_competition_updates_center". Safe to re-run (create or replace / if not exists).
--
-- 1. Preliminary decisions are HELD (private) until the admin presses "Publish preliminary results"; from Final voting on they go out at once.
-- 2. Results: moving the batch to Results sends each startup its own message (winner / finalist / participant).
-- 3. admin_comp_send_update: a free message to any group (all, approved, finalists, not selected, winners, review queue, waiting list, unpaid, drafts).
-- 4. Every competition notification can also go by e-mail (queue comp_mail_outbox -> edge function comp-mail). Switch: site_settings key comp_mail.
-- 5. Dashboard: admin_today / digest / revenue include the competition (entry fees are a revenue source).
-- 6. Competition tables are added to the encrypted backup list (they were missing).

alter table public.comp_applications add column if not exists prelim_published_at timestamptz;
update public.comp_applications set prelim_published_at = coalesce(prelim_at, now()) where prelim <> 'pending' and prelim_published_at is null;   -- everything decided before today was already announced

-------------------------------------------------------------------- 1. e-mail queue
create table if not exists public.comp_mail_outbox (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid,
  user_id uuid,
  to_email text not null,
  subject_en text, subject_bn text, body_en text, body_bn text, link text,
  status text not null default 'queued' check (status in ('queued','sending','sent','failed','skipped')),
  attempts int not null default 0,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists comp_mail_outbox_status on public.comp_mail_outbox (status, created_at);
alter table public.comp_mail_outbox enable row level security;      -- no policies on purpose: only the functions below and the edge function (service key) touch it
revoke all on public.comp_mail_outbox from public, anon, authenticated;

create or replace function public._comp_mail_on() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select (value ->> 'on')::boolean from public.site_settings where key = 'comp_mail'), true) $$;
revoke all on function public._comp_mail_on() from public, anon, authenticated;

create or replace function public.trg_comp_mail_enqueue() returns trigger language plpgsql security definer set search_path = public, auth as $$
declare em text;
begin
  if new.for_admin or new.user_id is null or new.kind not in ('comp_stage','comp_update') then return null; end if;
  if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
  if not public._comp_mail_on() then return null; end if;
  select lower(email) into em from auth.users where id = new.user_id;
  if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
  insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link)
  values (new.id, new.user_id, em, new.title_en, new.title_bn, new.body_en, new.body_bn, new.link);
  return null;
end $$;
revoke all on function public.trg_comp_mail_enqueue() from public, anon, authenticated;
drop trigger if exists comp_mail_enqueue on public.notifications;
create trigger comp_mail_enqueue after insert on public.notifications for each row execute function public.trg_comp_mail_enqueue();

-- the sender (edge function comp-mail) is woken every minute when something is queued
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'comp_mail_cron_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'comp_mail_cron_secret', 'shared secret between pg_cron and the comp-mail edge function');
  end if;
end $$;
create or replace function public.comp_mail_secret_ok(p text) returns boolean language sql stable security definer set search_path to 'public', 'vault' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'comp_mail_cron_secret' and decrypted_secret = p) $$;
revoke all on function public.comp_mail_secret_ok(text) from public, anon, authenticated;
create or replace function public.comp_mail_tick() returns void language plpgsql security definer set search_path to 'public', 'vault' as $$
declare sec text;
begin
  update public.comp_mail_outbox set status = 'queued' where status = 'sending' and created_at < now() - interval '10 minutes';
  if exists (select 1 from public.comp_mail_outbox where status = 'queued') then
    select decrypted_secret into sec from vault.decrypted_secrets where name = 'comp_mail_cron_secret';
    perform net.http_post(url := 'https://hpanuojuazdqolgkafqg.supabase.co/functions/v1/comp-mail',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', sec), body := '{}'::jsonb);
  end if;
end $$;
revoke all on function public.comp_mail_tick() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'vosb-comp-mail') then perform cron.schedule('vosb-comp-mail', '* * * * *', 'select public.comp_mail_tick()'); end if;
end $$;

create or replace function public.admin_comp_mail_status() returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object('on', public._comp_mail_on(),
    'queued', (select count(*) from public.comp_mail_outbox where status in ('queued','sending')),
    'sent_today', (select count(*) from public.comp_mail_outbox where status = 'sent' and sent_at >= date_trunc('day', now() at time zone 'Asia/Dhaka') at time zone 'Asia/Dhaka'),
    'sent_total', (select count(*) from public.comp_mail_outbox where status = 'sent'),
    'failed', (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'last_error', (select error from public.comp_mail_outbox where status in ('failed','queued') and error is not null order by created_at desc limit 1),
    'recent', coalesce((select jsonb_agg(x) from (select id, to_email, subject_en, status, created_at, sent_at, error from public.comp_mail_outbox order by created_at desc limit 12) x), '[]'::jsonb));
end $$;
create or replace function public.admin_comp_mail_set(p_on boolean) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  insert into public.site_settings (key, value, updated_at) values ('comp_mail', jsonb_build_object('on', coalesce(p_on, true)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('on', coalesce(p_on, true));
end $$;
create or replace function public.admin_comp_mail_retry() returns jsonb language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  update public.comp_mail_outbox set status = 'queued', attempts = 0, error = null where status = 'failed';
  get diagnostics n = row_count;
  return jsonb_build_object('requeued', n);
end $$;
revoke all on function public.admin_comp_mail_status(), public.admin_comp_mail_set(boolean), public.admin_comp_mail_retry() from public, anon;
grant execute on function public.admin_comp_mail_status(), public.admin_comp_mail_set(boolean), public.admin_comp_mail_retry() to authenticated;

-------------------------------------------------------------------- 2. publish preliminary results (held until now)
create or replace function public._comp_publish_prelim(p_batch uuid, p_email boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; te text; tb text; be text; bb text; sel int := 0; nsel int := 0;
begin
  if not coalesce(p_email, true) then perform set_config('app.comp_mail_off', '1', true); end if;
  for r in select * from public.comp_applications where batch_id = p_batch and status = 'approved' and prelim <> 'pending' and prelim_published_at is null order by created_at, id loop
    update public.comp_applications set prelim_published_at = now() where id = r.id;
    if r.prelim = 'selected' then
      sel := sel + 1;
      te := 'Selected for the Final Round 🎉'; tb := 'ফাইনাল রাউন্ডের জন্য নির্বাচিত 🎉';
      be := coalesce(r.prelim_note, 'Congratulations! Your startup is in the final round — public voting and the pitch come next.');
      bb := coalesce(r.prelim_note, 'অভিনন্দন! আপনার স্টার্টআপ ফাইনাল রাউন্ডে — এরপর জনগণের ভোট ও পিচ।');
    else
      nsel := nsel + 1;
      te := 'Preliminary result'; tb := 'প্রাথমিক বাছাইয়ের ফলাফল';
      be := coalesce(r.prelim_note || ' ', '') || 'Thank you for joining. You were not selected for the final this time — better luck next time! You will still get a verified participation certificate.';
      bb := coalesce(r.prelim_note || ' ', '') || 'অংশ নেওয়ার জন্য ধন্যবাদ। এবার ফাইনালে জায়গা হয়নি — পরের বার শুভকামনা! আপনি যাচাইযোগ্য অংশগ্রহণ সনদ পাবেন।';
    end if;
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn) values (r.batch_id, r.id, 'prelim', te, tb, left(be, 1000), left(bb, 1000));
    perform public._notify(r.user_id, false, 'comp_update', te || ': ' || r.startup_name, tb || ': ' || r.startup_name, left(be, 300), left(bb, 300), '/competition#/my');
  end loop;
  return jsonb_build_object('selected', sel, 'not_selected', nsel, 'total', sel + nsel);
end $$;
revoke all on function public._comp_publish_prelim(uuid, boolean) from public, anon, authenticated;

create or replace function public.admin_comp_publish_prelim(p_batch uuid, p_email boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; res jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch and deleted_at is null;
  if not found then raise exception 'Batch not found'; end if;
  res := public._comp_publish_prelim(p_batch, p_email);
  return res;
end $$;
revoke all on function public.admin_comp_publish_prelim(uuid, boolean) from public, anon;
grant execute on function public.admin_comp_publish_prelim(uuid, boolean) to authenticated;

-- the preliminary decision itself is now silent while the batch is still before Final voting
create or replace function public.admin_comp_prelim(p_ids uuid[], p_result text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; b public.comp_batches; n int := 0; skipped int := 0; nt text := public._txt(p_note, 500); rk int; bid uuid; held int := 0;
  seen uuid[] := '{}'::uuid[];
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
    update public.comp_applications set prelim = p_result, prelim_note = case when p_result = 'pending' then null else nt end, prelim_at = case when p_result = 'pending' then null else now() end,
      prelim_published_at = null where id = r.id;
    n := n + 1;
    if not (r.batch_id = any (seen)) then seen := seen || r.batch_id; end if;
  end loop;
  -- from Final voting on the finalists are public, so the result goes out at once; before that it waits for "Publish preliminary results"
  foreach bid in array seen loop
    select * into b from public.comp_batches where id = bid;
    if public._comp_stage_rank(b.stage) >= 4 then perform public._comp_publish_prelim(bid, true); end if;
  end loop;
  select count(*) into held from public.comp_applications where id = any (p_ids) and status = 'approved' and prelim <> 'pending' and prelim_published_at is null;
  return jsonb_build_object('changed', n, 'skipped', skipped, 'held', held);
end $$;
revoke all on function public.admin_comp_prelim(uuid[], text, text) from public, anon;
grant execute on function public.admin_comp_prelim(uuid[], text, text) to authenticated;

-- people see their own preliminary result only after it is published
create or replace function public.comp_my_applications() returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(q.x order by q.created_at desc) from (
    select jsonb_build_object(
      'id', a.id, 'batch_id', a.batch_id, 'status', a.status, 'prelim', case when a.prelim_published_at is not null then a.prelim else 'pending' end, 'prelim_note', case when a.prelim_published_at is not null then a.prelim_note end, 'prelim_at', a.prelim_published_at, 'startup_name', a.startup_name, 'tagline', a.tagline, 'logo_url', a.logo_url, 'idea', a.idea, 'stage', a.stage, 'industry', a.industry,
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

-- stage changes: held preliminary results go out first; Results sends every startup its own message
create or replace function public.trg_comp_stage() returns trigger language plpgsql security definer set search_path = public as $$
declare t_en text; t_bn text; b_en text; b_bn text; r record; rk int := public._comp_stage_rank(new.stage);
begin
  if new.stage = old.stage then return null; end if;
  select case new.stage when 'announced' then 'New batch announced' when 'applying' then 'Applications are open' when 'reviewing' then 'Applications closed — preliminary selection has started'
    when 'voting' then 'Final round — voting is open!' when 'pitching' then 'Final pitch round has started' when 'results' then 'Results are announced' when 'closed' then 'This batch is closed' else null end,
  case new.stage when 'announced' then 'নতুন ব্যাচ ঘোষণা' when 'applying' then 'আবেদন শুরু হয়েছে' when 'reviewing' then 'আবেদন শেষ — প্রাথমিক বাছাই শুরু হয়েছে'
    when 'voting' then 'ফাইনাল রাউন্ড — ভোট শুরু হয়েছে!' when 'pitching' then 'ফাইনাল পিচ রাউন্ড শুরু হয়েছে' when 'results' then 'ফলাফল ঘোষণা হয়েছে' when 'closed' then 'ব্যাচটি শেষ হয়েছে' else null end into t_en, t_bn;
  if t_en is null or not new.published then return null; end if;
  if rk >= 4 then perform public._comp_publish_prelim(new.id, true); end if;      -- finalists become public now: tell everyone their result first
  b_en := case new.stage when 'reviewing' then 'We are choosing the startups for the final round. You will get a message with your result.' when 'voting' then 'Meet the finalists and vote for your favourites.' when 'results' then 'See the winners, the final scores and your certificate.' when 'applying' then 'Send your startup before the last date.' else null end;
  b_bn := case new.stage when 'reviewing' then 'ফাইনাল রাউন্ডের জন্য স্টার্টআপ বাছাই চলছে। আপনার ফলাফল আপনাকে জানানো হবে।' when 'voting' then 'ফাইনালিস্টদের দেখুন এবং আপনার পছন্দেরটিকে ভোট দিন।' when 'results' then 'বিজয়ীদের তালিকা, চূড়ান্ত স্কোর ও আপনার সনদ দেখুন।' when 'applying' then 'শেষ তারিখের আগে আপনার স্টার্টআপ জমা দিন।' else null end;
  insert into public.comp_events (batch_id, kind, title_en, title_bn, body_en, body_bn) values (new.id, 'stage', new.name_en || ' — ' || t_en, new.name_bn || ' — ' || t_bn, b_en, b_bn);
  if rk >= 3 then
    for r in select * from public.comp_applications where batch_id = new.id and status in ('submitted','under_review','changes_requested','approved','waitlist') order by created_at, id loop
      if new.stage = 'results' and r.status = 'approved' then
        if r.result = 'winner' then
          perform public._notify(r.user_id, false, 'comp_update', '🏆 You won: ' || r.startup_name, '🏆 আপনি বিজয়ী: ' || r.startup_name,
            coalesce(r.award_en, 'Winner') || ' — ' || new.name_en || '. Congratulations! Your certificate is ready in My competition.', coalesce(r.award_bn, r.award_en, 'বিজয়ী') || ' — ' || new.name_bn || '। অভিনন্দন! আপনার সনদ "আমার প্রতিযোগিতা"-তে প্রস্তুত।', '/competition#/my');
        elsif r.result = 'finalist' then
          perform public._notify(r.user_id, false, 'comp_update', 'Results are out — you are a finalist: ' || r.startup_name, 'ফলাফল ঘোষণা — আপনি ফাইনালিস্ট: ' || r.startup_name,
            new.name_en || '. Well done! Your finalist certificate is ready in My competition.', new.name_bn || '। দারুণ! আপনার ফাইনালিস্ট সনদ "আমার প্রতিযোগিতা"-তে প্রস্তুত।', '/competition#/my');
        else
          perform public._notify(r.user_id, false, 'comp_update', 'Results are out: ' || r.startup_name, 'ফলাফল ঘোষণা: ' || r.startup_name,
            new.name_en || '. Thank you for joining! Your participation certificate is ready in My competition.', new.name_bn || '। অংশ নেওয়ার জন্য ধন্যবাদ! আপনার অংশগ্রহণ সনদ "আমার প্রতিযোগিতা"-তে প্রস্তুত।', '/competition#/my');
        end if;
      elsif new.stage <> 'results' or r.status <> 'approved' then
        perform public._notify(r.user_id, false, 'comp_stage', new.name_en || ': ' || t_en, new.name_bn || ': ' || t_bn, coalesce(b_en, ''), coalesce(b_bn, ''), '/competition#/my');
      end if;
    end loop;
  end if;
  if new.stage = 'results' then perform public._comp_issue(new.id); end if;
  return null;
end $$;

-------------------------------------------------------------------- 3. publish final results (moves the batch to Results; the stage trigger does the messages + certificates)
create or replace function public.admin_comp_publish_results(p_batch uuid, p_email boolean default true) returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; w int; f int;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch and deleted_at is null;
  if not found then raise exception 'Batch not found'; end if;
  if public._comp_stage_rank(b.stage) >= 6 then raise exception 'Results are already published'; end if;
  if public._comp_stage_rank(b.stage) < 3 then raise exception 'Move the batch to Preliminary selection or later first'; end if;
  select count(*) filter (where result = 'winner'), count(*) filter (where result in ('winner','finalist')) into w, f from public.comp_applications where batch_id = p_batch and status = 'approved';
  if w = 0 then raise exception 'Choose the winners first (Results tab → Pick top winners)'; end if;
  if not coalesce(p_email, true) then perform set_config('app.comp_mail_off', '1', true); end if;
  update public.comp_batches set stage = 'results' where id = p_batch;
  return jsonb_build_object('winners', w, 'recognised', f, 'stage', 'results');
end $$;
revoke all on function public.admin_comp_publish_results(uuid, boolean) from public, anon;
grant execute on function public.admin_comp_publish_results(uuid, boolean) to authenticated;

-------------------------------------------------------------------- 4. a free message to any group
create or replace function public._comp_audience(p_batch uuid, p_aud text) returns table (user_id uuid, startups text) language sql stable security definer set search_path = public as $$
  select a.user_id, string_agg(a.startup_name, ', ' order by a.created_at) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id
  where a.batch_id = p_batch and a.user_id is not null and (
       (p_aud = 'all'            and a.status in ('submitted','under_review','changes_requested','approved','waitlist'))
    or (p_aud = 'approved'       and a.status = 'approved')
    or (p_aud = 'finalists'      and a.status = 'approved' and a.prelim = 'selected')
    or (p_aud = 'not_selected'   and a.status = 'approved' and a.prelim = 'not_selected')
    or (p_aud = 'undecided'      and a.status = 'approved' and a.prelim = 'pending')
    or (p_aud = 'winners'        and a.status = 'approved' and a.result = 'winner')
    or (p_aud = 'review'         and a.status in ('submitted','under_review','changes_requested'))
    or (p_aud = 'waitlist'       and a.status = 'waitlist')
    or (p_aud = 'rejected'       and a.status = 'rejected')
    or (p_aud = 'unpaid'         and b.entry_fee > 0 and a.pay_status in ('none','pending','rejected') and a.status in ('draft','submitted','changes_requested','under_review'))
    or (p_aud = 'drafts'         and a.status = 'draft'))
  group by a.user_id $$;
revoke all on function public._comp_audience(uuid, text) from public, anon, authenticated;

create or replace function public.admin_comp_audiences(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare k text; o jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  foreach k in array array['all','approved','finalists','not_selected','undecided','winners','review','waitlist','rejected','unpaid','drafts'] loop
    o := o || jsonb_build_object(k, (select count(*) from public._comp_audience(p_batch, k)));
  end loop;
  return o;
end $$;
revoke all on function public.admin_comp_audiences(uuid) from public, anon;
grant execute on function public.admin_comp_audiences(uuid) to authenticated;

create or replace function public.admin_comp_send_update(p_batch uuid, p_aud text, p_title_en text, p_title_bn text, p_body_en text default null, p_body_bn text default null,
  p_show_public boolean default false, p_email boolean default true, p_link text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b public.comp_batches; te text := public._txt(p_title_en, 160); tb text := public._txt(p_title_bn, 160); be text := public._txt(p_body_en, 1000); bb text := public._txt(p_body_bn, 1000);
  r record; n int := 0; lk text := '/competition#/my';
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  select * into b from public.comp_batches where id = p_batch and deleted_at is null;
  if not found then raise exception 'Batch not found'; end if;
  if p_aud not in ('all','approved','finalists','not_selected','undecided','winners','review','waitlist','rejected','unpaid','drafts') then raise exception 'Choose who gets this message'; end if;
  if te is null and tb is null then raise exception 'Write a title'; end if;
  if p_link is not null and p_link ~ '^/[A-Za-z0-9/_#?=&.-]{0,150}$' then lk := p_link; end if;
  if not coalesce(p_email, true) then perform set_config('app.comp_mail_off', '1', true); end if;
  if coalesce(p_show_public, false) then
    insert into public.comp_events (batch_id, kind, title_en, title_bn, body_en, body_bn) values (p_batch, 'news', coalesce(te, tb), coalesce(tb, te), be, bb);
  end if;
  for r in select * from public._comp_audience(p_batch, p_aud) loop
    insert into public.comp_events (batch_id, application_id, kind, title_en, title_bn, body_en, body_bn)
      select p_batch, a.id, 'message', left(replace(coalesce(te, tb), '{startup}', a.startup_name), 200), left(replace(coalesce(tb, te), '{startup}', a.startup_name), 200),
             left(replace(coalesce(be, bb), '{startup}', a.startup_name), 1000), left(replace(coalesce(bb, be), '{startup}', a.startup_name), 1000)
      from public.comp_applications a where a.batch_id = p_batch and a.user_id = r.user_id and a.id = (select a2.id from public.comp_applications a2 where a2.batch_id = p_batch and a2.user_id = r.user_id order by a2.created_at limit 1);
    perform public._notify(r.user_id, false, 'comp_update', replace(coalesce(te, tb), '{startup}', r.startups), replace(coalesce(tb, te), '{startup}', r.startups),
      coalesce(replace(coalesce(be, bb), '{startup}', r.startups), ''), coalesce(replace(coalesce(bb, be), '{startup}', r.startups), ''), lk);
    n := n + 1;
  end loop;
  return jsonb_build_object('notified', n, 'audience', p_aud, 'public', coalesce(p_show_public, false), 'email', coalesce(p_email, true) and public._comp_mail_on());
end $$;
revoke all on function public.admin_comp_send_update(uuid, text, text, text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.admin_comp_send_update(uuid, text, text, text, text, text, boolean, boolean, text) to authenticated;

-- a message with the old "post an update" box also reaches e-mail now (the notification trigger does it)

-------------------------------------------------------------------- 5. batch numbers for the Updates center
create or replace function public.admin_comp_stats(p_batch uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'by_status', coalesce((select jsonb_object_agg(status, c) from (select status, count(*) c from public.comp_applications where batch_id = p_batch group by status) s), '{}'::jsonb),
    'prelim', coalesce((select jsonb_object_agg(prelim, c) from (select prelim, count(*) c from public.comp_applications where batch_id = p_batch and status = 'approved' group by prelim) s), '{}'::jsonb),
    'prelim_held', (select count(*) from public.comp_applications where batch_id = p_batch and status = 'approved' and prelim <> 'pending' and prelim_published_at is null),
    'prelim_held_selected', (select count(*) from public.comp_applications where batch_id = p_batch and status = 'approved' and prelim = 'selected' and prelim_published_at is null),
    'pay_pending', (select count(*) from public.comp_applications where batch_id = p_batch and pay_status = 'pending'),
    'pay_verified', (select coalesce(sum(pay_amount), 0) from public.comp_applications where batch_id = p_batch and pay_status = 'verified'),
    'votes', (select count(*) from public.comp_votes where batch_id = p_batch and not voided),
    'voters', (select count(distinct user_id) from public.comp_votes where batch_id = p_batch and not voided),
    'voided', (select count(*) from public.comp_votes where batch_id = p_batch and voided),
    'scored', (select count(*) from public.comp_applications where batch_id = p_batch and judge_total is not null),
    'winners', (select count(*) from public.comp_applications where batch_id = p_batch and result = 'winner'),
    'certs', (select count(*) from public.comp_certificates where batch_id = p_batch and status = 'valid'));
end $$;

-------------------------------------------------------------------- 6. dashboard: Today, weekly digest, revenue
create or replace function public.admin_today()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Asia/Dhaka')::date; r jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  r := jsonb_build_object(
    'pr_payments', (select count(*) from public.pr_orders where deleted_at is null and pay_status = 'pending'),
    'listing_payments', (select count(*) from public.listing_payments where status = 'pending'),
    'quotes', (select count(*) from public.pr_orders where deleted_at is null and kind = 'quote' and amount is null and status = 'new'),
    'new_orders', (select count(*) from public.pr_orders where deleted_at is null and status = 'new' and not (kind = 'quote' and amount is null) and pay_status <> 'pending'),
    'unpaid_orders', (select count(*) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected') and created_at < now() - interval '1 day'),
    'unpaid_amount', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected')), 0),
    'drafts', (select count(*) from public.pr_order_drafts where submitted_at is null and deleted_at is null and updated_at > now() - interval '30 days'),
    'applications', (select count(*) from public.companies where deleted_at is null and status in ('submitted','in_review')),
    'company_drafts', (select count(*) from public.companies where deleted_at is null and status = 'draft' and updated_at > now() - interval '30 days'),
    'valuations', (select count(*) from public.valuation_requests where status = 'pending'),
    'delete_requests', (select count(*) from public.company_delete_requests where status = 'pending'),
    'investor_new', (select count(*) from public.company_interests where status = 'new'),
    'deals', (select count(*) from public.company_investments where status in ('proposed','confirmed')),
    'followups_due', (select count(*) from public.admin_crm where next_follow_up is not null and next_follow_up <= d and status not in ('won','lost')),
    'comp_review', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where b.deleted_at is null and not b.is_sample and a.status in ('submitted','under_review')),
    'comp_payments', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where b.deleted_at is null and not b.is_sample and a.pay_status = 'pending'),
    'comp_changes', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where b.deleted_at is null and not b.is_sample and a.status = 'changes_requested' and a.updated_at > now() - interval '30 days'),
    'comp_undecided', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where b.deleted_at is null and not b.is_sample and a.status = 'approved' and a.prelim = 'pending' and b.stage in ('reviewing')),
    'comp_held', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where b.deleted_at is null and not b.is_sample and a.status = 'approved' and a.prelim <> 'pending' and a.prelim_published_at is null),
    'comp_mail_failed', (select count(*) from public.comp_mail_outbox where status = 'failed'),
    'comp_mail_queued', (select count(*) from public.comp_mail_outbox where status in ('queued','sending') and created_at < now() - interval '15 minutes'),
    'today', d);
  r := r || jsonb_build_object('followups', coalesce((select jsonb_agg(x) from (select c.subject_key, coalesce(c.name, p.full_name, p.email, c.subject_key) as name, c.status, c.next_follow_up from public.admin_crm c left join public.profiles p on p.id::text = c.subject_key where c.next_follow_up is not null and c.next_follow_up <= d and c.status not in ('won','lost') order by c.next_follow_up limit 12) x), '[]'));
  return r;
end $$;

create or replace function public._digest_data(p_days integer default 7)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'auth' as $$
declare n int := greatest(1, least(90, coalesce(p_days, 7))); since timestamptz := now() - make_interval(days => greatest(1, least(90, coalesce(p_days, 7)))); d0 date := (now() at time zone 'Asia/Dhaka')::date - greatest(1, least(90, coalesce(p_days, 7)));
begin
  return jsonb_build_object(
    'days', n,
    'new_members', (select count(*) from auth.users where created_at >= since),
    'new_subscribers', (select count(*) from public.subscribers where created_at >= since and status = 'active'),
    'page_views', coalesce((select sum(views) from public.stats_daily where day > d0), 0),
    'visitors', coalesce((select sum(visitors) from public.stats_daily where day > d0), 0),
    'articles_published', (select count(*) from public.posts where status = 'published' and publish_at >= since and publish_at <= now()),
    'pr_orders', (select count(*) from public.pr_orders where deleted_at is null and created_at >= since),
    'pr_revenue', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind <> 'free' and pay_status = 'verified' and paid_at >= since), 0),
    'listing_revenue', coalesce((select sum(amount) from public.listing_payments where status = 'verified' and verified_at >= since), 0),
    'comp_revenue', coalesce((select sum(pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_at >= since), 0),
    'comp_applications', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.submitted_at >= since),
    'comp_waiting', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and (a.status in ('submitted','under_review') or a.pay_status = 'pending')),
    'company_applications', (select count(*) from public.companies where deleted_at is null and status in ('submitted','in_review','published') and created_at >= since),
    'investor_interests', (select count(*) from public.company_interests where created_at >= since),
    'waiting_payments', (select count(*) from public.pr_orders where deleted_at is null and pay_status = 'pending') + (select count(*) from public.listing_payments where status = 'pending') + (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'pending'),
    'unpaid_amount', coalesce((select sum(amount) from public.pr_orders where deleted_at is null and kind = 'paid' and coalesce(amount, 0) > 0 and pay_status = 'none' and status not in ('cancelled','rejected')), 0),
    'drafts', (select count(*) from public.pr_order_drafts where submitted_at is null and deleted_at is null),
    'followups_due', (select count(*) from public.admin_crm where next_follow_up is not null and next_follow_up <= (now() at time zone 'Asia/Dhaka')::date and status not in ('won','lost')));
end $$;
revoke all on function public._digest_data(int) from public, anon, authenticated;

-- revenue: the competition entry fees (verified) are one more source; totals are the sum of the sections
create or replace function public.admin_overview_totals()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare base jsonb := public._admin_overview_totals_base(); today date := (now() at time zone 'Asia/Dhaka')::date; rv jsonb; prv jsonb; byc jsonb; ch jsonb; secs jsonb; cmp jsonb;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  rv := coalesce(base -> 'revenue', '{}'::jsonb);
  prv := jsonb_build_object(
    'pr_verified', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null), 0),
    'pr_verified_n', (select count(*) from public.pr_orders where pay_status = 'verified' and amount > 0 and deleted_at is null),
    'pr_pending', coalesce((select sum(amount) from public.pr_orders where pay_status = 'pending' and deleted_at is null), 0),
    'pr_pending_n', (select count(*) from public.pr_orders where pay_status = 'pending' and deleted_at is null),
    'pr_today', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null and (paid_at at time zone 'Asia/Dhaka')::date = today), 0),
    'pr_30d', coalesce((select sum(amount) from public.pr_orders where pay_status = 'verified' and kind <> 'free' and deleted_at is null and paid_at > now() - interval '30 days'), 0));
  cmp := jsonb_build_object(
    'amount', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified'), 0),
    'n', (select count(*) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_amount > 0),
    'amount_30d', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and a.pay_at > now() - interval '30 days'), 0),
    'today', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'verified' and (a.pay_at at time zone 'Asia/Dhaka')::date = today), 0),
    'pending', coalesce((select sum(a.pay_amount) from public.comp_applications a join public.comp_batches b on b.id = a.batch_id where not b.is_sample and a.pay_status = 'pending'), 0));
  select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', nm, 'amount', amt, 'n', n) order by amt desc), '[]'::jsonb) into byc
    from (select service_key k, max(service_name_en) nm, sum(amount) amt, count(*) n from public.pr_orders where pay_status = 'verified' and kind <> 'free' and amount > 0 and deleted_at is null group by service_key) x;
  ch := jsonb_build_object(
    'charges_total', coalesce((select sum(amount) from public.admin_charges where deleted_at is null), 0),
    'charges_30d', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and day > today - 30), 0),
    'charges_today', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and day = today), 0),
    'charges_ads', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and kind = 'ads'), 0),
    'charges_admin', coalesce((select sum(amount) from public.admin_charges where deleted_at is null and kind = 'admin'), 0));
  secs := jsonb_build_array(
    jsonb_build_object('key', 'listing', 'amount', coalesce((rv ->> 'listing_verified')::numeric, 0), 'n', coalesce((rv ->> 'listing_verified_n')::numeric, 0), 'amount_30d', coalesce((rv ->> 'listing_30d')::numeric, 0), 'pending', coalesce((rv ->> 'listing_pending')::numeric, 0)),
    jsonb_build_object('key', 'pr', 'amount', (prv ->> 'pr_verified')::numeric, 'n', (prv ->> 'pr_verified_n')::numeric, 'amount_30d', (prv ->> 'pr_30d')::numeric, 'pending', (prv ->> 'pr_pending')::numeric),
    jsonb_build_object('key', 'competition', 'amount', (cmp ->> 'amount')::numeric, 'n', (cmp ->> 'n')::numeric, 'amount_30d', (cmp ->> 'amount_30d')::numeric, 'pending', (cmp ->> 'pending')::numeric));
  rv := rv || prv || ch || jsonb_build_object(
    'by_service', byc,
    'sections', secs,
    'total_verified', (select coalesce(sum((x ->> 'amount')::numeric), 0) from jsonb_array_elements(secs) x),
    'total_30d', (select coalesce(sum((x ->> 'amount_30d')::numeric), 0) from jsonb_array_elements(secs) x),
    'total_today', coalesce((rv ->> 'listing_today')::numeric, 0) + (prv ->> 'pr_today')::numeric + (cmp ->> 'today')::numeric,
    'total_pending', (select coalesce(sum((x ->> 'pending')::numeric), 0) from jsonb_array_elements(secs) x));
  rv := rv || jsonb_build_object('net_verified', (rv ->> 'total_verified')::numeric - (ch ->> 'charges_total')::numeric, 'net_30d', (rv ->> 'total_30d')::numeric - (ch ->> 'charges_30d')::numeric,
    'pr_net', (prv ->> 'pr_verified')::numeric - (ch ->> 'charges_total')::numeric, 'pr_net_30d', (prv ->> 'pr_30d')::numeric - (ch ->> 'charges_30d')::numeric);
  return base || jsonb_build_object('revenue', rv);
end $$;
revoke all on function public.admin_overview_totals() from public, anon;
grant execute on function public.admin_overview_totals() to authenticated;

-------------------------------------------------------------------- 7. encrypted backup: the competition tables were not on the list
create or replace function public._backup_table(t text, off integer, lim integer)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare ok text[] := array['posts','post_comments','post_likes','companies','company_private','company_financials','company_valuations','company_investments','company_interests','company_reviews','company_comments','company_documents','company_admin_notes','company_delete_requests','valuation_requests','listing_payments','pr_services','pr_campaigns','pr_coupons','pr_slot_groups','pr_blackouts','pr_bookings','pr_orders','pr_order_private','pr_order_drafts','profiles','subscribers','campaigns','campaign_sends','ads','admin_charges','site_settings','admin_crm','admin_crm_notes','admin_team','admin_audit_log','account_deletions','stats_daily','user_activity_daily','social_accounts','social_posts','social_targets','social_log',
    'site_visits','site_visitors','post_views','stats_daily_dim','company_view_days','company_view_stats','app_events','notifications','notif_state','push_subscriptions','push_outbox','admin_meta','admin_field_defs',
    'news_sources','news_inbox','news_run','push_slot_state','translate_runs',
    'comp_batches','comp_form_fields','comp_criteria','comp_applications','comp_app_notes','comp_app_perks','comp_votes','comp_scores','comp_events','comp_certificates','comp_mail_outbox'];
  r jsonb;
begin
  if not (t = any (ok)) or to_regclass('public.' || t) is null then raise exception 'table not allowed'; end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from (select * from public.%I order by 1 offset %s limit %s) x', t, greatest(off, 0), least(greatest(lim, 1), 2000)) into r;
  return r;
end $$;
revoke all on function public._backup_table(text, integer, integer) from public, anon, authenticated;
