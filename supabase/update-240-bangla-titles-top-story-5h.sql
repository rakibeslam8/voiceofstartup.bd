-- update-240: Bangla titles of ordered articles must be fully Bangla; weekly extra top story slots
-- (pr_order_private.auto -> 'repeat' = list of dates); the top story service says "5 hours".
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._pr_auto_save'::regproc);
  d := replace(d, $a$if te ~ '[ঀ-৿]'$a$, $b$if tb ~ '[A-Za-z]' then raise exception 'write the Bangla title fully in Bangla (transliterate names)'; end if;
  if te ~ '[ঀ-৿]'$b$);
  if position('transliterate names' in d) = 0 then raise exception 'save patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public._pr_auto_tick'::regproc);
  d := regexp_replace(d, $r$\nend \$function\$\s*$$r$, $n$
  if exists (select 1 from pr_order_private v join posts p on p.id = (v.auto ->> 'post_id')::uuid
              where v.auto ->> 'state' = 'top' and p.top_pin_until > now()) then return; end if;
  for x in select v.order_id as id, v.auto, p.id as pid from pr_order_private v
             join pr_orders o on o.id = v.order_id join posts p on p.id = (v.auto ->> 'post_id')::uuid
            where o.deleted_at is null and p.status = 'published' and p.publish_at <= now() and not p.tr_hold
              and exists (select 1 from jsonb_array_elements_text(coalesce(v.auto -> 'repeat', '[]'::jsonb)) r where r::date <= d)
            order by o.created_at loop
    perform set_config('vosb.auto_pin', '1', true);
    update posts set featured = false where id = x.pid and featured;
    update posts set featured = true, top_pin_hours = hrs where id = x.pid;
    perform set_config('vosb.auto_pin', '', true);
    update pr_order_private set updated_at = now(), auto = x.auto || jsonb_build_object('repeat',
      (select coalesce(jsonb_agg(r order by r), '[]'::jsonb) from jsonb_array_elements_text(x.auto -> 'repeat') r
        where r <> (select min(r2) from jsonb_array_elements_text(x.auto -> 'repeat') r2)))
     where order_id = x.id;
    exit;
  end loop;
end $function$
$n$);
  if position($c$'repeat'$c$ in d) = 0 then raise exception 'tick patch failed'; end if;
  execute d;
end $mig$;

update public.pr_services set
  name_bn = 'টপ স্টোরি (হোমপেজে ৫ ঘণ্টা)', name_en = 'Top story (5 hours on homepage)',
  desc_bn = 'আপনার আর্টিকেল এক দিনে টানা ৫ ঘণ্টা হোমপেজের টপ স্টোরিতে থাকবে।',
  desc_en = 'Your article stays as the homepage top story for 5 hours, on one day.',
  unit_bn = 'প্রতি প্লেসমেন্ট', unit_en = 'per placement', updated_at = now()
 where key = 'top_story';
