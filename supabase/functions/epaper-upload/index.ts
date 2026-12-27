// Voice of Startup Bangladesh — epaper-upload (Supabase Edge Function)
// Called only by the GitHub job .github/workflows/epaper-files.yml (tools/epaper/build.cjs) with the header x-backup-token
// (the same repository secret the weekly backup already uses; checked against the database vault with backup_token_ok).
// POST ?a=put&name=2026-12-26.pdf        body = the file bytes (PDF) -> public bucket "epaper"
// POST ?a=put&name=2026-12-26-p3.jpg     body = the file bytes (JPEG)
// POST ?a=put&name=2026-12-26-hq-p3.jpg  body = the file bytes (JPEG, 3000 x 4560 px, used only for downloads)
// POST ?a=done&d=2026-12-26&pdf=1&imgs=8 -> remembers in the database which files exist (the reader shows buttons only for those)
// POST ?a=layout&d=2026-12-26[&lang=en] body = the finished page layout (JSON, <= 1.5 MB) -> database table epaper_layouts (the reader opens at once with it)
// POST ?a=prune                          -> deletes files of issues older than 31 days (the reader's free window is 30 days)
// English edition: names 2026-12-26-en.pdf / 2026-12-26-en-p3.jpg, and &lang=en on done / todo / data
// POST ?a=todo                           -> {dates:[...]} the issues (live ones and today's draft) that still need their files
// POST ?a=data&d=2026-12-26              -> {get, bodies, sums} the whole issue (also a draft) so the job can make the PDF before 08:00
// Nothing else can be written: names are checked against a strict pattern, size <= 6 MB, and the first bytes must match the type.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "epaper", MAX = 6 * 1024 * 1024;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
const NAME = /^(\d{4}-\d{2}-\d{2})(-en)?(\.pdf|-p[1-8]\.jpg|-hq-p[1-8]\.jpg)$/;
const dayOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + "T00:00:00Z"));

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const tok = req.headers.get("x-backup-token") || "";
  const { data: ok } = tok ? await db.rpc("backup_token_ok", { p: tok }) : { data: false };
  if (ok !== true) return json({ ok: false, error: "Not allowed" }, 403);
  const q = new URL(req.url).searchParams, act = q.get("a") || "";

  if (act === "put") {
    const name = q.get("name") || "", m = NAME.exec(name);
    if (!m || !dayOk(m[1])) return json({ ok: false, error: "Bad file name" }, 400);
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.length < 100 || buf.length > MAX) return json({ ok: false, error: "Bad file size" }, 400);
    const pdf = name.endsWith(".pdf");
    const magicOk = pdf ? (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) : (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff);
    if (!magicOk) return json({ ok: false, error: "File type does not match" }, 400);
    const { error } = await db.storage.from(BUCKET).upload(name, buf, { contentType: pdf ? "application/pdf" : "image/jpeg", upsert: true, cacheControl: "300" });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, name, bytes: buf.length });
  }
  if (act === "done") {
    const d = q.get("d") || "";
    if (!dayOk(d)) return json({ ok: false, error: "Bad date" }, 400);
    const imgs = Math.min(8, Math.max(0, parseInt(q.get("imgs") || "0", 10) || 0));
    const { error } = await db.rpc(q.get("lang") === "en" ? "_epaper_files_mark_en" : "_epaper_files_mark", { p_date: d, p_pdf: q.get("pdf") === "1", p_imgs: imgs });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true });
  }
  if (act === "layout") {
    const d = q.get("d") || "";
    if (!dayOk(d)) return json({ ok: false, error: "Bad date" }, 400);
    const txt = await req.text();
    if (txt.length < 100 || txt.length > 1500000 || txt[0] !== "{") return json({ ok: false, error: "Bad layout size" }, 400);
    let payload: unknown;
    try { payload = JSON.parse(txt); } catch { return json({ ok: false, error: "Bad layout" }, 400); }
    const { error } = await db.rpc("_epaper_layout_save", { p_date: d, p_lang: q.get("lang") === "en" ? "en" : "bn", p_payload: payload });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true });
  }
  if (act === "todo") {
    const { data, error } = await db.rpc("_epaper_files_todo", { p_lang: q.get("lang") === "en" ? "en" : "bn" });
    if (error) return json({ ok: false, error: error.message }, 500);
    return json({ ok: true, dates: Array.isArray(data) ? data.filter((x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x)) : [] });
  }
  if (act === "data") {
    const d = q.get("d") || "";
    if (!dayOk(d)) return json({ ok: false, error: "Bad date" }, 400);
    const { data, error } = await db.rpc("_epaper_files_data", { p_date: d, p_lang: q.get("lang") === "en" ? "en" : "bn" });
    if (error) return json({ ok: false, error: error.message }, 500);
    if (!data) return json({ ok: false, error: "No such issue" }, 404);
    return json({ ok: true, ...data });
  }
  if (act === "prune") {
    const cutoff = new Date(Date.now() - 31 * 86400000).toISOString().slice(0, 10);
    const gone: string[] = [];
    for (let off = 0; off < 5000; off += 1000) {
      const { data, error } = await db.storage.from(BUCKET).list("", { limit: 1000, offset: off });
      if (error) return json({ ok: false, error: error.message }, 500);
      for (const o of data || []) { const m = NAME.exec(o.name); if (m && m[1] < cutoff) gone.push(o.name); }
      if (!data || data.length < 1000) break;
    }
    if (gone.length) await db.storage.from(BUCKET).remove(gone);
    await db.rpc("_epaper_files_prune", { p_cutoff: cutoff });
    return json({ ok: true, removed: gone.length });
  }
  return json({ ok: false, error: "Unknown action" }, 400);
});
