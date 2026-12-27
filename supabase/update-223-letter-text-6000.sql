-- update-223: a letter to pasted addresses (Admin > Mail center) may now be up to 6000 characters per language (was 4000),
-- so a full package mail (about 4,200 characters) fits. Only the message text limit changes in admin_outreach_send and admin_outreach_test;
-- the 4000 "waiting" cap and every other rule stay. Same owner, grants, SECURITY DEFINER and search_path (function is re-created from its own definition).
-- Safe to run twice.
do $$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_outreach_send', 'admin_outreach_test') loop
    d := pg_get_functiondef(r.oid);
    d := replace(replace(d, '_txt(p_body_en, 4000)', '_txt(p_body_en, 6000)'), '_txt(p_body_bn, 4000)', '_txt(p_body_bn, 6000)');
    execute d;
  end loop;
end $$;
