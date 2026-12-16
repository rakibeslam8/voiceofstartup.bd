-- update-113: PDF copies attached to invoice and certificate e-mails (16 Dec 2026).
-- The PDF itself is drawn by the comp-mail edge function (supabase/functions/comp-mail/pdf.ts, free libraries only).
-- Database part: remember which certificates belong to a certificate notice, and say "PDF attached" in the texts.
alter table public.comp_mail_outbox add column if not exists cert_ids uuid[];

do $$
declare v text; v2 text;
begin
  -- 1. trigger: remember which certificates belong to a notice
  v := pg_get_functiondef('public.trg_comp_mail_enqueue()'::regprocedure); v2 := v;
  v2 := replace(v2, 'bid uuid; c record; c2 record;', 'bid uuid; c record; c2 record; cids uuid[];');
  v2 := replace(v2, 'begin bid := nullif(new.data ->> ''broadcast'', '''')::uuid; exception when others then bid := null; end;',
    'begin bid := nullif(new.data ->> ''broadcast'', '''')::uuid; exception when others then bid := null; end;' || E'\n    begin cids := case when k = ''comp'' and jsonb_typeof(new.data -> ''certs'') = ''array'' then (select array_agg(x::uuid) from jsonb_array_elements_text(new.data -> ''certs'') x) end; exception when others then cids := null; end;');
  v2 := replace(v2, 'notif_kind, broadcast_id)', 'notif_kind, broadcast_id, cert_ids)');
  v2 := replace(v2, 'new.kind, bid);', 'new.kind, bid, cids);');
  if v2 = v or position('cids' in v2) = 0 or position('cert_ids' in v2) = 0 then raise exception 'trigger not changed'; end if;
  execute v2;

  -- 2. certificates: collect the ids and hand them to the notice
  v := pg_get_functiondef('public._comp_issue(uuid)'::regprocedure); v2 := v;
  v2 := replace(v2, 'code_n text; codes text[]; kl text;', 'code_n text; codes text[]; kl text; cids uuid[]; cid uuid;');
  v2 := replace(v2, 'codes := ''{}'';', 'codes := ''{}''; cids := ''{}'';');
  v2 := replace(v2, 'case when k <> ''participant'' then a.award_bn end);', 'case when k <> ''participant'' then a.award_bn end) returning id into cid;');
  v2 := replace(v2, 'codes := codes || (h.nm || '' — '' || code_n);', 'codes := codes || (h.nm || '' — '' || code_n); cids := cids || cid;');
  v2 := replace(v2, 'Open My certificate to view and download. Anyone', 'The certificate is attached to this e-mail as a PDF, so you can save, print or share it. You can also open My certificate on the site. Anyone');
  v2 := replace(v2, '''/competition#/certs'');', '''/competition#/certs'', jsonb_build_object(''certs'', to_jsonb(cids)));');
  if v2 = v or position('returning id into cid' in v2) = 0 or position('to_jsonb(cids)' in v2) = 0 or position('attached to this e-mail' in v2) = 0 then raise exception '_comp_issue not changed'; end if;
  execute v2;

  -- 3. invoices: say that a PDF copy is attached
  v := pg_get_functiondef('public._invoice_enqueue(uuid)'::regprocedure); v2 := v;
  v2 := replace(v2, 'Your invoice is below. Please keep this e-mail as your record.', 'Your invoice is below, and a PDF copy is attached so you can save or print it. Please keep this e-mail as your record.');
  if v2 = v then raise exception '_invoice_enqueue not changed'; end if;
  execute v2;
end $$;
