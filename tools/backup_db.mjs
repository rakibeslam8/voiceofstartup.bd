#!/usr/bin/env node
/* Voice of Startup Bangladesh — database backup (run by .github/workflows/backup.yml).
 * One edge-function call that read, compressed and encrypted the whole database ran into the cloud limits ("CPU Time exceeded", memory, 150 s idle) once the data grew.
 * So the backup is now taken in small steps: this script asks the backup-export function for ONE page at a time ({"db":"part",...}); each page comes back already
 * compressed and ENCRYPTED with the owner's public key (so a leaked backup token still only gives ciphertext), and this script only collects the encrypted parts.
 * Output: backup.json = { v:2, format:"vosb-backup-enc", kid, created, rows, tables, failed, errors, counts, parts:[{wrapped_key, iv, data}, ...] }
 * (each part = AES-256-GCM of gzip(JSON piece); /restore, js/backup-crypto.js, opens and joins the parts; old single-part copies still open).
 * Env: FN_URL, BACKUP_TOKEN, OUT (default backup.json). Exit 1 on any problem; a table that cannot be read is listed in "failed" AND in skipped.txt (the workflow then turns red after saving). */
import fs from "node:fs";

const FN_URL = process.env.FN_URL, TOKEN = process.env.BACKUP_TOKEN, OUT = process.env.OUT || "backup.json";
if (!FN_URL || !TOKEN) { console.error("FN_URL and BACKUP_TOKEN are required"); process.exit(1); }
const PAGE = 1000, START = { posts: 200, news_inbox: 500 }, PAR = 4;

async function call(body, tries = 3) {
  let last = "";
  for (let a = 1; a <= tries; a++) {
    try {
      const r = await fetch(FN_URL, { method: "POST", headers: { "x-backup-token": TOKEN, "content-type": "application/json" }, body: JSON.stringify(body) });
      const txt = await r.text();
      let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
      if (r.ok && j && j.ok) return j;
      last = "HTTP " + r.status + " " + ((j && j.error) || txt.slice(0, 200));
      if (r.status === 400 || r.status === 403 || r.status === 409) break;
    } catch (e) { last = String((e && e.message) || e); }
    await new Promise((s) => setTimeout(s, 1500 * a));
  }
  throw new Error(last);
}

async function main() {
  const t0 = Date.now(), created = new Date().toISOString();
  const plan = await call({ db: "plan" });
  if (!Array.isArray(plan.tables) || !plan.kid) throw new Error("plan failed");
  console.log("Tables to read:", plan.tables.length + 3);

  const parts = [], counts = {}, errors = {}; let rows = 0;

  /* One table: after a full first page 4 pages are asked at once; a page that fails is asked again with a smaller page (big tables such as posts). */
  async function pull(name, body) {
    let n = 0, lim = START[name] || PAGE, off = 0, par = 1, done = false;
    while (!done) {
      const res = await Promise.all(Array.from({ length: par }, (_, i) => call({ db: "part", ...body, off: off + i * lim, lim }).then((v) => ({ v }), (e) => ({ e }))));
      const bad = res.find((r) => r.e);
      if (bad) { if (lim > 10) { lim = Math.max(10, Math.floor(lim / 4)); par = 1; continue; } errors[name] = String(bad.e.message || bad.e); break; }
      for (const { v } of res) { if (v.n > 0) { parts.push({ wrapped_key: v.wrapped_key, iv: v.iv, data: v.data }); n += v.n; } if (v.n < lim) { done = true; break; } }
      off += par * lim; par = PAR;
    }
    counts[name] = n; rows += n;
  }
  for (const t of plan.tables) await pull(t, { t });
  await pull("auth_users", { rpc: "_backup_auth_users" });
  await pull("auth_identities", { rpc: "_backup_auth_identities" });
  await pull("storage_files", { rpc: "_backup_storage" });

  // schema script + vault + edge-function secrets: one encrypted part (they only ever leave the server inside ENCRYPTED data)
  const meta = await call({ db: "part", meta: true });
  parts.push({ wrapped_key: meta.wrapped_key, iv: meta.iv, data: meta.data });

  const env = { v: 2, format: "vosb-backup-enc", alg: "RSA-OAEP-256+AES-256-GCM+gzip (parts)", kid: plan.kid, created, rows, tables: Object.keys(counts).length, failed: Object.keys(errors), errors, counts, seconds: Math.round((Date.now() - t0) / 1000), parts };
  const text = JSON.stringify(env);
  fs.writeFileSync(OUT, text);
  if (env.failed.length) fs.writeFileSync("skipped.txt", env.failed.join(", "));
  try { await call({ db: "mark", status: env.failed.length ? "ok (some tables skipped: " + env.failed.join(", ") + ")" : "ok", bytes: text.length, rows }, 2); } catch (e) { console.log("Could not write the status line:", e.message); }
  console.log(`Database backup built: ${rows} rows, ${env.tables} tables, ${parts.length} parts, ${(text.length / 1048576).toFixed(1)} MB, ${env.seconds}s${env.failed.length ? ", SKIPPED: " + env.failed.join(",") : ""}`);
}
main().catch((e) => { console.error("::error::Database backup failed: " + ((e && e.message) || e)); process.exit(1); });
