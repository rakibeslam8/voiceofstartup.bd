// Voice of Startup Bangladesh — translate-queue (Supabase Edge Function)
// The small go-between of the translation worker (tools/translate_worker.mjs, run by .github/workflows/translate.yml).
// The worker proves itself with the header x-translate-token (checked against the database vault: secret "translate_token").
// It does NOT translate anything itself — free translators block server addresses; the worker runs the same translator code as the editor
// (js/translate.js) from a clean address and hands the finished text back here, where it is checked once more before it is saved.
//   {op:"next", n}                          -> auto-published articles that still miss a language (newest first)
//   {op:"save", id, fields, engine}         -> check + save the translated fields of one article
//   {op:"fail", id, note}                   -> remember a failed try (after 6 tries the article waits until the owner presses "Try failed again")
//   {op:"run", worker, engine, done, failed, note} -> one line in the run log (shown in Admin → News inbox → Translation)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

const bnN = (t: string) => (t.match(/[ঀ-৿]/g) || []).length;
const enN = (t: string) => (t.match(/[A-Za-z]/g) || []).length;
// does this text really look like the language it should be in?
function isLang(lang: "bn" | "en", t: string, min = 1): boolean {
  const b = bnN(t), e = enN(t);
  if (lang === "en") return e >= min && b <= Math.max(2, Math.floor(e * 0.05));
  return b >= min && b >= (b + e) * 0.5;
}
const count = (t: string, re: RegExp) => (t.match(re) || []).length;

const SIZE: Record<string, number> = { title: 300, excerpt: 600, image_alt: 300, body: 400000 };

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const tok = req.headers.get("x-translate-token") || "";
  const { data: ok } = tok ? await db.rpc("translate_token_ok", { p: tok }) : { data: false };
  if (ok !== true) return json({ ok: false, error: "Not allowed" }, 403);
  const b = await req.json().catch(() => ({})) as Record<string, any>;

  try {
    if (b.op === "next") {
      const n = Math.max(1, Math.min(Number(b.n) || 3, 10));
      const { data, error } = await db.rpc("translate_pending", { n, include_failed: false });
      if (error) throw new Error(error.message);
      return json({ ok: true, posts: data || [] });
    }

    if (b.op === "save") {
      const id = String(b.id || "");
      const f = (b.fields && typeof b.fields === "object") ? b.fields as Record<string, string> : {};
      // only articles that the auto-publisher created, and only these columns
      const { data: link } = await db.from("news_inbox").select("id").eq("auto_post_id", id).limit(1);
      if (!link || !link.length) return json({ ok: false, error: "Not an auto-published article" }, 400);
      const { data: cur } = await db.from("posts").select("id,title_bn,title_en,excerpt_bn,excerpt_en,body_bn,body_en,image_alt_bn,image_alt_en,image_alt,auto_translated_bn,auto_translated_en").eq("id", id).maybeSingle();
      if (!cur) return json({ ok: false, error: "Article not found" }, 404);

      const upd: Record<string, unknown> = {};
      const problems: string[] = [];
      for (const key of Object.keys(f)) {
        const m = /^(title|excerpt|body|image_alt)_(bn|en)$/.exec(key);
        if (!m) continue;
        const kind = m[1], lang = m[2] as "bn" | "en", val = String(f[key] ?? "").trim();
        if (!val) continue;
        if (val.length > SIZE[kind]) { problems.push(key + " too long"); continue; }
        if (!isLang(lang, val, kind === "body" ? 20 : 3)) { problems.push(key + " is not " + (lang === "en" ? "English" : "Bangla")); continue; }
        // the other language must exist and be the source of this text: never overwrite a good text with a worse one
        const other = lang === "en" ? "bn" : "en";
        const src = String((cur as any)[`${kind}_${other}`] ?? "").trim();
        const had = String((cur as any)[key] ?? "").trim();
        if (kind === "body" && src) {
          const r = val.length / Math.max(1, src.length);
          if (r < 0.25 || r > 6) { problems.push(key + " length looks wrong"); continue; }
          if (count(val, /\]\(/g) < count(src, /\]\(/g)) { problems.push(key + " lost links or pictures"); continue; }
        }
        // do not touch a field that already is in the right language
        if (had && isLang(lang, had, kind === "body" ? 20 : 3)) continue;
        upd[key] = val;
      }
      if (problems.length) {
        const { data: t } = await db.from("posts").select("tr_tries").eq("id", id).maybeSingle();
        await db.from("posts").update({ tr_note: ("Rejected: " + problems.join("; ")).slice(0, 300), tr_at: new Date().toISOString(), tr_tries: ((t as any)?.tr_tries || 0) + 1 }).eq("id", id);
        return json({ ok: false, error: problems.join("; ") }, 422);
      }
      if (!Object.keys(upd).length) return json({ ok: true, saved: [] });
      if (Object.keys(upd).some((k) => k.endsWith("_en"))) upd.auto_translated_en = true;
      if (Object.keys(upd).some((k) => k.endsWith("_bn"))) upd.auto_translated_bn = true;
      upd.tr_note = null; upd.tr_at = new Date().toISOString();
      const { error } = await db.from("posts").update(upd).eq("id", id);
      if (error) throw new Error(error.message);
      return json({ ok: true, saved: Object.keys(upd).filter((k) => /^(title|excerpt|body|image_alt)_/.test(k)) });
    }

    if (b.op === "fail") {
      const id = String(b.id || "");
      const { data: t } = await db.from("posts").select("tr_tries").eq("id", id).maybeSingle();
      if (!t) return json({ ok: false, error: "Article not found" }, 404);
      await db.from("posts").update({ tr_tries: ((t as any).tr_tries || 0) + 1, tr_note: String(b.note || "").slice(0, 300), tr_at: new Date().toISOString() }).eq("id", id);
      return json({ ok: true });
    }

    if (b.op === "run") {
      const { error } = await db.from("translate_runs").insert({
        started_at: b.started_at || new Date().toISOString(), worker: String(b.worker || "github").slice(0, 60), engine: String(b.engine || "").slice(0, 60),
        done: Math.max(0, Number(b.done) || 0), failed: Math.max(0, Number(b.failed) || 0), note: String(b.note || "").slice(0, 400),
      });
      if (error) throw new Error(error.message);
      return json({ ok: true });
    }
    return json({ ok: false, error: "Unknown op" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
