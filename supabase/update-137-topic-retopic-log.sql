-- update-137: log table for the topic re-check (news-retopic edge function).
-- Every proposed or applied topic change of a published story is written here (old topic, new topic, why), so any change can be undone.
-- Private: RLS on, no policies, no browser grants. Only the service role (edge function) and the owner's SQL can use it.
create table if not exists public.topic_retopic_log (
  id bigserial primary key,
  post_id uuid not null,
  old_category text not null,
  new_category text not null,
  fit text,
  why text,
  title text,
  applied boolean not null default false,
  run_at timestamptz not null default now(),
  applied_at timestamptz
);
alter table public.topic_retopic_log enable row level security;
revoke all on public.topic_retopic_log from public, anon, authenticated;
revoke all on sequence public.topic_retopic_log_id_seq from public, anon, authenticated;
create index if not exists topic_retopic_log_post_idx on public.topic_retopic_log (post_id);
