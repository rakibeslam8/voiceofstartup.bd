// Voice of Startup Bangladesh — backup-export (Supabase Edge Function)
// Called once a week by the GitHub Action (.github/workflows/backup.yml) with the header x-backup-token (checked against the database vault).
// Hands out the important tables page by page, each page compressed and encrypted with a fresh AES-256-GCM key wrapped with the owner's RSA PUBLIC key
// (saved in Admin → Backup). Only the owner's private key file can open the result. Nothing is stored here; tools/backup_db.mjs collects the parts.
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
  const body = await req.json().catch(() => ({})) as { files?: boolean; db?: string; t?: string; rpc?: string; meta?: boolean; off?: number; lim?: number; status?: string; bytes?: number; rows?: number };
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

  // ---- Database backup in small steps (the GitHub job in tools/backup_db.mjs calls these one after another) ----
  // One call that read, compressed and encrypted the whole database ran into the cloud limits (memory, CPU time, 150 s idle) once the data grew.
  // Now every call handles ONE small page and returns it already ENCRYPTED with the owner's public key (so a leaked backup token still only gives ciphertext).
  // The job only collects the encrypted parts into one file; /restore (js/backup-crypto.js) opens the parts and joins them.
  if (typeof body.db === "string") {
    const td = new TextDecoder(), te = new TextEncoder();
    const num = (v: unknown, d: number, lo: number, hi: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
    try {
      if (body.db === "plan") return json({ ok: true, kid: cfg.key_id, tables: TABLES });
      if (body.db === "mark") {
        await db.rpc("_backup_mark", { p_status: String(body.status || "").slice(0, 300), p_bytes: num(body.bytes, 0, 0, 2 ** 40), p_rows: num(body.rows, 0, 0, 2 ** 40) });
        return json({ ok: true });
      }
      if (body.db !== "part") return json({ ok: false, error: "Unknown mode" }, 400);
      const off = num(body.off, 0, 0, 10 ** 9), lim = num(body.lim, PAGE, 1, 2000);
      let plain: Uint8Array, n = 0;
      if (body.meta === true) {
        const errors: Record<string, string> = {};
        const sch = await db.rpc("_backup_schema"); if (sch.error) errors["_schema"] = sch.error.message;
        const vlt = await db.rpc("_backup_vault"); if (vlt.error) errors["_vault"] = vlt.error.message;
        const edgeSecrets = Object.fromEntries(Object.entries(Deno.env.toObject()).filter(([k]) => !/^(SUPABASE_|SB_|DENO_|EDGE_|LANG$|PATH$|HOME$|HOSTNAME$|PWD$|TZ$|NODE_)/.test(k)));
        plain = te.encode(JSON.stringify({ schema_sql: sch.data || "", secrets: { vault: vlt.data || [], edge_function_secrets: edgeSecrets }, meta_errors: errors }));
      } else if (typeof body.rpc === "string") {
        const names: Record<string, string> = { _backup_auth_users: "auth_users", _backup_auth_identities: "auth_identities", _backup_storage: "storage_files" };
        if (!names[body.rpc]) return json({ ok: false, error: "Unknown table" }, 400);
        const { data, error } = await db.rpc(body.rpc, { off, lim });
        if (error) return json({ ok: false, error: error.message }, 502);
        const a = (data as unknown[]) || []; n = a.length;
        plain = te.encode(JSON.stringify({ data: { [names[body.rpc]]: a } }));
      } else {
        const t = String(body.t || "");
        if (!TABLES.includes(t)) return json({ ok: false, error: "Unknown table" }, 400);
        // the page comes from the database as {"n": N, "rows": [...]}: read N from the first bytes, keep the rows as raw bytes (no JSON parsing = very little CPU)
        const r = await fetch(URL_ + "/rest/v1/rpc/_backup_page", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" }, body: JSON.stringify({ t, off, lim }) });
        const buf = new Uint8Array(await r.arrayBuffer());
        if (!r.ok) return json({ ok: false, error: "Page failed: HTTP " + r.status + " " + td.decode(buf.subarray(0, 200)) }, 502);
        const m = /^\{"n":\s*(\d+),\s*"rows":\s*\[/.exec(td.decode(buf.subarray(0, 48)));
        let end = buf.length - 1; while (end > 0 && buf[end] !== 0x5d) end--;   // last ]
        if (!m || end < m[0].length - 1) return json({ ok: false, error: "Unexpected page format" }, 502);
        n = Number(m[1]);
        if (n === 0) return json({ ok: true, n: 0 });
        const head = te.encode('{"data":{' + JSON.stringify(t) + ":"), tail = te.encode("}}"), rowsBytes = buf.subarray(m[0].length - 1, end + 1);
        plain = new Uint8Array(head.length + rowsBytes.length + tail.length);
        plain.set(head, 0); plain.set(rowsBytes, head.length); plain.set(tail, head.length + rowsBytes.length);
      }
      const raw = await gzip(plain);
      const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, raw));
      const pub = await crypto.subtle.importKey("jwk", cfg.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
      const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new Uint8Array(await crypto.subtle.exportKey("raw", aes))));
      return json({ ok: true, n, wrapped_key: b64(wrapped), iv: b64(iv), data: b64(ct) });
    } catch (e) { return json({ ok: false, error: "Backup step failed: " + String((e as Error)?.message || e) }, 500); }
  }

  return json({ ok: false, error: "Unknown mode. The database backup is run by tools/backup_db.mjs (modes db: plan | part | mark); {\"files\":true} lists the pictures." }, 400);
});
