// Voice of Startup Bangladesh — img-shrink (Supabase Edge Function)
// One-off helper: makes the OLD auto-imported pictures in the post-images bucket (folder import/) lighter, in place.
// Same file name and same file type, so no article, link or backup index has to change. Longest side <= 1280 px, quality ~76.
// A picture is only replaced when the new file is at least 12% smaller. Every file is logged in img_shrink_log (done once, never twice).
// Callers: the schedule (x-cron-secret) or the signed-in owner. Body: {limit?: number (default 8), dry?: boolean}
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { shrink } from "./shrink.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let allowed = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("news_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); const user = u?.user; if (user && (user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true; }
  }
  if (!allowed) return json({ ok: false, error: "Not allowed" }, 403);

  const body = await req.json().catch(() => ({})) as { limit?: number; dry?: boolean };
  const limit = Math.max(1, Math.min(20, Number(body.limit) || 8));
  const t0 = Date.now();

  const { data: todo, error: qe } = await db.rpc("img_shrink_todo", { p_limit: limit });
  if (qe) return json({ ok: false, error: String(qe.message).slice(0, 200) }, 500);
  const files = (todo || []) as { name: string; size: number }[];
  if (!files.length) return json({ ok: true, done: true, left: 0 });

  const res: unknown[] = [];
  for (const f of files) {
    if (Date.now() - t0 > 90000) break;                          // stay far below the time limit; the next run continues
    try {
      const dl = await db.storage.from("post-images").download(f.name);
      if (dl.error || !dl.data) throw new Error("download: " + String(dl.error?.message || "empty").slice(0, 60));
      const orig = new Uint8Array(await dl.data.arrayBuffer());
      const type = dl.data.type || (f.name.endsWith(".png") ? "image/png" : f.name.endsWith(".webp") ? "image/webp" : "image/jpeg");
      const s = await shrink(orig, type, "same");
      let after = orig.length, note = "kept";
      if (s && s.bytes.length <= orig.length * 0.88) {
        if (!body.dry) {
          const up = await db.storage.from("post-images").upload(f.name, s.bytes, { contentType: s.type, cacheControl: "31536000", upsert: true });
          if (up.error) throw new Error("upload: " + String(up.error.message).slice(0, 60));
        }
        after = s.bytes.length; note = body.dry ? "dry" : "shrunk";
      } else if (!s) note = "skipped";
      if (!body.dry) await db.from("img_shrink_log").upsert({ name: f.name, before_bytes: orig.length, after_bytes: after, note });
      res.push({ n: f.name.slice(-18), before: orig.length, after, note });
    } catch (e) {
      const msg = String((e as Error).message || e).slice(0, 80);
      if (!body.dry) await db.from("img_shrink_log").upsert({ name: f.name, before_bytes: f.size, after_bytes: f.size, note: "error: " + msg });
      res.push({ n: f.name.slice(-18), error: msg });
    }
  }
  return json({ ok: true, done: false, took_ms: Date.now() - t0, res });
});
