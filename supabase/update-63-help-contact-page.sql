-- update-63: help chat also on the Contact page
alter table public.help_threads drop constraint if exists help_threads_page_check;
alter table public.help_threads add constraint help_threads_page_check
  check (page = any (array['competition','list-your-company','pr','contact']));

do $do$
declare r record; d text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname in ('help_ask','help_contact') loop
    d := pg_get_functiondef(r.oid);
    d := replace(d, $$('competition', 'list-your-company', 'pr')$$, $$('competition', 'list-your-company', 'pr', 'contact')$$);
    if d not like '%''contact'')%' then raise exception 'patch failed for %', r.proname; end if;
    execute d;
  end loop;
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'help_config';
  d := replace(d, $$'pr', true)$$, $$'pr', true, 'contact', true)$$);
  if d not like '%''contact'', true%' then raise exception 'patch failed for help_config'; end if;
  execute d;
end $do$;

update public.site_settings
   set value = jsonb_set(value, '{pages,contact}', 'true'::jsonb, true)
 where key = 'help_desk' and not (value->'pages' ? 'contact');
