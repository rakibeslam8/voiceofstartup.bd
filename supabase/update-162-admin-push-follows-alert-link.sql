-- update-162: a phone push for an admin alert opens the page named in the alert itself
-- (e.g. the morning reminder for PR items opens the PR page), falling back to the page for its kind.
create or replace function public._admin_dest(p_kind text, p_link text)
returns text language sql immutable set search_path to 'public' as $$
  select coalesce(
    nullif(case when p_link ~ '^/admin/?#/[A-Za-z0-9/_-]+$' then '/admin#' || substring(p_link from '#(/.*)$') end, ''),
    public._push_admin_url(p_kind))
$$;
revoke all on function public._admin_dest(text, text) from public, anon, authenticated;

do $$
declare v text; a text := 'left(p_b_en, 180), public._push_admin_url(p_kind));'; b text := 'left(p_b_en, 180), public._admin_dest(p_kind, p_link));';
begin
  select pg_get_functiondef('public._notify(uuid,boolean,text,text,text,text,text,text,jsonb)'::regprocedure) into v;
  if position(a in v) > 0 then execute replace(v, a, b); end if;
end $$;
