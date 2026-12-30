-- update-239: ordered articles no longer get a "sponsored" line at the end; the byline says they are partner content.
do $mig$
declare d text := pg_get_functiondef('public._pr_auto_save'::regproc);
begin
  d := replace(d, $a$bb || E'\n\n*এটি একটি স্পনসর্ড আর্টিকেল।*', be || E'\n\n*This is a sponsored article.*',$a$, 'bb, be,');
  d := replace(d, $a$'VOSB', 'VOSB Desk',$a$, $b$'VOSB', 'VOSB Partner Content',$b$);
  if position('স্পনসর্ড আর্টিকেল' in d) > 0 or position('VOSB Partner Content' in d) = 0 then raise exception 'replacement failed'; end if;
  execute d;
end $mig$;
