-- update-168: shorten the paused PR-packages newsletter (campaign fbcaf71a-...) on the owner's request, 24 Dec 2026.
-- Cuts ", প্রতি মাসে ২০ লাখ মানুষের সামনে তুলে ধরবে VOSB!" from the subject, the page <title>, the top heading (html) and the markdown heading.
-- Guards: campaign must be paused/draft and unlocked; exact phrase counts (subject 1, html 2, md 1); backup in newsletter_samples first.
do $$
declare
  cid uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  ph text := ', প্রতি মাসে ২০ লাখ মানুষের সামনে তুলে ধরবে VOSB!';
  c public.campaigns%rowtype;
  n_html int; n_md int; n_sub int;
begin
  select * into c from public.campaigns where id = cid for update;
  if c.status not in ('paused','draft') or c.locked_until is not null then
    raise exception 'campaign is not paused/idle (status %, locked %)', c.status, c.locked_until;
  end if;
  n_sub  := (length(c.subject)   - length(replace(c.subject,   ph, ''))) / length(ph);
  n_html := (length(c.body_html) - length(replace(c.body_html, ph, ''))) / length(ph);
  n_md   := (length(c.body_md)   - length(replace(c.body_md,   ph, ''))) / length(ph);
  if n_sub <> 1 or n_html <> 2 or n_md <> 1 then
    raise exception 'unexpected phrase counts: subject %, html %, md %', n_sub, n_html, n_md;
  end if;
  insert into public.newsletter_samples(name, subject, html, updated_at)
    values ('pr-packages-before-cut-2m-headline', c.subject, c.body_html, now());
  update public.campaigns set
    subject   = replace(subject, ph, ''),
    body_html = replace(body_html, ph, ''),
    body_md   = replace(body_md, ph, ''),
    updated_at = now()
  where id = cid;
end $$;
