-- update-93 (15 Dec 2026): "Our work & how it performs" on /pr is now managed in the admin (Ads & PR → Our work).
-- Each sample = graphic post / reel / article / event / other, with picture, optional link, date and numbers. Applied as migration "pr_work".
create table if not exists public.pr_work (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'graphic' check (kind in ('graphic', 'reel', 'article', 'event', 'other')),
  title_bn text not null check (char_length(title_bn) between 1 and 200),
  title_en text not null check (char_length(title_en) between 1 and 200),
  image_url text check (image_url is null or (char_length(image_url) <= 600 and image_url ~ '^(https://[^[:space:]]+|/img/pr/[A-Za-z0-9._-]+)$')),
  link_url text check (link_url is null or (char_length(link_url) <= 600 and link_url ~ '^https?://[^[:space:]]+$')),
  posted_on date,
  views bigint check (views is null or views between 0 and 10000000000),
  reactions bigint check (reactions is null or reactions between 0 and 10000000000),
  comments bigint check (comments is null or comments between 0 and 10000000000),
  shares bigint check (shares is null or shares between 0 and 10000000000),
  sort int not null default 100,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.pr_work enable row level security;
drop policy if exists pr_work_admin on public.pr_work;
create policy pr_work_admin on public.pr_work for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.pr_work from anon, authenticated;
grant select, insert, update, delete on public.pr_work to authenticated;

-- the four samples that were hard-coded in js/pr.js keep showing (same order)
insert into public.pr_work (kind, title_bn, title_en, image_url, posted_on, views, reactions, comments, shares, sort)
select * from (values
 ('graphic', $q$৩০ হাজার টাকায় ব্যবসা শুরু, এখন রপ্তানিই ২৮ কোটি টাকা$q$, $q$Started with ৳30,000 — now exporting ৳28 crore$q$, '/img/pr/post-nov11.jpg', date '2026-11-11', 137068, 537, 21, 127, 10),
 ('graphic', $q$আনারস, কলা ও পাটের সুতায় তৈরি পণ্য যাচ্ছে ৩৯ দেশে$q$, $q$Pineapple, banana and jute-fibre products now sold in 39 countries$q$, '/img/pr/post-nov14.jpg', date '2026-11-14', 87268, 604, 16, 132, 20),
 ('graphic', $q$১০ হাজার টাকায় শুরু, এখন মাসে আয় ২০ লাখ টাকা$q$, $q$Started with ৳10,000 — now earning ৳20 lakh a month$q$, '/img/pr/post-nov12.jpg', date '2026-11-12', 87771, 419, 12, 97, 30),
 ('graphic', $q$হাতে বানানো সুগন্ধি সাবান, যাচ্ছে নরসিংদী থেকে জাপানে$q$, $q$Handmade scented soap from Narsingdi goes to Japan$q$, '/img/pr/post-nov15.jpg', date '2026-11-15', 79870, 432, 18, 87, 40)
) as t(kind, title_bn, title_en, image_url, posted_on, views, reactions, comments, shares, sort)
where not exists (select 1 from public.pr_work);

-- public page data now carries the work samples
do $$ declare d text; begin
  select pg_get_functiondef('public.get_pr_public()'::regprocedure) into d;
  if position('''work''' in d) = 0 then
    if position('    ''campaign'', (select jsonb_build_object(' in d) = 0 then raise exception 'get_pr_public pattern not found'; end if;
    d := replace(d, '    ''campaign'', (select jsonb_build_object(',
      E'    ''work'', coalesce((select jsonb_agg(jsonb_build_object(''id'', w.id, ''kind'', w.kind, ''title_bn'', w.title_bn, ''title_en'', w.title_en, ''image_url'', w.image_url, ''link_url'', w.link_url, ''posted_on'', w.posted_on, ''views'', w.views, ''reactions'', w.reactions, ''comments'', w.comments, ''shares'', w.shares) order by w.sort, w.posted_on desc nulls last, w.created_at desc)\n        from (select * from public.pr_work where active and deleted_at is null order by sort, posted_on desc nulls last, created_at desc limit 24) w), ''[]''::jsonb),\n    ''campaign'', (select jsonb_build_object(');
    execute d;
  end if;
end $$;
