-- update-146 (23 Dec 2026, owner request): delete every subscriber whose status is 'unsubscribed'.
-- Only the bare address is kept on the private do-not-mail list (mail_suppressions, reason 'unsubscribed'),
-- so a later re-import can never mail these people again. Their send-history rows go with them (ON DELETE CASCADE).
-- No e-mail addresses are stored in this file.
do $$
declare n_before int; n_supp int; n_del int; n_after int; n_log int;
begin
  select count(*) into n_before from public.subscribers where status = 'unsubscribed';
  insert into public.mail_suppressions (email, reason, reason_text, hits, first_at, last_at)
  select lower(btrim(s.email)), 'unsubscribed', 'list clean-up 2026-12-23', 1, now(), now()
    from public.subscribers s
   where s.status = 'unsubscribed'
     and not exists (select 1 from public.mail_suppressions m where lower(btrim(m.email)) = lower(btrim(s.email)))
  on conflict (email) do nothing;
  get diagnostics n_supp = row_count;
  delete from public.subscribers where status = 'unsubscribed';
  get diagnostics n_del = row_count;
  if n_del <> n_before then raise exception 'unexpected delete count % (expected %)', n_del, n_before; end if;
  delete from public.subscriber_cleanup_log l where not exists (select 1 from public.subscribers s where s.id = l.subscriber_id);
  get diagnostics n_log = row_count;
  select count(*) into n_after from public.subscribers where status = 'unsubscribed';
  if n_after <> 0 then raise exception 'unsubscribed rows remain: %', n_after; end if;
  raise notice 'deleted %, newly listed do-not-mail %, log rows cleared %', n_del, n_supp, n_log;
end $$;
