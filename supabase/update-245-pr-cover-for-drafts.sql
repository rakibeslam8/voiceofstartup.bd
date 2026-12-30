-- update-245: covers are drawn for drafts waiting for approval too, and fall back to the company logo and the article's own picture.
create or replace function public.get_pr_cover_jobs(p_token text, p_probe boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.rl_hit('prcovers', 200, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  if not coalesce(public.backup_token_ok(p_token), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_probe then
    return (select coalesce(jsonb_agg(jsonb_build_object('order', order_no, 'website', brief ->> 'website', 'assets', brief ->> 'assets') order by order_no), '[]'::jsonb)
              from pr_orders where deleted_at is null and status in ('new', 'confirmed', 'in_progress') and service_key in ('article', 'founder_story', 'press_release', 'combo')
                and coalesce(brief ->> 'assets', brief ->> 'website') is not null);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title_bn, 'category', p.category,
            'brand', v.auto ->> 'brand', 'website', coalesce(nullif(v.auto ->> 'website', ''), o.brief ->> 'website'),
            'logo', coalesce(nullif(v.auto ->> 'logo', ''), (select c.logo_url from companies c where lower(c.name) = lower(v.auto ->> 'brand') and c.status = 'published' limit 1)),
            'photo', substring(p.body_bn from '!\[[^\]]*\]\((https://[^)[:space:]]+)\)'),
            'assets', o.brief ->> 'assets')), '[]'::jsonb)
          from pr_order_private v join pr_orders o on o.id = v.order_id join posts p on p.id = (v.auto ->> 'post_id')::uuid
         where v.auto ->> 'post_id' is not null and v.auto ->> 'state' <> 'top' and p.status in ('published', 'draft')
           and p.publish_at between now() - interval '7 days' and now() + interval '8 days');
end $$;

-- do not add a second picture to an article that already has one
do $mig$
declare d text := pg_get_functiondef('public.pr_cover_photo_add'::regproc); n text;
begin
  n := replace(d, $a$if b is null then return; end if;$a$, $b$if b is null or exists (select 1 from posts where id = p_post and position('![' in body_bn) > 0) then return; end if;$b$);
  if n = d then raise exception 'patch failed'; end if;
  execute n;
end $mig$;
