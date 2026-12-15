-- update-106: professional English text for the competition e-mails (owner request 16 Dec 2026).
-- Competition notices used to be mailed as the bare bell line ("Your marks were updated: Test", empty body).
-- Now each known event gets a written subject + message; owner-written updates and stage messages are wrapped
-- with a greeting and sign-off. E-mails are English only (the Bangla text stays on the site and in the bell).

create or replace function public._mail_comp_compose(p_title text, p_body text, p_nm text)
returns table(se text, be text)
language plpgsql immutable set search_path = public as $f$
declare t text := btrim(coalesce(p_title, '')); i int := position(': ' in t); ev text; st text; k text; d record;
  nm text := coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there'); bo text := btrim(coalesce(p_body, ''));
  intro text; sg text := E'\n\nWarm regards,\nVoice of Startup Bangladesh Competition team';
begin
  if i > 0 then ev := left(t, i - 1); st := btrim(substr(t, i + 2)); else ev := t; st := ''; end if;
  k := lower(btrim(ev));
  if k = 'winner perk delivered' then
    se := 'Winner perk delivered: ' || st;
    be := 'Hello ' || nm || E',\n\nYour winner perk (' || st || ') has been delivered' || case when bo <> '' then ' to ' || bo else '' end || E'. Open My competition to see the details.' || sg;
    return next; return;
  end if;
  select * into d from (values
    ($q$application received$q$, $q$Application received: {s}$q$, $q$Thank you for applying. We have received the application for {s}. Our team will review it, and we will update you here and in My competition.$q$, null, null),
    ($q$approved — you are in the competition!$q$, $q$Application approved: {s}$q$, $q$Congratulations! The application for {s} has been approved, and you are now in the competition.

Open My competition to see the next steps.$q$, $q$Note from our team$q$, null),
    ($q$application approved — you are in the preliminary round$q$, $q$Application approved: {s}$q$, $q$Congratulations! The application for {s} has been approved, and you are now in the preliminary round. Our team will announce the startups selected for the final round.

Open My competition to follow every step.$q$, $q$Note from our team$q$, null),
    ($q$you are on the waiting list$q$, $q$Waiting list: {s}$q$, $q$Thank you for applying. {s} is on the waiting list for now. If a place opens, we will tell you right away.$q$, $q$Note from our team$q$, null),
    ($q$application not approved$q$, $q$Update on your application: {s}$q$, $q$Thank you for applying. After review, we are not able to approve the application for {s}.$q$, $q$Reason$q$, null),
    ($q$changes needed on your application$q$, $q$Changes needed: {s}$q$, $q$Thank you for applying. Before we can approve the application for {s}, please make the changes described below and send it again from My competition.$q$, $q$What to change$q$, null),
    ($q$your application is under review$q$, $q$Application under review: {s}$q$, $q$Our team has started reviewing the application for {s}. We will update you as soon as there is a decision.$q$, $q$Note from our team$q$, null),
    ($q$application updated$q$, $q$Application updated: {s}$q$, $q$There is an update on the application for {s}. Open My competition to see the details.$q$, $q$Note from our team$q$, null),
    ($q$payment confirmed$q$, $q$Payment confirmed: {s}$q$, $q$Thank you. Your entry-fee payment for {s} is confirmed.$q$, $q$Note from our team$q$, null),
    ($q$entry fee waived$q$, $q$Entry fee waived: {s}$q$, $q$Good news. The entry fee for {s} has been waived, so there is nothing to pay.$q$, $q$Note from our team$q$, null),
    ($q$payment not accepted$q$, $q$Payment could not be accepted: {s}$q$, $q$We could not accept the entry-fee payment for {s}. Please check the reason below and send the correct payment details again from My competition.$q$, $q$Reason$q$, null),
    ($q$your marks were updated$q$, $q$Your marks were updated: {s}$q$, $q$The judges' marks for {s} have been updated. You can see the full score sheet in My competition.$q$, $q$Your score$q$, null),
    ($q$pitch scheduled$q$, $q$Pitch scheduled: {s}$q$, $q$The pitch for {s} has been scheduled. Please note the time below and be ready a few minutes early.$q$, $q$Pitch time$q$, null),
    ($q$results are out — you are a finalist$q$, $q$Results are out: {s} is a finalist$q$, $q$Well done! {s} is a finalist in the competition. Your finalist certificate is ready in My competition.$q$, null, null),
    ($q$results are out$q$, $q$Results are out: {s}$q$, $q$The competition results are out. Thank you for taking part with {s}. Your participation certificate is ready in My competition.$q$, null, null),
    ($q$🏆 you won$q$, $q$You won: {s}$q$, $q$Congratulations! {s} is a winner of the competition. Your winner certificate is ready in My competition.$q$, null, null),
    ($q$selected for the final round 🎉$q$, $q$Selected for the final round: {s}$q$, $q$Congratulations! {s} has been selected for the final round. Public voting and the pitch come next.$q$, $q$Note from our team$q$, $q$Congratulations! Your startup is in the final round$q$),
    ($q$preliminary result$q$, $q$Preliminary result: {s}$q$, $q$Thank you for taking part with {s}. You were not selected for the final round this time, but you will still receive a verified participation certificate.$q$, $q$Note from our team$q$, $q$Thank you for joining$q$)
  ) v(key, subj, intro, lab, skip) where v.key = k;
  if found and st <> '' then
    se := replace(d.subj, '{s}', st);
    be := 'Hello ' || nm || E',\n\n' || replace(d.intro, '{s}', st)
       || case when d.lab is not null and bo <> '' and (d.skip is null or left(bo, length(d.skip)) <> d.skip) then E'\n\n' || d.lab || E':\n' || bo else '' end || sg;
  else   -- owner-written update, stage message or anything new: keep the owner's words, add greeting and sign-off
    se := t;
    be := 'Hello ' || nm || E',\n\n' || case when bo <> '' then bo else t end || sg;
  end if;
  return next;
end $f$;
revoke all on function public._mail_comp_compose(text, text, text) from public, anon, authenticated;

-- the enqueue trigger now composes competition e-mails too
create or replace function public.trg_comp_mail_enqueue()
returns trigger language plpgsql security definer set search_path = public, auth as $function$
declare em text; confirmed timestamptz; cat text; k text; st text := 'queued';
  o public.mail_overrides; nm text; se text; sb text; be text; bb text; bid uuid; c record; c2 record;
begin
  begin
    if new.for_admin or new.user_id is null then return null; end if;
    if new.kind in ('comp_stage', 'comp_update') then k := 'comp';
    elsif new.kind in ('sub_notice', 'pr_order') then k := 'sub';
    elsif new.kind = 'site_update' then k := 'update';
    else
      cat := public._user_mail_cat(new.kind);
      if cat is null then return null; end if;
      k := case cat when 'welcome' then 'welcome' when 'orders' then 'order' else 'company' end;
    end if;
    if coalesce(new.data ->> 'email', 'true') = 'false' or coalesce(current_setting('app.comp_mail_off', true), '') = '1' then return null; end if;
    if k = 'sub' then if not public._sub_mail_on() then return null; end if;
    elsif k = 'comp' then if not public._comp_mail_on() then return null; end if;
    elsif k <> 'update' then if not public._user_mail_on(cat) then return null; end if; end if;
    select lower(email), email_confirmed_at into em, confirmed from auth.users where id = new.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return null; end if;
    if exists (select 1 from public.profiles where id = new.user_id and disabled_at is not null) then return null; end if;
    if k = 'update' and confirmed is null then return null; end if;
    se := new.title_en; sb := new.title_bn; be := new.body_en; bb := new.body_bn;
    if k = 'comp' then
      select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = new.user_id;
      select * into c2 from public._mail_comp_compose(new.title_en, new.body_en, nm);
      se := c2.se; sb := c2.se; be := c2.be; bb := c2.be;
    end if;
    if k not in ('comp', 'update') then
      select * into o from public.mail_overrides where kind = new.kind;
      if found and not o.enabled then return null; end if;
      select nullif(split_part(btrim(coalesce(full_name, '')), ' ', 1), '') into nm from public.profiles where id = new.user_id;
      select * into c from public._mail_compose(new.kind, nm, new.title_en, new.title_bn, new.body_en, new.body_bn, o.subject_en, o.subject_bn, o.body_en, o.body_bn);
      se := c.se; sb := c.sb; be := c.be; bb := c.bb;
    end if;
    if k = 'welcome' then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = 'welcome') then return null; end if;
      if confirmed is null then st := 'waiting'; end if;
    elsif k in ('order', 'company', 'update') then
      if exists (select 1 from public.comp_mail_outbox where user_id = new.user_id and kind = k and subject_en is not distinct from se and body_en is not distinct from be and created_at > now() - interval '10 minutes') then return null; end if;
    end if;
    begin bid := nullif(new.data ->> 'broadcast', '')::uuid; exception when others then bid := null; end;
    insert into public.comp_mail_outbox (notification_id, user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, broadcast_id)
    values (new.id, new.user_id, em, se, sb, be, bb, new.link, k, st, new.kind, bid);
  exception when others then
    null;
  end;
  return null;
end $function$;
