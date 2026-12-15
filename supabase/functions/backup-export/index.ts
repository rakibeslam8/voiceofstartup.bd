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
  "help_threads", "help_messages", "help_faq"];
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

  try {
    const out: Record<string, unknown> = {}, counts: Record<string, number> = {}, errors: Record<string, string> = {};
    let rows = 0;
    const pull = async (name: string, fn: (off: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
      const all: unknown[] = [];
      for (let off = 0; ; off += PAGE) {
        const { data, error } = await fn(off);
        if (error) { errors[name] = error.message; break; }
        const a = (data as unknown[]) || [];
        all.push(...a);
        if (a.length < PAGE) break;
      }
      out[name] = all; counts[name] = all.length; rows += all.length;
    };
    for (const t of TABLES) await pull(t, (off) => db.rpc("_backup_table", { t, off, lim: PAGE }));
    await pull("auth_users", (off) => db.rpc("_backup_auth_users", { off, lim: PAGE }));
    await pull("auth_identities", (off) => db.rpc("_backup_auth_identities", { off, lim: PAGE }));
    await pull("storage_files", (off) => db.rpc("_backup_storage", { off, lim: PAGE }));

    // database structure (tables, functions, security rules, triggers, scheduled jobs, buckets) as one SQL script
    const sch = await db.rpc("_backup_schema");
    if (sch.error) errors["_schema"] = sch.error.message;
    // secrets: the database vault (push keys, cron secrets …) and this project's edge-function secrets (e-mail keys …). Only ever stored inside the ENCRYPTED backup.
    const vlt = await db.rpc("_backup_vault");
    if (vlt.error) errors["_vault"] = vlt.error.message;
    const edgeSecrets = Object.fromEntries(Object.entries(Deno.env.toObject()).filter(([k]) => !/^(SUPABASE_|SB_|DENO_|EDGE_|LANG$|PATH$|HOME$|HOSTNAME$|PWD$|TZ$|NODE_)/.test(k)));

    const created = new Date().toISOString();
    const payload = { format: "vosb-backup", version: 2, created, counts, errors, project: { url: URL_ }, schema_sql: sch.data || "", secrets: { vault: vlt.data || [], edge_function_secrets: edgeSecrets }, data: out };
    const raw = await gzip(new TextEncoder().encode(JSON.stringify(payload)));

    const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, raw));
    const pub = await crypto.subtle.importKey("jwk", cfg.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new Uint8Array(await crypto.subtle.exportKey("raw", aes))));

    const env = { v: 1, format: "vosb-backup-enc", alg: "RSA-OAEP-256+AES-256-GCM+gzip", kid: cfg.key_id, created, rows, tables: Object.keys(counts).length, failed: Object.keys(errors), wrapped_key: b64(wrapped), iv: b64(iv), data: b64(ct) };
    const text = JSON.stringify(env);
    await db.rpc("_backup_mark", { p_status: Object.keys(errors).length ? "ok (some tables skipped: " + Object.keys(errors).join(", ") + ")" : "ok", p_bytes: text.length, p_rows: rows });
    return new Response(text, { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    await db.rpc("_backup_mark", { p_status: "failed: " + String((e as Error)?.message || e), p_bytes: 0, p_rows: 0 });
    return json({ ok: false, error: "Backup failed: " + String((e as Error)?.message || e) }, 500);
  }
});
