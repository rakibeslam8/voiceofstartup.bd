-- update-143: new subject line and a new text on the last button of the PR-packages newsletter (owner, 23 Dec 2026)
-- Same method as update-142: only the campaign row's text changes, so only people not yet sent get the new version.
--   subject -> "আপনার ব্যবসা নিয়ে নিয়মিত আর্টিকেল, ফেসবুক পোস্ট ও রিলস প্রকাশ করুন, প্রতি মাসে ২০ লাখ মানুষের সামনে তুলে ধরবে VOSB!"
--   last button "সব সেবা একসাথে দেখুন »" -> "অন্যান্য সেবাগুলো দেখুন »" (link to /pr stays the same)
-- Status, counts and the list of people already sent are not touched.
do $do$
declare
  cid constant uuid := 'fbcaf71a-ada4-4dd0-98bd-5f3736c3afa0';
  c public.campaigns; h text; m text; sj text;
  new_subject constant text := 'আপনার ব্যবসা নিয়ে নিয়মিত আর্টিকেল, ফেসবুক পোস্ট ও রিলস প্রকাশ করুন, প্রতি মাসে ২০ লাখ মানুষের সামনে তুলে ধরবে VOSB!';
  n int;
begin
  select * into c from public.campaigns where id = cid for update;
  if c.id is null then raise exception 'campaign not found'; end if;
  if c.status not in ('paused', 'draft') then raise exception 'campaign is % (not paused): try again when it is paused', c.status; end if;
  if c.locked_until is not null and c.locked_until > now() then raise exception 'a batch is running right now: try again in a few minutes'; end if;
  if c.subject = new_subject then raise exception 'already changed'; end if;

  h := c.body_html; m := c.body_md;
  -- subject also sits once in the HTML (title)
  n := (length(h) - length(replace(h, c.subject, ''))) / length(c.subject);
  if n > 1 then raise exception 'subject found % times in html', n; end if;
  h := replace(h, c.subject, new_subject);
  sj := new_subject;
  -- button text: once in the HTML, once in the markdown (written there with a stray space after the bracket)
  n := (length(h) - length(replace(h, 'সব সেবা একসাথে দেখুন »', ''))) / length('সব সেবা একসাথে দেখুন »');
  if n <> 1 then raise exception 'button text found % times in html', n; end if;
  h := replace(h, 'সব সেবা একসাথে দেখুন »', 'অন্যান্য সেবাগুলো দেখুন »');
  n := (length(m) - length(replace(m, '[ সব সেবা একসাথে দেখুন »]', ''))) / length('[ সব সেবা একসাথে দেখুন »]');
  if n <> 1 then raise exception 'button text found % times in markdown', n; end if;
  m := replace(m, '[ সব সেবা একসাথে দেখুন »]', '[অন্যান্য সেবাগুলো দেখুন »]');
  if h like '%সব সেবা একসাথে%' or m like '%সব সেবা একসাথে%' then raise exception 'old button text still there'; end if;

  update public.campaigns set subject = sj, body_md = m, body_html = h, updated_at = now() where id = cid;
end $do$;
