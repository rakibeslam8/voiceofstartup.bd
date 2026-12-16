-- update-111: greeting name. "Hello Md.," / "Hello Dr.," happened for members whose full name starts with a title
-- (10 of 50 members; 10 of the 57 mails sent in the last 3 days). _mail_first() skips leading titles (Dr, Mr, Mrs, Ms, Md, Mohd, Engr, Prof ...)
-- so "Md. Rakib Islam" becomes "Rakib" and "Dr. Rina Khan" becomes "Rina". If only titles are left the greeting falls back to "there" as before.
create or replace function public._mail_first(p_name text) returns text language plpgsql immutable set search_path = public as $$
declare w text; r text;
begin
  foreach w in array regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+') loop
    if w = '' then continue; end if;
    if lower(regexp_replace(w, '[.,]+$', '')) in ('dr', 'mr', 'mrs', 'ms', 'miss', 'md', 'mohd', 'engr', 'eng', 'prof', 'adv', 'capt', 'col', 'maj', 'hon', 'mst', 'mt') then continue; end if;
    return w;
  end loop;
  return null;
end $$;
revoke all on function public._mail_first(text) from public, anon, authenticated;

-- use it in the three functions that build the greeting (their text is changed in place)
do $$
declare f record; v text; v2 text;
begin
  for f in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace
           where s.nspname = 'public' and p.proname in ('trg_comp_mail_enqueue', 'admin_mail_test', 'admin_mail_send') loop
    v := pg_get_functiondef(f.oid);
    v2 := regexp_replace(v, 'nullif\(split_part\(btrim\(coalesce\((\w+\.)?full_name, ''''\)\), '' '', 1\), ''''\)', 'public._mail_first(\1full_name)', 'g');
    if v2 <> v then execute v2; else raise notice 'no change in %', f.oid::regprocedure; end if;
  end loop;
end $$;

-- invoice e-mail greeting
create or replace function public._invoice_enqueue(p_id uuid) returns boolean language plpgsql security definer set search_path = public, auth as $$
declare i public.invoices; em text; fn text; body text;
begin
  begin
    select * into i from public.invoices where id = p_id;
    if not found or i.user_id is null then return false; end if;
    select lower(email) into em from auth.users where id = i.user_id;
    if em is null or em !~ '^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$' then return false; end if;
    if exists (select 1 from public.profiles where id = i.user_id and disabled_at is not null) then return false; end if;
    if not public._user_mail_on('orders') then return false; end if;
    if exists (select 1 from public.comp_mail_outbox where invoice_id = p_id) then return false; end if;
    fn := coalesce(public._mail_first(i.bill_name), 'there');
    body := 'Hello ' || fn || E',\n\nThank you for your payment. ' || coalesce(i.intro, '') || E'\n\nYour invoice is below. Please keep this e-mail as your record.';
    insert into public.comp_mail_outbox (user_id, to_email, subject_en, subject_bn, body_en, body_bn, link, kind, status, notif_kind, invoice_id)
    values (i.user_id, em, 'Invoice ' || i.invoice_no || ' — payment received', 'ইনভয়েস ' || i.invoice_no || ' — পেমেন্ট পাওয়া গেছে', body, body, i.link, 'invoice', 'queued', 'invoice', p_id);
    return true;
  exception when others then
    raise warning 'invoice mail %: %', p_id, sqlerrm; return false;
  end;
end $$;
revoke all on function public._invoice_enqueue(uuid) from public, anon, authenticated;
