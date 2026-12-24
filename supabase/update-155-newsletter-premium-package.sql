-- update-155: the PR-packages newsletter now also shows the Premium plan, and Pro's new "top story" (owner, 24 Dec 2026)
-- Same method as update-142/143: only the text of the ONE campaign row changes, so only people not yet sent get the new version.
-- People already sent keep the old mail; the old version is kept in private table newsletter_samples.
-- Facts come from the live plans (pr_plans): Pro 4,500 = 2 articles + 2 posts + 1 top story + 1 reel; Premium 12,000 = 4 articles, 4 posts, 2 reels,
-- 1 banner, 1 job promotion, 2 top stories, 1 funding listing, 30-day support; 3/6/12 months = 10/15/20% off.
-- "Bought separately" for Premium = 4 x 1,500 + 4 x 3,000 + 2 x 5,000 = 28,000 (same as the website card; banner / top story / job promotion have no price).
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns; h text; m text; pv text; n int; blk text; mdblk text;
  li constant text := '<li style="margin:0 0 7px">';
  card_open constant text := '<tr><td class="px" style="padding:0 30px 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf8f4;border:1px solid #eee8dc;border-left:4px solid #ff7522;border-radius:14px"><tr><td class="cd" style="padding:20px 22px 18px"><h3 style="font-family:''Hind Siliguri'',''Noto Sans Bengali'',''Segoe UI'',Arial,sans-serif;font-size:17.5px;line-height:1.45;margin:0 0 8px;color:#0b0b0b"><span style="display:inline-block;background:#ff7522;color:#ffffff;border-radius:999px;min-width:30px;height:30px;line-height:30px;text-align:center;font-size:15px;margin-right:10px;vertical-align:middle">';
  p_open constant text := '<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:#333333">';
  ul_open constant text := '<ul style="margin:0 0 14px;padding-left:20px;font-size:15px;line-height:1.65;color:#333333">';
  old_pre constant text := 'Basic ৳২,৭০০ ও Pro ৳৪,৫০০: আর্টিকেল, ফেসবুক পোস্ট ও রিলসে ধারাবাহিক প্রচার, ছোট থেকে বড় সব স্টার্টআপের জন্য।';
  new_pre constant text := 'Basic ৳২,৭০০, Pro ৳৪,৫০০ ও Premium ৳১২,০০০: আর্টিকেল, ফেসবুক পোস্ট, রিলস ও টপ স্টোরিতে ধারাবাহিক প্রচার, ছোট থেকে বড় সব স্টার্টআপের জন্য।';
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused): try again when it is paused', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now: try again in a few minutes'; end if;
  if c.body_html like '%Premium: ৳১২,০০০%' then raise exception 'already changed'; end if;

  insert into public.newsletter_samples (name, subject, html)
  values ('pr-packages-sent-before-premium', c.subject, c.body_html) on conflict (name) do nothing;

  h := c.body_html; m := c.body_md; pv := c.preview;
  -- every phrase must exist exactly the expected number of times
  n := (length(h) - length(replace(h, 'দুটি', ''))) / length('দুটি'); if n <> 2 then raise exception 'html: "দুটি" found % times', n; end if;
  n := (length(m) - length(replace(m, 'দুটি', ''))) / length('দুটি'); if n <> 2 then raise exception 'md: "দুটি" found % times', n; end if;
  n := (length(h) - length(replace(h, old_pre, ''))) / length(old_pre); if n <> 1 then raise exception 'html preview line found % times', n; end if;
  if pv <> old_pre then raise exception 'preview column is not the expected text'; end if;
  n := (length(h) - length(replace(h, li || '১টি রিলস</li>', ''))) / length(li || '১টি রিলস</li>'); if n <> 1 then raise exception 'html reel line found % times', n; end if;
  n := (length(m) - length(replace(m, E'- ১টি রিলস\n', ''))) / length(E'- ১টি রিলস\n'); if n <> 1 then raise exception 'md reel line found % times', n; end if;

  -- 1) "two packages" -> "three packages"
  h := replace(h, 'দুটি', 'তিনটি'); m := replace(m, 'দুটি', 'তিনটি');
  -- 2) preview line (html preheader + column)
  h := replace(h, old_pre, new_pre); pv := new_pre;
  -- 3) Pro: add the new top-story line after the reel line
  h := replace(h, li || '১টি রিলস</li>', li || '১টি রিলস</li>' || li || '১টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট</li>');
  m := replace(m, E'- ১টি রিলস\n', E'- ১টি রিলস\n- ১টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট\n');
  -- 4) renumber the last two sections (5 -> 6 first, then 4 -> 5)
  n := (length(h) - length(replace(h, '">৫</span>জেনে রাখা', ''))) / length('">৫</span>জেনে রাখা'); if n <> 1 then raise exception 'html section 5 found % times', n; end if;
  n := (length(h) - length(replace(h, '">৪</span>যেভাবে শুরু', ''))) / length('">৪</span>যেভাবে শুরু'); if n <> 1 then raise exception 'html section 4 found % times', n; end if;
  n := (length(m) - length(replace(m, '### ৫. জেনে', ''))) / length('### ৫. জেনে'); if n <> 1 then raise exception 'md section 5 found % times', n; end if;
  n := (length(m) - length(replace(m, '### ৪. যেভাবে শুরু', ''))) / length('### ৪. যেভাবে শুরু'); if n <> 1 then raise exception 'md section 4 found % times', n; end if;
  h := replace(h, '">৫</span>জেনে রাখা', '">৬</span>জেনে রাখা'); h := replace(h, '">৪</span>যেভাবে শুরু', '">৫</span>যেভাবে শুরু');
  m := replace(m, '### ৫. জেনে', '### ৬. জেনে'); m := replace(m, '### ৪. যেভাবে শুরু', '### ৫. যেভাবে শুরু');

  -- 5) the new Premium card + button, placed before "How to start"
  blk := card_open || '৪</span>Premium: ৳১২,০০০ প্রতি মাসে</h3>' || chr(10)
      || p_open || 'সর্বোচ্চ রিচ ও কভারেজের জন্য।</p>' || chr(10)
      || ul_open || li || '৪টি আর্টিকেল</li>' || li || '৪টি ফেসবুক গ্রাফিক পোস্ট</li>' || li || '২টি রিলস</li>' || li || '১টি ওয়েবসাইট ব্যানার বিজ্ঞাপন</li>'
      || li || '১টি নিয়োগ / চাকরির প্রচার</li>' || li || '২টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট</li>'
      || li || 'ফান্ডিংয়ের জন্য ১টি কোম্পানি লিস্টিং ফ্রি (সাধারণ মূল্য ৳১,০০০)</li>' || li || '৩০ দিন সাপোর্ট</li></ul>' || chr(10)
      || p_open || 'শুধু আর্টিকেল, পোস্ট ও রিলস আলাদা কিনলেই ৳২৮,০০০। প্যাকেজে মাত্র ৳১২,০০০, সাশ্রয় ৳১৬,০০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳৩২,৪০০। ৬ ও ১২ মাসে ছাড় ১৫% ও ২০% পর্যন্ত।</p>' || chr(10) || chr(10)
      || '</td></tr></table></td></tr><tr><td class="px" style="padding:2px 30px 18px"><p style="margin:26px 0 8px;text-align:center"><a style="display:inline-block;background:#ff7522;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 30px;border-radius:999px;font-size:16px;border-bottom:3px solid #e55f0f" href="https://www.voiceofstartup.bd/pr#subscribe/premium" target="_blank" rel="noopener noreferrer">Premium প্যাকেজ নিন »</a></p></td></tr>';
  -- insert in front of the "How to start" card (its row starts with card_open)
  n := (length(h) - length(replace(h, card_open || '৫</span>যেভাবে শুরু', ''))) / length(card_open || '৫</span>যেভাবে শুরু');
  if n <> 1 then raise exception 'How-to card start found % times', n; end if;
  h := replace(h, card_open || '৫</span>যেভাবে শুরু', blk || card_open || '৫</span>যেভাবে শুরু');
  mdblk := E'### ৪. Premium: ৳১২,০০০ প্রতি মাসে\n\nসর্বোচ্চ রিচ ও কভারেজের জন্য।\n- ৪টি আর্টিকেল\n- ৪টি ফেসবুক গ্রাফিক পোস্ট\n- ২টি রিলস\n- ১টি ওয়েবসাইট ব্যানার বিজ্ঞাপন\n- ১টি নিয়োগ / চাকরির প্রচার\n- ২টি টপ স্টোরি / হোমপেজ প্লেসমেন্ট\n- ফান্ডিংয়ের জন্য ১টি কোম্পানি লিস্টিং ফ্রি (সাধারণ মূল্য ৳১,০০০)\n- ৩০ দিন সাপোর্ট\n\n'
        || E'শুধু আর্টিকেল, পোস্ট ও রিলস আলাদা কিনলেই ৳২৮,০০০। প্যাকেজে মাত্র ৳১২,০০০, সাশ্রয় ৳১৬,০০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳৩২,৪০০। ৬ ও ১২ মাসে ছাড় ১৫% ও ২০% পর্যন্ত।\n\n[Premium প্যাকেজ নিন »](https://www.voiceofstartup.bd/pr#subscribe/premium)\n\n';
  m := replace(m, '### ৫. যেভাবে শুরু', mdblk || '### ৫. যেভাবে শুরু');

  if h not like '%Premium: ৳১২,০০০%' or m not like '%Premium: ৳১২,০০০%' or h like '%দুটি%' or m like '%দুটি%' then raise exception 'final check failed'; end if;
  update public.campaigns set body_md = m, body_html = h, preview = pv, updated_at = now() where id = cid;
end $do$;
