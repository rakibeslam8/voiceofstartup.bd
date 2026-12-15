-- update-107: situation-specific e-mails for PR order status changes + "Congratulations!" for company published / valuation approved
-- (owner request 16 Dec 2026: different situations need different, well-written e-mails).

create or replace function public._mail_pr_status(p_title text, p_body text, p_nm text)
returns table(se text, be text)
language plpgsql immutable set search_path = public as $f$
declare t text := btrim(coalesce(p_title, '')); bo text := btrim(coalesce(p_body, ''));
  ordno text := substring(t from '((?:PR|SUB)-[0-9]+-[0-9]+)'); stt text := lower(btrim(coalesce(substring(t from ':\s*([^:]+)$'), '')));
  subj text; intro text; lab text; sg text := E'\n\nWarm regards,\nVoice of Startup Bangladesh team';
begin
  if ordno is null then return; end if;
  if lower(t) like 'publish date changed%' then
    subj := 'Publish date changed: ' || ordno; intro := 'The publish date of your order ' || ordno || ' has changed. Please see the new date below.'; lab := 'What changed';
  elsif stt = 'confirmed' then
    subj := 'Order ' || ordno || ' is confirmed'; intro := 'Thank you for choosing Voice of Startup Bangladesh. Your order ' || ordno || ' is confirmed, and our team will now prepare it. We will keep you updated at every important step.'; lab := 'Note from our team';
  elsif stt = 'in progress' then
    subj := 'Order ' || ordno || ' is in progress'; intro := 'Our team is now working on your order ' || ordno || '. We will let you know as soon as it is ready.'; lab := 'Note from our team';
  elsif stt = 'delivered' then
    subj := 'Order ' || ordno || ' is complete'; intro := 'Congratulations! The work on your order ' || ordno || ' is complete. Thank you for trusting Voice of Startup Bangladesh. We hope you are happy with the result, and we would be glad to work with you again.'; lab := 'Note from our team';
  elsif stt = 'rejected' then
    subj := 'Update on your order ' || ordno; intro := 'Thank you for your order. After review, we are not able to accept order ' || ordno || '. If you have questions, or would like to order again with changes, please write to us in the help chat.'; lab := 'Reason';
  elsif stt = 'cancelled' then
    subj := 'Order ' || ordno || ' was cancelled'; intro := 'Your order ' || ordno || ' has been cancelled. If this is a surprise, or you would like to place the order again, please write to us in the help chat.'; lab := 'Note from our team';
  else
    return;
  end if;
  se := subj;
  be := 'Hello ' || coalesce(nullif(btrim(coalesce(p_nm, '')), ''), 'there') || E',\n\n' || intro
     || case when lab is not null and bo <> '' and bo <> 'The status of your order was updated.' then E'\n\n' || lab || E':\n' || bo else '' end || sg;
  return next;
end $f$;
revoke all on function public._mail_pr_status(text, text, text) from public, anon, authenticated;

-- _mail_compose: PR status changes use the situation-specific text (an owner text still wins)
do $do$
declare d text;
begin
  d := pg_get_functiondef('public._mail_compose(text,text,text,text,text,text,text,text,text,text)'::regprocedure);
  d := replace(d, 'x_se text; x_sb text; x_be text; x_bb text;', 'x_se text; x_sb text; x_be text; x_bb text; ps record;');
  d := replace(d, E'  x_se := coalesce(nullif(p_o_se, \'\'), x_se);',
    E'  if p_kind = \'pr_status\' then\n    select * into ps from public._mail_pr_status(p_ti_en, p_bo_en, ne);\n    if ps.se is not null then x_se := ps.se; x_be := ps.be; end if;\n  end if;\n  x_se := coalesce(nullif(p_o_se, \'\'), x_se);');
  if position('_mail_pr_status' in d) = 0 then raise exception 'patch did not apply'; end if;
  execute d;
end $do$;

-- "Congratulations!" for the two good-news company e-mails
do $do$
declare d text;
begin
  d := pg_get_functiondef('public._mail_default(text)'::regprocedure);
  d := replace(d, 'Good news. Your company is approved and now visible', 'Congratulations! Your company is approved and now visible');
  d := replace(d, 'Good news. The VOSB valuation range for your company is approved', 'Congratulations! The VOSB valuation range for your company is approved');
  d := replace(d, 'সুখবর। আপনার কোম্পানি অনুমোদিত হয়েছে', 'অভিনন্দন! আপনার কোম্পানি অনুমোদিত হয়েছে');
  d := replace(d, 'সুখবর। আপনার কোম্পানির VOSB ভ্যালুয়েশন', 'অভিনন্দন! আপনার কোম্পানির VOSB ভ্যালুয়েশন');
  if position('Congratulations! Your company is approved' in d) = 0 then raise exception 'patch did not apply'; end if;
  execute d;
end $do$;
