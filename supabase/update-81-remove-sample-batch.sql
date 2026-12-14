-- update-81 (14 Dec 2026): remove the "Sample Batch (practice — never public)" and its 10 fake "Sample · ..." applications.
-- Owner asked for it (admin Contest page, 14 Dec 22:07). Guarded: only the batch flagged is_sample with the known id.
-- Children go with it: certificates (5, deleted first because they restrict), applications -> notes/perks/events/scores/votes (cascade),
-- batch -> criteria/events/form fields/votes (cascade). Real batches (Spring Alpha 2027 etc.) are not touched.
do $$
declare v_id uuid := '01a2076e-6141-441e-9d86-cf196670ee6d'; v_apps int;
begin
  if not exists (select 1 from public.comp_batches where id = v_id and is_sample) then
    raise notice 'sample batch already gone'; return;
  end if;
  select count(*) into v_apps from public.comp_applications a where a.batch_id = v_id and coalesce(to_jsonb(a)->>'startup_name','') like 'Sample · %';
  if v_apps <> (select count(*) from public.comp_applications where batch_id = v_id) then
    raise exception 'refusing: the sample batch holds a non-sample application';
  end if;
  delete from public.comp_certificates where batch_id = v_id;
  delete from public.comp_applications where batch_id = v_id;
  delete from public.comp_batches where id = v_id and is_sample;
end $$;
