-- update-109: Mail center updates (kind site_update) are no longer cut at 500 characters.
-- Cause: _notify() stored only left(body, 500); the e-mail is built from that stored body, so long
-- updates went out cut in the middle of a word. site_update now keeps up to 2000 characters
-- (the Mail center box allows 2000). All other kinds stay at 500.
create or replace function public._notify(p_user uuid, p_admin boolean, p_kind text, p_t_en text, p_t_bn text, p_b_en text, p_b_bn text, p_link text, p_data jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path to 'public' as $function$
declare adm uuid; cfg jsonb := public._push_cfg(); tbn text; ten text; recent int; cap int := case when p_kind = 'site_update' then 2000 else 500 end;
begin
  if p_user is null and not coalesce(p_admin, false) then return; end if;
  insert into public.notifications (user_id, for_admin, kind, title_en, title_bn, body_en, body_bn, link, data)
  values (p_user, coalesce(p_admin, false), p_kind, left(p_t_en, 160), left(p_t_bn, 160), left(p_b_en, cap), left(p_b_bn, cap), left(p_link, 200), coalesce(p_data, '{}'::jsonb));
  tbn := coalesce(nullif(left(p_t_bn, 120), ''), left(p_t_en, 120), 'VOSB');
  ten := coalesce(nullif(left(p_t_en, 120), ''), left(p_t_bn, 120), 'VOSB');
  if p_user is not null and coalesce((cfg ->> 'auto_members')::boolean, true)
     and exists (select 1 from public.push_subscriptions where user_id = p_user and disabled_at is null) then
    insert into public.push_outbox (kind, audience, user_id, title_bn, title_en, body_bn, body_en, url)
    values ('user', 'user', p_user, tbn, ten, left(p_b_bn, 180), left(p_b_en, 180),
            coalesce(nullif(case when p_link ~ '^/' and p_link !~ '^/admin' then left(p_link, 300) end, ''), '/account'));
  end if;
  if coalesce(p_admin, false) and coalesce((cfg ->> 'auto_admin')::boolean, true)
     and not coalesce((cfg -> 'admin_off') ? public._push_admin_cat(p_kind), false) then
    select count(*) into recent from public.push_outbox where kind = 'admin' and created_at > now() - interval '5 minutes';
    if recent < 15 then
      for adm in select s.user_id from public.push_subscriptions s join auth.users u on u.id = s.user_id
                 where s.disabled_at is null and lower(u.email) = 'rakib@voiceofstartup.bd' group by s.user_id loop
        insert into public.push_outbox (kind, audience, user_id, title_bn, title_en, body_bn, body_en, url)
        values ('admin', 'user', adm, tbn, ten, left(p_b_bn, 180), left(p_b_en, 180), public._push_admin_url(p_kind));
      end loop;
    end if;
  end if;
end $function$;
revoke all on function public._notify(uuid, boolean, text, text, text, text, text, text, jsonb) from public, anon, authenticated;
