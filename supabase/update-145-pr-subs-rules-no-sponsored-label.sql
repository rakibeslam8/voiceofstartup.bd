-- update-145: remove the "everything is labelled Sponsored" line from the monthly-plan checklist (site_settings 'pr_subs').
-- Owner (23 Dec 2026): we do not normally put a Sponsored label, so this promise must not be shown.
-- Only that one list item is removed (matched by its exact text); the other rules and their order stay.
update public.site_settings s
   set value = jsonb_set(
                 jsonb_set(s.value, '{rules_bn}',
                   coalesce((select jsonb_agg(e.v order by e.i) from jsonb_array_elements(s.value->'rules_bn') with ordinality e(v, i)
                              where e.v <> to_jsonb('সব কনটেন্টে “Sponsored” লেবেল থাকে।'::text)), '[]'::jsonb)),
                 '{rules_en}',
                   coalesce((select jsonb_agg(e.v order by e.i) from jsonb_array_elements(s.value->'rules_en') with ordinality e(v, i)
                              where e.v <> to_jsonb('Everything is labelled “Sponsored”.'::text)), '[]'::jsonb))
 where s.key = 'pr_subs'
   and jsonb_typeof(s.value->'rules_bn') = 'array' and jsonb_typeof(s.value->'rules_en') = 'array';
