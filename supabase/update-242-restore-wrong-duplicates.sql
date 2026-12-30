-- update-242: an article that was hidden as a duplicate and published again is never hidden again;
-- 11 wrongly matched drafts published again (30 Dec 2026).
do $mig$
declare d text := pg_get_functiondef('public.similar_cleanup'::regproc);
begin
  d := replace(d, $a$p.status = 'published' and p.publish_at > now() - make_interval(days => p_days)$a$, $b$p.status = 'published' and p.publish_at > now() - make_interval(days => p_days) and p.similar_at is null$b$);
  if position('p.similar_at is null' in d) = 0 then raise exception 'patch failed'; end if;
  execute d;
end $mig$;

update public.posts set status = 'published', similar_of = null, similar_score = null, push_sent_at = coalesce(push_sent_at, now())
 where status = 'draft' and similar_of is not null
   and left(id::text, 8) in ('08c3b73b','545009d3','cfc7c8c4','aff11d4f','1f2b1d5c','07d6f3b3','2224cfd3','c758ac48','21cbb679','4c2b8a33','f8d5dd41');
