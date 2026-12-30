-- update-238 (30 Dec 2026): covers use the customer's own logo and founder / business photo.
drop function if exists public.get_pr_cover_jobs();

-- needs the job token (the same GitHub secret the e-paper job uses): the answer holds customers' private folder links
create or replace function public.get_pr_cover_jobs(p_token text, p_probe boolean default false) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.rl_hit('prcovers', 200, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  if not coalesce(public.backup_token_ok(p_token), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  if p_probe then   -- test run: the links of open orders, nothing else
    return (select coalesce(jsonb_agg(jsonb_build_object('order', order_no, 'website', brief ->> 'website', 'assets', brief ->> 'assets') order by order_no), '[]'::jsonb)
              from pr_orders where deleted_at is null and status in ('new', 'confirmed', 'in_progress') and service_key in ('article', 'founder_story', 'press_release', 'combo')
                and coalesce(brief ->> 'assets', brief ->> 'website') is not null);
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title_bn, 'category', p.category,
            'brand', v.auto ->> 'brand', 'website', coalesce(nullif(v.auto ->> 'website', ''), o.brief ->> 'website'),
            'logo', v.auto ->> 'logo', 'assets', o.brief ->> 'assets')), '[]'::jsonb)
          from pr_order_private v join pr_orders o on o.id = v.order_id join posts p on p.id = (v.auto ->> 'post_id')::uuid
         where v.auto ->> 'post_id' is not null and v.auto ->> 'state' <> 'top' and p.status = 'published'
           and p.publish_at between now() - interval '7 days' and now() + interval '36 hours');
end $$;

-- once a founder / business photo is saved, show it inside the article (after the second paragraph)
create or replace function public.pr_cover_photo_add(p_token text, p_post uuid) returns void
language plpgsql volatile security definer set search_path = public as $$
declare b text; img text;
begin
  if not public.rl_hit('prcovers', 200, 3600) then raise exception 'Too many requests, please try again later' using errcode = '54000'; end if;
  if not coalesce(public.backup_token_ok(p_token), false) then raise exception 'not allowed' using errcode = '42501'; end if;
  select coalesce(v.auto ->> 'brand', '') into b from pr_order_private v where v.auto ->> 'post_id' = p_post::text and v.auto ->> 'state' <> 'top';
  if b is null then return; end if;
  b := regexp_replace(b, '[\[\]()<>]', '', 'g');
  img := '![' || b || '](https://www.voiceofstartup.bd/assets/pr-covers/' || p_post || '-photo.jpg)';
  update posts set
    body_bn = case when position('-photo.jpg' in body_bn) > 0 then body_bn
                   when body_bn ~ E'^.+?\n\n.+?\n\n' then regexp_replace(body_bn, E'^(.+?\n\n.+?\n\n)', E'\\1' || img || E'\n\n')
                   else body_bn || E'\n\n' || img end,
    body_en = case when position('-photo.jpg' in body_en) > 0 then body_en
                   when body_en ~ E'^.+?\n\n.+?\n\n' then regexp_replace(body_en, E'^(.+?\n\n.+?\n\n)', E'\\1' || img || E'\n\n')
                   else body_en || E'\n\n' || img end
   where id = p_post;
end $$;

revoke all on function public.get_pr_cover_jobs(text, boolean), public.pr_cover_photo_add(text, uuid) from public, anon, authenticated;
grant execute on function public.get_pr_cover_jobs(text, boolean), public.pr_cover_photo_add(text, uuid) to anon;
