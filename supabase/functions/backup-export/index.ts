// Voice of Startup Bangladesh — backup-export (Supabase Edge Function)
// Called once a week by the GitHub Action (.github/workflows/backup.yml) with the header x-backup-token (checked against the database vault).
// Reads every important table, compresses it, encrypts it with a fresh AES-256-GCM key and wraps that key with the owner's RSA PUBLIC key
// (saved in Admin → Backup). Only the owner's private key file can open the result. Returns one JSON envelope; nothing is stored here.
// Mode {"files":true}: instead returns signed download links for every uploaded picture/file plus the public key, so the GitHub job can fetch,
// zip and encrypt them itself (tools/backup_files.mjs).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

const TABLES = ["posts", "post_comments", "post_likes", "companies", "company_private", "company_financials", "company_valuations", "company_investments", "company_interests", "company_reviews", "company_comments", "company_documents", "company_admin_notes", "company_delete_requests", "valuation_requests", "listing_payments", "pr_services", "pr_campaigns", "pr_coupons", "pr_slot_groups", "pr_blackouts", "pr_bookings", "pr_orders", "pr_order_private", "pr_order_drafts", "pr_plans", "pr_subscriptions", "pr_sub_periods", "profiles", "subscribers", "campaigns", "campaign_sends", "ads", "admin_charges", "site_settings", "admin_crm", "admin_crm_notes", "admin_team", "admin_audit_log", "account_deletions", "stats_daily", "user_activity_daily", "social_accounts", "social_posts", "social_targets", "social_log",
  // visitors, page views, dashboard numbers, notifications
  "site_visits", "site_visitors", "post_views", "stats_daily_dim", "company_view_days", "company_view_stats", "app_events", "notifications", "notif_state", "push_subscriptions", "push_outbox", "admin_meta", "admin_field_defs", "news_sources", "news_inbox", "news_run", "push_slot_state", "translate_runs",
  // National Startup Competition
  "comp_batches", "comp_form_fields", "comp_criteria", "comp_applications", "comp_app_notes", "comp_app_perks", "comp_votes", "comp_scores", "comp_events", "comp_certificates", "comp_mail_outbox",
  // Help chat (pop-up help on the Competition, List-your-company and Ads & PR pages)
  "help_threads", "help_messages", "help_faq",
  // added 27 Dec 2026 (update-230): invoices, custom plans, e-paper, chat, mail lists/drafts/suppressions, logs
  "invoices", "pr_custom_plans", "pr_work", "epaper_editions", "epaper_layouts", "epaper_summaries", "epaper_summaries_en", "chat_threads", "chat_messages", "help_mail_outbox", "mail_suppressions", "mail_broadcasts", "mail_drafts", "mail_lists", "mail_list_emails", "mail_overrides", "member_nudges", "admin_trash_bin", "newsletter_samples", "cover_library", "cover_crop_log", "post_tr_state", "topic_retopic_log", "img_shrink_log", "img_remap_todo", "img_restore_map", "subscriber_cleanup_log"];
const PAGE = 1000;

function b64(u: Uint8Array) { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
async function gzip(u: Uint8Array) { const cs = new CompressionStream("gzip"); const w = cs.writable.getWriter(); w.write(u); w.close(); return new Uint8Array(await new Response(cs.readable).arrayBuffer()); }

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = await req.json().catch(() => ({})) as { files?: boolean };
  const tok = req.headers.get("x-backup-token") || "";
  const { data: ok } = tok ? await db.rpc("backup_token_ok", { p: tok }) : { data: false };
  if (ok !== true) return json({ ok: false, error: "Not allowed" }, 403);

  const { data: cfg } = await db.from("backup_config").select("public_key,key_id").eq("id", 1).maybeSingle();
  if (!cfg?.public_key) return json({ ok: false, error: "No backup key yet. Open Admin → Backup and press “Create backup key”." }, 409);

  if (body.files === true) {
    try {
      const files: { b: string; n: string; s: number; u: string }[] = [];
      for (let off = 0; ; off += PAGE) {
        const { data, error } = await db.rpc("_backup_storage", { off, lim: PAGE });
        if (error) throw new Error(error.message);
        const a = (data as { bucket_id: string; name: string; size: number }[]) || [];
        const byBucket: Record<string, { name: string; size: number }[]> = {};
        for (const o of a) (byBucket[o.bucket_id] ||= []).push({ name: o.name, size: Number(o.size || 0) });
        for (const [b, list] of Object.entries(byBucket)) {
          for (let i = 0; i < list.length; i += 100) {
            const chunk = list.slice(i, i + 100);
            const { data: su, error: e2 } = await db.storage.from(b).createSignedUrls(chunk.map((x) => x.name), 7200);
            if (e2) throw new Error(e2.message);
            (su || []).forEach((x, k) => { if (x.signedUrl) files.push({ b, n: chunk[k].name, s: chunk[k].size, u: x.signedUrl }); });
          }
        }
        if (a.length < PAGE) break;
      }
      return json({ ok: true, kid: cfg.key_id, public_key: cfg.public_key, files });
    } catch (e) { return json({ ok: false, error: "File list failed: " + String((e as Error)?.message || e) }, 500); }
  }

  // The gateway cuts a request that is silent for 150 s, so the answer is streamed: a blank is sent every 15 s while the work runs (blanks before JSON are harmless),
  // then the encrypted envelope. A failure after that point is reported as {"ok":false,"error":...} (the GitHub job prints it and fails).
  const te = new TextEncoder();
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const out = writable.getWriter();
  const ka = setInterval(() => { out.write(te.encode(" ")).catch(() => {}); }, 15000);
  (async () => {
    try {
      // Memory-light: every table is turned into JSON text page by page and fed straight into the gzip stream, so only a few pages of rows are in memory at a time
      // (the old version kept every row of every table as objects, then the whole JSON text, then its bytes: it ran out of memory at ~110k rows, HTTP 546).
      // The result is the same encrypted envelope as before (same payload keys), so /restore and old copies keep working.
      const counts: Record<string, number> = {}, errors: Record<string, string> = {}, slow: string[] = [];
      let rows = 0;
      const t0 = Date.now();
      const created = new Date().toISOString();
      const cs = new CompressionStream("gzip");
      const w = cs.writable.getWriter(), rd = cs.readable.getReader();
      const parts: Uint8Array[] = []; let gzLen = 0;
      const pump = (async () => { for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); gzLen += value.length; } })();
      const put = (txt: string) => w.write(te.encode(txt));
      await put('{"format":"vosb-backup","version":2,"created":' + JSON.stringify(created) + ',"project":' + JSON.stringify({ url: URL_ }) + ',"data":{');
      let firstTable = true;
      // A page is { n: row count, chunk: the rows as JSON bytes without the [ ] }. Pages of the big tables are NOT parsed (parsing ~100 MB of JSON ran into "CPU Time exceeded"):
      // the database wraps each page as {"n": N, "rows": [...]} (_backup_page), we read N from the first bytes and hand the row bytes straight to the compressor.
      type Page = { n: number; chunk?: Uint8Array; error?: string };
      const td = new TextDecoder();
      const rawPage = async (t: string, off: number, lim: number): Promise<Page> => {
        try {
          const r = await fetch(URL_ + "/rest/v1/rpc/_backup_page", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" }, body: JSON.stringify({ t, off, lim }) });
          const buf = new Uint8Array(await r.arrayBuffer());
          if (!r.ok) return { n: 0, error: "HTTP " + r.status + " " + td.decode(buf.subarray(0, 200)) };
          const m = /^\{"n":\s*(\d+),\s*"rows":\s*\[/.exec(td.decode(buf.subarray(0, 48)));
          let end = buf.length - 1; while (end > 0 && buf[end] !== 0x5d) end--;   // last ]
          if (!m || end <= m[0].length - 1) return { n: 0, error: "unexpected page format" };
          const n = Number(m[1]);
          return { n, chunk: n ? buf.subarray(m[0].length, end) : undefined };
        } catch (e) { return { n: 0, error: String((e as Error)?.message || e) }; }
      };
      const jsonPage = async (fn: string, off: number, lim: number): Promise<Page> => {
        const { data, error } = await db.rpc(fn, { off, lim });
        if (error) return { n: 0, error: error.message };
        const a = (data as unknown[]) || [];
        return { n: a.length, chunk: a.length ? te.encode(JSON.stringify(a).slice(1, -1)) : undefined };
      };
      // Wide tables start with smaller pages; any page that fails to come back is asked again with a smaller page. After a full first page, 4 pages are fetched at once.
      const START: Record<string, number> = { posts: 200, news_inbox: 500 };
      const comma = te.encode(",");
      const pull = async (name: string, fn: (off: number, lim: number) => Promise<Page>) => {
        const tt = Date.now();
        await put((firstTable ? "" : ",") + JSON.stringify(name) + ":["); firstTable = false;
        let n = 0, lim = START[name] || PAGE, off = 0, par = 1, done = false;
        while (!done) {
          const res = await Promise.all(Array.from({ length: par }, (_, i) => fn(off + i * lim, lim)));
          const bad = res.find((r) => r.error);
          if (bad) { if (lim > 10) { lim = Math.max(10, Math.floor(lim / 4)); par = 1; continue; } errors[name] = bad.error!; break; }
          for (const r of res) { if (r.chunk) { if (n) await w.write(comma); await w.write(r.chunk); n += r.n; } if (r.n < lim) { done = true; break; } }
          off += par * lim; par = 4;
        }
        await put("]"); counts[name] = n; rows += n;
        if (Date.now() - tt > 8000) slow.push(name + ":" + Math.round((Date.now() - tt) / 1000) + "s");
      };
      for (const t of TABLES) await pull(t, (off, lim) => rawPage(t, off, lim));
      await pull("auth_users", (off, lim) => jsonPage("_backup_auth_users", off, lim));
      await pull("auth_identities", (off, lim) => jsonPage("_backup_auth_identities", off, lim));
      await pull("storage_files", (off, lim) => jsonPage("_backup_storage", off, lim));

      // database structure (tables, functions, security rules, triggers, scheduled jobs, buckets) as one SQL script
      const sch = await db.rpc("_backup_schema");
      if (sch.error) errors["_schema"] = sch.error.message;
      // secrets: the database vault (push keys, cron secrets …) and this project's edge-function secrets (e-mail keys …). Only ever stored inside the ENCRYPTED backup.
      const vlt = await db.rpc("_backup_vault");
      if (vlt.error) errors["_vault"] = vlt.error.message;
      const edgeSecrets = Object.fromEntries(Object.entries(Deno.env.toObject()).filter(([k]) => !/^(SUPABASE_|SB_|DENO_|EDGE_|LANG$|PATH$|HOME$|HOSTNAME$|PWD$|TZ$|NODE_)/.test(k)));
      await put("}," + '"counts":' + JSON.stringify(counts) + ',"errors":' + JSON.stringify(errors) + ',"schema_sql":' + JSON.stringify(sch.data || "") + ',"secrets":' + JSON.stringify({ vault: vlt.data || [], edge_function_secrets: edgeSecrets }) + "}");
      await w.close(); await pump;
      const raw = new Uint8Array(gzLen); { let o = 0; for (const c of parts) { raw.set(c, o); o += c.length; } parts.length = 0; }

      const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, raw));
      const pub = await crypto.subtle.importKey("jwk", cfg.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
      const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new Uint8Array(await crypto.subtle.exportKey("raw", aes))));

      const env = { v: 1, format: "vosb-backup-enc", alg: "RSA-OAEP-256+AES-256-GCM+gzip", kid: cfg.key_id, created, rows, tables: Object.keys(counts).length, failed: Object.keys(errors), seconds: Math.round((Date.now() - t0) / 1000), slow, wrapped_key: b64(wrapped), iv: b64(iv), data: b64(ct) };
      const text = JSON.stringify(env);
      await db.rpc("_backup_mark", { p_status: Object.keys(errors).length ? "ok (some tables skipped: " + Object.keys(errors).join(", ") + ")" : "ok", p_bytes: text.length, p_rows: rows });
      await out.write(te.encode(text));
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      await db.rpc("_backup_mark", { p_status: "failed: " + msg, p_bytes: 0, p_rows: 0 });
      await out.write(te.encode(JSON.stringify({ ok: false, error: "Backup failed: " + msg }))).catch(() => {});
    } finally {
      clearInterval(ka);
      await out.close().catch(() => {});
    }
  })();
  return new Response(readable, { headers: { "Content-Type": "application/json" } });
});
