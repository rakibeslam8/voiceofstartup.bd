-- update-156: Pro plan now also includes "1 company listing for funding" (owner added it as a plan item, 24 Dec 2026).
-- The PR-packages newsletter (paused, only people not yet sent get the change) gets the same line in the Pro list, after the top-story line.
-- Same method and guards as update-155. Old version kept in newsletter_samples ('pr-packages-sent-before-pro-listing').
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns; h text; m text; n int;
  li constant text := '<li style="margin:0 0 7px">';
  old_h constant text := '<li style="margin:0 0 7px">১টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট</li>';
  old_m constant text := E'- ১টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট\n';
  line constant text := 'ফান্ডিংয়ের জন্য ১টি কোম্পানি লিস্টিং ফ্রি (সাধারণ মূল্য ৳১,০০০)';
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused): try again when it is paused', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now: try again in a few minutes'; end if;
  h := c.body_html; m := c.body_md;
  n := (length(h) - length(replace(h, old_h, ''))) / length(old_h); if n <> 1 then raise exception 'html top-story line found % times', n; end if;
  n := (length(m) - length(replace(m, old_m, ''))) / length(old_m); if n <> 1 then raise exception 'md top-story line found % times', n; end if;
  insert into public.newsletter_samples (name, subject, html) values ('pr-packages-sent-before-pro-listing', c.subject, c.body_html) on conflict (name) do nothing;
  h := replace(h, old_h, old_h || li || line || '</li>');
  m := replace(m, old_m, old_m || '- ' || line || E'\n');
  update public.campaigns set body_md = m, body_html = h, updated_at = now() where id = cid;
end $do$;
