-- update-163: the PR-packages newsletter (paused; only people not yet sent get the change) uses the same
-- wording as the plan cards now do for the free listing: "১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং"
-- (the owner removed "(normal price ৳1,000)" from the plan perk). Pro and Premium lists, html + md.
-- Same method/guards as update-155/156. Old version kept in newsletter_samples ('pr-packages-sent-before-listing-wording').
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns; n int;
  o constant text := 'ফান্ডিংয়ের জন্য ১টি কোম্পানি লিস্টিং ফ্রি (সাধারণ মূল্য ৳১,০০০)';
  w constant text := '১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং';
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused)', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now'; end if;
  n := (length(c.body_html) - length(replace(c.body_html, o, ''))) / length(o);
  if n = 0 then return; end if;                       -- already patched
  if n <> 2 then raise exception 'html listing line found % times', n; end if;
  n := (length(c.body_md) - length(replace(c.body_md, o, ''))) / length(o);
  if n <> 2 then raise exception 'md listing line found % times', n; end if;
  insert into public.newsletter_samples (name, subject, html) values ('pr-packages-sent-before-listing-wording', c.subject, c.body_html) on conflict (name) do nothing;
  update public.campaigns set body_html = replace(body_html, o, w), body_md = replace(body_md, o, w), updated_at = now() where id = cid;
end $do$;
