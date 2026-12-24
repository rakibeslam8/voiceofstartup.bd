-- update-164: one more line under the monthly-plans intro on /pr (owner, 24 Dec 2026):
--   "... সারা বাংলাদেশ থেকে প্রতি মাসে ১,০০০ স্টার্টআপ বা ব্যবসাকে আমরা এই সুযোগ দেব।"
-- Same line in the paused PR-packages newsletter (only people not yet sent get the change).
-- No seat counter: only real numbers are shown to visitors.
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  line_bn constant text := 'সারা বাংলাদেশ থেকে প্রতি মাসে ১,০০০ স্টার্টআপ বা ব্যবসাকে আমরা এই সুযোগ দেব।';
  line_en constant text := 'Every month we will offer this opportunity to 1,000 startups and businesses across Bangladesh.';
  v jsonb; c public.campaigns; n int;
  anchor constant text := 'আর্টিকেল, ফেসবুক পোস্ট ও রিলসে ধারাবাহিক প্রচার।';
begin
  -- 1) site setting
  select value into v from public.site_settings where key = 'pr_subs' for update;
  if v is null then raise exception 'pr_subs not found'; end if;
  if position(line_bn in coalesce(v ->> 'intro_bn', '')) = 0 then
    v := jsonb_set(v, '{intro_bn}', to_jsonb(rtrim(coalesce(v ->> 'intro_bn', '')) || ' ' || line_bn));
    v := jsonb_set(v, '{intro_en}', to_jsonb(rtrim(coalesce(v ->> 'intro_en', '')) || ' ' || line_en));
    update public.site_settings set value = v where key = 'pr_subs';
  end if;
  -- 2) newsletter (paused), guarded
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if position(line_bn in c.body_html) > 0 then return; end if;   -- already done
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused)', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now'; end if;
  n := (length(c.body_html) - length(replace(c.body_html, anchor, ''))) / length(anchor); if n <> 1 then raise exception 'html anchor found % times', n; end if;
  n := (length(c.body_md) - length(replace(c.body_md, anchor, ''))) / length(anchor); if n <> 1 then raise exception 'md anchor found % times', n; end if;
  insert into public.newsletter_samples (name, subject, html) values ('pr-packages-sent-before-1000-line', c.subject, c.body_html) on conflict (name) do nothing;
  update public.campaigns set body_html = replace(body_html, anchor, anchor || ' ' || line_bn), body_md = replace(body_md, anchor, anchor || ' ' || line_bn), updated_at = now() where id = cid;
end $do$;
