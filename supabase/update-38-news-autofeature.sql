-- Auto-publish: every 5th automatically published article (that has a cover picture) is marked as the homepage top story (posts.featured).
-- auto_feat_n = how many top stories auto-publish has already set; due = floor((published_so_far + 1) / 5).
-- (Applied live as migration "news_autofeature".)
alter table public.news_run add column if not exists auto_feat_n integer not null default 0;
update public.news_run set auto_feat_n = floor((select count(*) from public.news_inbox where auto_post_id is not null) / 5.0)::int where id = 1;
