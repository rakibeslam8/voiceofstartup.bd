-- 8 Dec 2026 — admin: transfer a company (e.g. a VOSB-compiled profile) to its real owner with one click.
-- The owner must already have a VOSB account (matched by e-mail). Nothing is deleted: the old owner is written to the audit log,
-- the new owner is notified, and the transfer can be undone by transferring it back (to the admin e-mail).
create or replace function public.admin_transfer_company(p_company uuid, p_email text, p_drop_curated boolean default false)
returns jsonb language plpgsql security definer set search_path = public, auth as $fn$
declare c public.companies; old_owner uuid; new_owner uuid; em text := lower(btrim(coalesce(p_email, ''))); pr public.profiles; nm text;
begin
  if not public.is_admin() then raise exception 'not allowed' using errcode = '42501'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(em) > 200 then raise exception 'Type a valid e-mail address'; end if;
  select * into c from public.companies where id = p_company;
  if c.id is null then raise exception 'Company not found'; end if;
  if c.status = 'deleted' then raise exception 'This company is in the trash. Restore it first.'; end if;
  select u.id into new_owner from auth.users u where lower(u.email) = em and u.deleted_at is null limit 1;
  if new_owner is null then raise exception 'No VOSB account uses this e-mail yet. Ask the owner to sign up first, then transfer.'; end if;
  select * into pr from public.profiles where id = new_owner;
  select owner_id into old_owner from public.company_private where company_id = p_company;
  if old_owner = new_owner then raise exception 'This person already owns the company.'; end if;
  nm := coalesce(nullif(btrim(pr.full_name), ''), em);
  update public.company_private set owner_id = new_owner, owner_name = nm, owner_email = em, owner_phone = pr.phone where company_id = p_company;
  if p_drop_curated and c.curated then update public.companies set curated = false where id = p_company; end if;
  insert into public.admin_audit_log (actor_id, actor_email, table_name, row_id, label, action, changes)
    values (auth.uid(), lower(auth.jwt() ->> 'email'), 'company_private', p_company::text, coalesce(c.name, ''), 'update',
            jsonb_build_object('event', 'transfer_owner', 'from', old_owner, 'to', new_owner, 'to_email', em, 'curated_removed', (p_drop_curated and c.curated)));
  perform public._notify(new_owner, false, 'company_transferred', 'A company was handed to you', 'একটি কোম্পানির দায়িত্ব আপনাকে দেওয়া হয়েছে',
    coalesce(c.name, 'The company') || ' is now in your account. You can edit it from My companies.', coalesce(c.name, 'কোম্পানিটি') || ' এখন আপনার অ্যাকাউন্টে। “আমার কোম্পানি” থেকে সম্পাদনা করতে পারবেন।',
    '/account#companies', jsonb_build_object('company', p_company));
  return jsonb_build_object('ok', true, 'owner_id', new_owner, 'owner_name', nm, 'owner_email', em);
end $fn$;
revoke all on function public.admin_transfer_company(uuid, text, boolean) from public, anon;
grant execute on function public.admin_transfer_company(uuid, text, boolean) to authenticated;
