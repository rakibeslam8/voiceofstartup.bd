-- update-142: new package prices in the PR-packages newsletter, for the people who have NOT been sent it yet (23 Dec 2026)
-- The owner changed the live plans on 23 Dec (Basic 1,500 -> 2,700; Pro 2,700 -> 4,500 per month). The newsletter campaign was already
-- sending (paused at the daily limit, 600 of 2,815 sent). The sender reads the campaign row for every batch, so changing the row changes the
-- mail only for people not yet sent. People already sent keep the old mail in their inbox; the old version is kept in newsletter_samples.
-- "Bought separately" stays Basic 4,500 / Pro 14,000 (article 1,500 + post 3,000 + reel 5,000 services did not change).
-- New numbers: Basic saves 1,800 (40%), 3 months = 2,700 x 3 - 10% = 7,290. Pro saves 9,500 (68%), 3 months = 4,500 x 3 - 10% = 12,150.
-- No subscriber data is touched or written here.
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns;
  h text; m text; sj text; pv text;
  pairs text[][] := array[
    array['Pro: ৳২,৭০০ প্রতি মাসে', 'Pro: ৳৪,৫০০ প্রতি মাসে'],
    array['প্যাকেজে মাত্র ৳২,৭০০, সাশ্রয় ৳১১,৩০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳৭,২৯০।', 'প্যাকেজে মাত্র ৳৪,৫০০, সাশ্রয় ৳৯,৫০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳১২,১৫০।'],
    array['Basic: ৳১,৫০০ প্রতি মাসে', 'Basic: ৳২,৭০০ প্রতি মাসে'],
    array['প্যাকেজে মাত্র ৳১,৫০০, সাশ্রয় ৳৩,০০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳৪,০৫০।', 'প্যাকেজে মাত্র ৳২,৭০০, সাশ্রয় ৳১,৮০০। একসাথে ৩ মাসের টাকা দিলে আরও ১০% ছাড়: ৩ মাসে ৳৭,২৯০।']
  ];
  i int;
  function_count int;
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused): try again when it is paused', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now: try again in a few minutes'; end if;
  if c.body_html not like '%২,৭০০ প্রতি মাসে%' or c.subject not like '%১,৫০০ টাকা%' then raise exception 'campaign text is not the expected old version (already changed?)'; end if;

  -- keep the old version (what the first 600 people got)
  insert into public.newsletter_samples (name, subject, html)
  values ('pr-packages-sent-old-prices-1500-2700', c.subject, c.body_html)
  on conflict (name) do nothing;

  h := c.body_html; m := c.body_md; sj := c.subject; pv := c.preview;
  for i in 1 .. array_length(pairs, 1) loop
    function_count := (length(h) - length(replace(h, pairs[i][1], ''))) / length(pairs[i][1]);
    if function_count <> 1 then raise exception 'html: % found % times: %', 'phrase ' || i, function_count, pairs[i][1]; end if;
    function_count := (length(m) - length(replace(m, pairs[i][1], ''))) / length(pairs[i][1]);
    if function_count <> 1 then raise exception 'markdown: % found % times: %', 'phrase ' || i, function_count, pairs[i][1]; end if;
    h := replace(h, pairs[i][1], pairs[i][2]);
    m := replace(m, pairs[i][1], pairs[i][2]);
  end loop;

  -- preview line (also inside the HTML as the hidden preheader) and the subject (also in the HTML title)
  if (length(h) - length(replace(h, 'Basic ৳১,৫০০ ও Pro ৳২,৭০০', ''))) / length('Basic ৳১,৫০০ ও Pro ৳২,৭০০') <> 1 then raise exception 'preheader not found once'; end if;
  h := replace(h, 'Basic ৳১,৫০০ ও Pro ৳২,৭০০', 'Basic ৳২,৭০০ ও Pro ৳৪,৫০০');
  pv := replace(pv, 'Basic ৳১,৫০০ ও Pro ৳২,৭০০', 'Basic ৳২,৭০০ ও Pro ৳৪,৫০০');
  if (length(h) - length(replace(h, 'মাসিক ১,৫০০ টাকা থেকে শুরু', ''))) / length('মাসিক ১,৫০০ টাকা থেকে শুরু') > 1 then raise exception 'subject text found more than once in html'; end if;
  h := replace(h, 'মাসিক ১,৫০০ টাকা থেকে শুরু', 'মাসিক ২,৭০০ টাকা থেকে শুরু');
  sj := replace(sj, 'মাসিক ১,৫০০ টাকা থেকে শুরু', 'মাসিক ২,৭০০ টাকা থেকে শুরু');
  if sj = c.subject or pv = c.preview then raise exception 'subject or preview did not change'; end if;

  -- nothing of the old package prices may be left
  if h ~ '১,৫০০|৩,০০০|৪,০৫০|১১,৩০০' or m ~ '১,৫০০|৩,০০০|৪,০৫০|১১,৩০০' or sj ~ '১,৫০০' or pv ~ '১,৫০০' then raise exception 'an old price is still in the text'; end if;

  -- only the text changes: status, counts and the list of people already sent stay exactly as they are
  update public.campaigns set subject = sj, preview = pv, body_md = m, body_html = h, updated_at = now() where id = cid;
end $do$;
