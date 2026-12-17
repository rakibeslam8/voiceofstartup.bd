-- update-130: private store for sample newsletters (owner previews). No browser access at all: RLS on, no policies, no grants.
create table if not exists public.newsletter_samples (
  name text primary key,
  subject text not null,
  html text not null,
  updated_at timestamptz not null default now()
);
alter table public.newsletter_samples enable row level security;
revoke all on public.newsletter_samples from public, anon, authenticated;
