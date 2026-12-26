-- update-217: the e-paper opens at once. The daily file job saves the FINISHED page layout of each issue (per language),
-- so a reader's phone/tablet no longer has to measure and lay out 8 newspaper pages itself (that took 2-9 seconds and froze the screen).
-- Not a storage change: the layout (about 120 KB, 45 KB compressed) lives in a small database table, read through one rate-limited RPC.
-- If there is no layout (or it is out of date) the reader falls back to making the pages itself, exactly as before.

create table if not exists public.epaper_layouts (
  edition_date date not null,
  lang text not null check (lang in ('bn', 'en')),
  payload jsonb not null,
  made_at timestamptz not null default now(),
  primary key (edition_date, lang)
);
alter table public.epaper_layouts enable row level security;
revoke all on public.epaper_layouts from public, anon, authenticated;   -- no policies: only the two functions below touch it

-- written only by the file job (edge function epaper-upload, secret header checked against the vault); closed to browser roles
create or replace function public._epaper_layout_save(p_date date, p_lang text, p_payload jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_lang not in ('bn', 'en') then raise exception 'bad language'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' or jsonb_typeof(p_payload -> 'p') <> 'array'
     or jsonb_array_length(p_payload -> 'p') not between 1 and 8 or jsonb_typeof(p_payload -> 's') <> 'string' or jsonb_typeof(p_payload -> 'k') <> 'string'
     or jsonb_typeof(p_payload -> 'c') <> 'object' then raise exception 'bad layout'; end if;
  if length(p_payload::text) > 1500000 then raise exception 'layout too large'; end if;
  if not exists (select 1 from public.epaper_editions where edition_date = p_date) then raise exception 'no such issue'; end if;
  insert into public.epaper_layouts(edition_date, lang, payload, made_at) values (p_date, p_lang, p_payload, now())
    on conflict (edition_date, lang) do update set payload = excluded.payload, made_at = now();
  delete from public.epaper_layouts where edition_date < (now() at time zone 'Asia/Dhaka')::date - 40;
end $$;
revoke all on function public._epaper_layout_save(date, text, jsonb) from public, anon, authenticated;

-- read by the reader. Same rules as epaper_bodies (live issue, free for 30 days, rate limit). The layout is handed out only while the
-- issue's files are "fresh" (pdf_at / pdf_en_at is set again by the job after every edit, ad or summary change; it is nulled by those changes).
create or replace function public.epaper_layout(p_date date default null, p_lang text default 'bn')
returns jsonb language plpgsql security definer set search_path = public as $$
declare e record; today date := (now() at time zone 'Asia/Dhaka')::date; d date := p_date; en boolean := p_lang = 'en'; out jsonb;
begin
  if not public.rl_hit('epaper_layout', 120, 60) then raise exception 'Too many requests. Please try again in a minute.' using errcode = '54000'; end if;
  if d is null then select max(edition_date) into d from public.epaper_editions where status = 'live' and edition_date <= today; end if;
  if d is null then return null; end if;
  select * into e from public.epaper_editions where edition_date = d and status = 'live' and edition_date <= today;
  if not found then return null; end if;
  if e.edition_date < today - 30 and auth.uid() is null then return null; end if;
  if (case when en then e.pdf_en_at else e.pdf_at end) is null then return null; end if;
  select l.payload into out from public.epaper_layouts l where l.edition_date = d and l.lang = (case when en then 'en' else 'bn' end);
  return out;
end $$;
revoke all on function public.epaper_layout(date, text) from public;
grant execute on function public.epaper_layout(date, text) to anon, authenticated;
