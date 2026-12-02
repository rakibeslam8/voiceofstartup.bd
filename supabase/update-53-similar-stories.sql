-- 2 Dec 2026: the home page showed the same event several times (Prothom Alo + Daily Star + TBS, different wording).
-- The old check compared only headline spelling (>= 0.50) inside one language, so re-worded copies got through.
-- New "same story?" matcher (no AI, no paid service):
--   _sim_tokens(text)            words of headline + summary: Bangla/English, digits normalised, small stop-word list, light stemming
--   _similar_core(days, text)    weighted overlap (Dice) of RARE words only (a word used in > ~3 % of the recent articles is ignored),
--                                numbers and English names count more; both languages of every article are compared (each article has Bangla + English)
--   similar_find wrapper; used with threshold 0.29 and at least 3 shared rare words (callers pass these explicitly); job / scholarship circulars (category opportunity)
--                                are never matched with each other (they are separate listings)
--   similar_cleanup(apply)       keeps ONE article per story (real cover first, then longer text, then earlier) and hides the others
-- "Hidden" = status 'draft' + similar_of = the kept article (nothing is deleted; set status back to published to restore).
alter table public.posts add column if not exists similar_of uuid references public.posts(id) on delete set null,
  add column if not exists similar_score numeric, add column if not exists similar_at timestamptz;

create or replace function public._similar_core(p_days int, p_text text default null) returns table(ia uuid, ib uuid, score numeric, k int)
language sql stable set search_path = public, pg_temp as $$
  with d as (
    select id, coalesce(title_bn,'')||' '||coalesce(excerpt_bn,'') tb, coalesce(title_en,'')||' '||coalesce(excerpt_en,'') te
    from public.posts where status = 'published' and publish_at > now() - make_interval(days => p_days)
  ),
  tk as (
    select id, 'bn' l, t from d, unnest(public._sim_tokens(tb)) t where t !~ '^[0-9]$'
    union all select id, 'en', t from d, unnest(public._sim_tokens(te)) t where t !~ '^[0-9]$'
    union all select '00000000-0000-0000-0000-000000000000'::uuid, case when p_text ~ '[ঀ-৿]' then 'bn' else 'en' end, t
      from unnest(public._sim_tokens(p_text)) t where p_text is not null and t !~ '^[0-9]$'
  ),
  n as (select count(distinct id)::float nn from tk),
  df as (select l, t, count(*)::float c from tk group by 1, 2),
  w as (
    select tk.id, tk.l, tk.t, ln(1 + (select nn from n) / df.c) * case when tk.t ~ '^[0-9]+$' then 1.6 when tk.t ~ '^[a-z]' then 1.2 else 1 end wt
    from tk join df using (l, t) where df.c <= greatest(6, ceil(0.03 * (select nn from n)))
  ),
  tot as (select id, l, sum(wt) s from w group by 1, 2),
  sh as (
    select a.l, a.id ia, b.id ib, sum(least(a.wt, b.wt)) s, count(*)::int k
    from w a join w b on a.l = b.l and a.t = b.t and a.id < b.id
    where p_text is null or a.id = '00000000-0000-0000-0000-000000000000'::uuid
    group by 1, 2, 3
  )
  select sh.ia, sh.ib, round(max(2 * sh.s / (ta.s + tb.s))::numeric, 3), max(sh.k)
  from sh join tot ta on ta.id = sh.ia and ta.l = sh.l join tot tb on tb.id = sh.ib and tb.l = sh.l
  group by sh.ia, sh.ib
$$;
revoke all on function public._similar_core(int, text) from public, anon, authenticated;

-- the best matching recent article for a new story (headline + summary). Used by news-prepare and news-autopublish (service role only).
create or replace function public.similar_find(p_text text, p_days int default 4, p_min numeric default 0.30, p_k int default 4)
returns table(post_id uuid, score numeric, shared int, title text) language sql stable security definer set search_path = public, pg_temp as $$
  select p.id, c.score, c.k, coalesce(nullif(p.title_bn, ''), p.title_en)
  from public._similar_core(p_days, p_text) c join public.posts p on p.id = c.ib
  where c.score >= p_min and c.k >= p_k order by c.score desc limit 1
$$;
revoke all on function public.similar_find(text, int, numeric, int) from public, anon, authenticated;
grant execute on function public.similar_find(text, int, numeric, int) to service_role;

-- hide repeats among the published articles of the last p_days days; p_apply=false only reports
create or replace function public.similar_cleanup(p_apply boolean default false, p_days int default 5, p_min numeric default 0.30, p_k int default 4)
returns table(kept_id uuid, hidden_id uuid, score numeric, kept_title text, hidden_title text) language plpgsql security definer set search_path = public, pg_temp as $$
declare r record; kept uuid[] := '{}'; k uuid; best record;
begin
  drop table if exists _sp;
  create temp table _sp on commit drop as
    select c.ia, c.ib, c.score from public._similar_core(p_days, null) c
    join public.posts a on a.id = c.ia join public.posts b on b.id = c.ib
    where c.score >= p_min and c.k >= p_k and not (a.category = 'opportunity' and b.category = 'opportunity');
  for r in
    select p.id from public.posts p where p.status = 'published' and p.publish_at > now() - make_interval(days => p_days)
      and (p.id in (select ia from _sp) or p.id in (select ib from _sp))
    order by (coalesce(p.image_standin, false)), greatest(length(coalesce(p.body_en,'')), length(coalesce(p.body_bn,''))) desc, p.publish_at asc
  loop
    select s.other, s.score into best from (
      select case when ia = r.id then ib else ia end other, score from _sp where ia = r.id or ib = r.id
    ) s where s.other = any(kept) order by s.score desc limit 1;
    if best.other is null then kept := kept || r.id;
    else
      kept_id := best.other; hidden_id := r.id; score := best.score;
      select coalesce(nullif(title_bn,''), title_en) into kept_title from public.posts where id = best.other;
      select coalesce(nullif(title_bn,''), title_en) into hidden_title from public.posts where id = r.id;
      if p_apply then
        update public.posts set status = 'draft', similar_of = best.other, similar_score = best.score, similar_at = now() where id = r.id;
      end if;
      return next;
    end if;
  end loop;
end $$;
revoke all on function public.similar_cleanup(boolean, int, numeric, int) from public, anon, authenticated;
grant execute on function public.similar_cleanup(boolean, int, numeric, int) to service_role;

-- one-off (run live 2 Dec 2026): select * from public.similar_cleanup(true, 7, 0.29, 3);  -> 22 hidden, 1 restored by hand (a false match: "Women Outsave Men…" vs "Women in Munshiganj…")
-- restore a hidden article:  update public.posts set status='published', similar_of=null, similar_score=null, similar_at=null where id='<id>';
