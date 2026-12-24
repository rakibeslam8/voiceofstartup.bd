-- update-174: auto-publish daily limit can go up to 1000 (was 300). The system publishes one story a minute, so about 1,440 a day is the technical ceiling.
alter table public.news_run drop constraint if exists news_run_auto_max_check;
alter table public.news_run add constraint news_run_auto_max_check check (auto_max_per_day between 1 and 1000);

create or replace function public.news_auto_set(p_on boolean, p_max integer default null) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare r public.news_run;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if p_max is not null and (p_max < 1 or p_max > 1000) then raise exception 'daily limit must be between 1 and 1000'; end if;
  update public.news_run set
    auto_since = case when p_on and not auto_publish then now() else auto_since end,
    auto_publish = p_on,
    auto_max_per_day = coalesce(p_max, auto_max_per_day),
    auto_changed_by = (select email from auth.users where id = auth.uid()),
    auto_changed_at = now()
  where id = 1 returning * into r;
  return jsonb_build_object('auto_publish', r.auto_publish, 'auto_since', r.auto_since, 'auto_max_per_day', r.auto_max_per_day);
end $$;
