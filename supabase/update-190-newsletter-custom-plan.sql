-- update-190: the PR-packages newsletter (paused; only people not yet sent get the change) now also presents the new Custom plan.
-- New card "৫. Custom plan" after Premium (button -> /pr#custom); "How to start" becomes 6 and "Good to know" 7. No price is promised in the mail (the owner prices each custom plan).
-- Same method and guards as update-155/156. Old version kept in newsletter_samples ('pr-packages-sent-before-custom-plan').
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns; h text; m text; n int; idx int; q int; st int; pre text;
  mk constant text := '<tr><td class="px" style="padding:0 30px 14px">';
  a5h constant text := '>৫</span>যেভাবে শুরু করবেন</h3>';
  a6h constant text := '>৬</span>জেনে রাখা ভালো</h3>';
  a5m constant text := '### ৫. যেভাবে শুরু করবেন';
  a6m constant text := '### ৬. জেনে রাখা ভালো';
  ff constant text := '''Hind Siliguri'',''Noto Sans Bengali'',''Segoe UI'',Arial,sans-serif';
  li constant text := '<li style="margin:0 0 7px">';
  card text; md_card text;
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused): try again when it is paused', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now: try again in a few minutes'; end if;
  h := c.body_html; m := c.body_md;
  n := (length(h) - length(replace(h, a5h, ''))) / length(a5h); if n <> 1 then raise exception 'html step-5 heading found % times', n; end if;
  n := (length(h) - length(replace(h, a6h, ''))) / length(a6h); if n <> 1 then raise exception 'html step-6 heading found % times', n; end if;
  n := (length(m) - length(replace(m, a5m, ''))) / length(a5m); if n <> 1 then raise exception 'md step-5 heading found % times', n; end if;
  n := (length(m) - length(replace(m, a6m, ''))) / length(a6m); if n <> 1 then raise exception 'md step-6 heading found % times', n; end if;
  if position('pr#custom"' in h) > 0 then raise exception 'custom card already there'; end if;
  insert into public.newsletter_samples (name, subject, html) values ('pr-packages-sent-before-custom-plan', c.subject, c.body_html) on conflict (name) do nothing;

  -- HTML: find the start of the "How to start" card, put the new card (and its button row) in front of it
  idx := position(a5h in h);
  pre := left(h, idx);
  q := position(reverse(mk) in reverse(pre));
  if q = 0 then raise exception 'card start not found'; end if;
  st := length(pre) - q - length(mk) + 2;
  card := mk || '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf8f4;border:1px solid #eee8dc;border-left:4px solid #ff7522;border-radius:14px"><tr><td class="cd" style="padding:20px 22px 18px">'
    || '<h3 style="font-family:' || ff || ';font-size:17.5px;line-height:1.45;margin:0 0 8px;color:#0b0b0b"><span style="display:inline-block;background:#ff7522;color:#ffffff;border-radius:999px;min-width:30px;height:30px;line-height:30px;text-align:center;font-size:15px;margin-right:10px;vertical-align:middle">৫</span>Custom plan: নিজের মতো করে সাজান</h3>' || E'\n'
    || '<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#333333">উপরের প্যাকেজগুলো পছন্দ না হলে নিজের মাসিক প্ল্যান নিজেই বানিয়ে নিন।</p>' || E'\n'
    || '<ul style="margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.65;color:#333333">'
    || li || 'আমাদের যেকোনো সেবা বেছে নিন এবং প্রতি মাসে কয়টি লাগবে ঠিক করুন।</li>'
    || li || 'অনুরোধ পাঠাতে কোনো টাকা লাগে না।</li>'
    || li || 'আপনার বাছাইয়ের জন্য মাসিক দাম ঠিক করে আমাদের টিম ই-মেইল ও নোটিফিকেশনে জানিয়ে দেবে, সঙ্গে পেমেন্টের লিংক।</li>'
    || li || '১, ৩, ৬ বা ১২ মাস বেছে নিয়ে পেমেন্ট করুন; বেশি মাসে ছাড় আছে।</li>'
    || li || 'অন্য প্যাকেজের মতোই আসল ক্যালেন্ডারে প্রকাশের তারিখ বেছে নিতে পারবেন।</li></ul>' || E'\n'
    || '</td></tr></table></td></tr>'
    || '<tr><td class="px" style="padding:2px 30px 18px"><p style="margin:26px 0 8px;text-align:center"><a style="display:inline-block;background:#ff7522;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 30px;border-radius:999px;font-size:16px;border-bottom:3px solid #e55f0f" href="https://www.voiceofstartup.bd/pr#custom" target="_blank" rel="noopener noreferrer">Custom plan বানান »</a></p></td></tr>';
  h := left(h, st - 1) || card || substring(h from st);
  h := replace(h, a6h, '>৭</span>জেনে রাখা ভালো</h3>');
  h := replace(h, a5h, '>৬</span>যেভাবে শুরু করবেন</h3>');

  -- markdown
  md_card := E'### ৫. Custom plan: নিজের মতো করে সাজান\n\nউপরের প্যাকেজগুলো পছন্দ না হলে নিজের মাসিক প্ল্যান নিজেই বানিয়ে নিন।\n'
    || E'- আমাদের যেকোনো সেবা বেছে নিন এবং প্রতি মাসে কয়টি লাগবে ঠিক করুন।\n'
    || E'- অনুরোধ পাঠাতে কোনো টাকা লাগে না।\n'
    || E'- আপনার বাছাইয়ের জন্য মাসিক দাম ঠিক করে আমাদের টিম ই-মেইল ও নোটিফিকেশনে জানিয়ে দেবে, সঙ্গে পেমেন্টের লিংক।\n'
    || E'- ১, ৩, ৬ বা ১২ মাস বেছে নিয়ে পেমেন্ট করুন; বেশি মাসে ছাড় আছে।\n'
    || E'- অন্য প্যাকেজের মতোই আসল ক্যালেন্ডারে প্রকাশের তারিখ বেছে নিতে পারবেন।\n\n'
    || E'[Custom plan বানান »](https://www.voiceofstartup.bd/pr#custom)\n\n';
  m := replace(m, a6m, '### ৭. জেনে রাখা ভালো');
  m := replace(m, a5m, md_card || '### ৬. যেভাবে শুরু করবেন');

  update public.campaigns set body_md = m, body_html = h, updated_at = now() where id = cid;
end $do$;
