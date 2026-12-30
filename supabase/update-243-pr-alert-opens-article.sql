-- update-243: an alert or mail about a written article opens that article in Admin (not the PR order list).
do $mig$
declare d text; n text;
begin
  d := pg_get_functiondef('public._pr_auto_save'::regproc);
  n := replace(d, $a$why, why, '/admin#/pr', jsonb_build_object('order', o.id));
  return jsonb_build_object('state', case$a$, $b$why, why, '/admin#/edit/' || pid, jsonb_build_object('order', o.id));
  return jsonb_build_object('state', case$b$);
  if n = d then raise exception 'save patch failed'; end if;
  execute n;

  d := pg_get_functiondef('public._pr_auto_mail'::regproc);
  n := replace(d, $a$'/admin#/pr', 'prpub_'$a$, $b$'/admin#/edit/' || (x.auto ->> 'post_id'), 'prpub_'$b$);
  n := replace(n, $a$'/admin#/posts', 'prhold_'$a$, $b$'/admin#/edit/' || (x.auto ->> 'post_id'), 'prhold_'$b$);
  n := replace(n, $a$'/admin#/pr', 'prtop_'$a$, $b$'/admin#/edit/' || (x.auto ->> 'post_id'), 'prtop_'$b$);
  if position('prpub_' in n) = 0 or n = d or position($c$'/admin#/posts'$c$ in n) > 0 then raise exception 'mail patch failed'; end if;
  execute n;
end $mig$;

-- alerts already sent
update public.notifications a set link = '/admin#/edit/' || (v.auto ->> 'post_id')
  from public.pr_order_private v
 where a.for_admin and a.kind = 'admin_pr_due' and a.title_en ~ '(article scheduled|waiting for approval)$'
   and v.order_id = (a.data ->> 'order')::uuid and v.auto ? 'post_id';
