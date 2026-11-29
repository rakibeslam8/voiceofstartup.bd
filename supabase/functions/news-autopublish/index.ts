// Voice of Startup Bangladesh — news-autopublish (Supabase Edge Function)
// Runs every minute (pg_cron) ONLY while the owner has switched "Auto-publish" on (Admin -> News inbox) and a ready draft is waiting.
// Publishes ONE ready draft per run as a normal article, doing what a person does in "Review & publish":
//   pictures copied into our own storage (post-images), cover = first picture, other language translated (same translator as the editor),
//   topic from the draft (news-prepare picked it), source link + site name kept, published now, NO push notification (push_sent_at is set).
// Rules: only stories FOUND AFTER the switch was turned on; duplicates and "similar" stories are never auto-published (they stay in New);
// daily limit (news_run.auto_max_per_day); 3 tries per story, then it stays in New with the reason shown; nothing is ever deleted.
// Callers: the schedule (x-cron-secret) or the signed-in owner. Nothing here can be reached by editors or visitors.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { fetchPicture } from "./img.ts";
import "./translate.js";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const TOPICS = ["funding", "founder", "business", "opportunity", "tech", "market", "events", "guide", "international", "interview", "lifestyle"];
const MAX_TRIES = 3, MIN_CHARS = 200, MAX_PICS = 14;
// deno-lint-ignore no-explicit-any
const TR = (globalThis as any).VOSB_TR;

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

const slugify = (t: string) => String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/g, "");
const rnd = (n = 3) => Math.random().toString(36).slice(2, 2 + n);
const plainExcerpt = (md: string) => {
  const t = String(md || "").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/^[#>\-\d.\s*]+/gm, "").replace(/[*_]/g, "").replace(/\s+/g, " ").trim();
  if (t.length <= 220) return t;
  const cut = t.slice(0, 220); const i = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("।"), cut.lastIndexOf("."));
  return (i > 120 ? cut.slice(0, i) : cut).trim() + "…";
};
class Skip extends Error {}

// deno-lint-ignore no-explicit-any
async function publishOne(db: any, row: any, dry = false) {
  const d = row.draft;
  if (!d || !d.ok || !String(d.markdown || "").trim()) throw new Skip("no ready draft");
  const L: "bn" | "en" = d.lang === "en" ? "en" : "bn", O: "bn" | "en" = L === "bn" ? "en" : "bn";
  let md = String(d.markdown || "");
  if (md.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim().length < MIN_CHARS) throw new Skip("the text is too short to publish automatically");

  // already on the site? (another run, or published by hand a moment ago)
  const srcUrl = String(d.sourceUrl || row.url);
  const { data: same } = await db.from("posts").select("id,title_bn,title_en").in("source_url", Array.from(new Set([row.url, srcUrl]))).limit(1);
  if (same && same.length && dry) return { duplicate: true, dry: true };
  if (same && same.length) {
    await db.from("news_inbox").update({ status: "duplicate", dup_kind: "same_link", dup_post_id: same[0].id, dup_title: (same[0].title_bn || same[0].title_en || "").slice(0, 300), dup_score: 1, auto_note: null }).eq("id", row.id);
    return { duplicate: true };
  }

  // 1) pictures -> our own storage (3 at a time); a picture that cannot be copied is simply left out
  const pics = Array.from(new Set([d.cover, ...(Array.isArray(d.images) ? d.images : [])].filter((x: unknown) => typeof x === "string" && x))).slice(0, MAX_PICS) as string[];
  const got = new Map<string, string>(); let k = 0; const why = new Set<string>();
  const dt = new Date(), folder = `import/${dt.getUTCFullYear()}/${String(dt.getUTCMonth() + 1).padStart(2, "0")}`;
  const worker = async () => {
    while (k < pics.length) {
      const u = pics[k++];
      try {
        const p = await fetchPicture(u, d.pageUrl || row.url);
        const path = `${folder}/${Date.now().toString(36)}${rnd(4)}.${p.ext}`;
        const { error } = await db.storage.from("post-images").upload(path, p.bytes, { contentType: p.type, cacheControl: "31536000", upsert: false });
        if (error) throw error;
        got.set(u, `${URL_}/storage/v1/object/public/post-images/${path}`);
      } catch (e) { why.add(String((e as Error).message || e).slice(0, 60)); }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  md = md.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, u) => (got.has(u) ? `![${alt}](${got.get(u)})` : "")).replace(/\n{3,}/g, "\n\n").trim();
  let cover = got.get(d.cover) || "", coverAlt = String(d.coverAlt || "");
  // the first picture of the story is the cover and must not stay inside the text
  const lead = md.match(/!\[([^\]]*)\]\(([^)\s]+)\)/);
  if (lead && (!cover || lead[2] === cover)) { if (!cover) cover = lead[2]; if (!coverAlt) coverAlt = lead[1]; md = (md.slice(0, lead.index) + md.slice(lead.index! + lead[0].length)).replace(/ {2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim(); }

  // 2) the other language: one quick try with the same translator as the editor. The free translators often block server addresses, so this is only a bonus:
  //    if it fails the article is published AT ONCE in its own language and the translation worker (GitHub, tools/translate_worker.mjs, every 15 minutes)
  //    adds the other language a few minutes later. Nothing waits and nothing is retried here.
  const titleL = String(d.title || row.title || "").replace(/\s+/g, " ").trim();
  if (!titleL) throw new Skip("no headline");
  const excerptL = String(d.excerpt || "").trim() || plainExcerpt(md);
  let titleO = "", bodyO = "", excerptO = "", altO = "", translated = false, note = "";
  try {
    if (!TR) throw new Error("translator not loaded");
    const quick = { fetch: (u: string, i?: RequestInit) => fetch(u, { ...(i || {}), signal: AbortSignal.timeout(8000) }) };
    titleO = await TR.headline(titleL, L, O, quick);
    bodyO = await TR.markdown(md, L, O, quick);
    excerptO = (await TR.title(excerptL, L, O, quick)).slice(0, 300) || plainExcerpt(bodyO);
    altO = coverAlt ? String(await TR.title(coverAlt, L, O, quick)).slice(0, 160) : "";
    translated = true;
  } catch (_e) {
    titleO = ""; bodyO = ""; excerptO = ""; altO = "";
    note = `Published in ${L === "bn" ? "Bangla" : "English"} first; the ${L === "bn" ? "English" : "Bangla"} version is added automatically by the translation worker.`;
  }

  // 3) the article
  const titleEn = L === "en" ? titleL : titleO;
  const baseSlug = slugify(titleEn) || ("post-" + Date.now().toString(36) + rnd());
  let slug = baseSlug;
  for (let i = 0; i < 6; i++) { const { data: x } = await db.from("posts").select("id").eq("slug", slug).limit(1); if (!x || !x.length) break; slug = baseSlug.slice(0, 64) + "-" + rnd(); }
  const T = (l: string, a: string, b: string) => (l === L ? a : b);
  const altL = coverAlt.slice(0, 300);
  const nowIso = new Date().toISOString();
  // every 5th automatically published article becomes the homepage top story (only if it has a cover picture; otherwise the next one with a cover takes the slot)
  let feat = false, featN = 0;
  if (!dry && cover) {
    const { count: kPub } = await db.from("news_inbox").select("id", { count: "exact", head: true }).not("auto_post_id", "is", null);
    const { data: rn } = await db.from("news_run").select("auto_feat_n").eq("id", 1).maybeSingle();
    featN = Number(rn?.auto_feat_n) || 0;
    feat = featN < Math.floor(((kPub || 0) + 1) / 5);
  }
  const post = {
    slug, category: TOPICS.includes(d.category) ? d.category : "business", status: dry ? "draft" : "published", publish_at: nowIso, featured: feat,
    title_bn: T("bn", titleL, titleO), title_en: T("en", titleL, titleO),
    excerpt_bn: T("bn", excerptL.slice(0, 300), excerptO), excerpt_en: T("en", excerptL.slice(0, 300), excerptO),
    body_bn: T("bn", md, bodyO), body_en: T("en", md, bodyO),
    source: String(d.siteName || "").slice(0, 80) || "VOSB", source_url: srcUrl, author: String(d.author || "").trim().slice(0, 80) || "VOSB Desk",
    image_url: cover || null, image_alt_bn: T("bn", altL, altO), image_alt_en: T("en", altL, altO), image_alt: altL || altO,
    auto_translated_bn: O === "bn" && translated, auto_translated_en: O === "en" && translated,
    push_sent_at: nowIso,   // auto-published articles do not send a push notification to subscribers
  };
  const ins = await db.from("posts").insert(post).select("id,slug").single();
  if (ins.error) throw new Error("could not save the article: " + String(ins.error.message || ins.error).slice(0, 120));
  if (dry) return { dry: true, saved_as_draft: true, post_id: ins.data.id, slug: ins.data.slug, translated, pictures: `${got.size}/${pics.length}`, cover: !!cover, note, why: [...why] };
  const pnote = [note, pics.length && got.size < pics.length ? `${pics.length - got.size} of ${pics.length} pictures could not be copied (${[...why][0] || "unknown reason"}).` : ""].filter(Boolean).join(" ");
  await db.from("news_inbox").update({ status: "used", handled_by: "auto-publish", handled_at: nowIso, auto_post_id: ins.data.id, auto_at: nowIso, auto_note: pnote || null }).eq("id", row.id);
  if (feat) await db.from("news_run").update({ auto_feat_n: featN + 1 }).eq("id", 1);
  return { published: true, top_story: feat, slug: ins.data.slug, translated, pictures: `${got.size}/${pics.length}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  let allowed = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("news_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); const user = u?.user; if (user && (user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true; }
  }
  if (!allowed) return json(req, { ok: false, error: "Not allowed" }, 403);

  // owner/test only: {dry:true,id} runs the whole pipeline for one story but saves the article as a DRAFT (not visible to readers) and leaves the story untouched
  const body = await req.json().catch(() => ({})) as { dry?: boolean; id?: string };
  if (body.dry && body.id && /^[0-9a-f-]{36}$/i.test(body.id)) {
    const { data: one } = await db.from("news_inbox").select("id,url,title,draft,auto_tries").eq("id", body.id).maybeSingle();
    if (!one) return json(req, { ok: false, error: "Story not found" }, 404);
    one.auto_tries = 1;
    try { return json(req, { ok: true, ...(await publishOne(db, one, true)) }); } catch (e) { return json(req, { ok: false, error: String((e as Error).message || e).slice(0, 300) }); }
  }

  // the switch is checked on EVERY run: switching it off stops publishing at once
  const { data: run } = await db.from("news_run").select("auto_publish,auto_since,auto_max_per_day").eq("id", 1).maybeSingle();
  if (!run || !run.auto_publish || !run.auto_since) return json(req, { ok: true, off: true });

  const { count } = await db.from("news_inbox").select("id", { count: "exact", head: true }).not("auto_post_id", "is", null).gte("auto_at", new Date(Date.now() - 864e5).toISOString());
  if ((count || 0) >= run.auto_max_per_day) return json(req, { ok: true, capped: true, published24h: count });

  const { data: cand } = await db.from("news_inbox").select("id,url,title,draft,auto_tries").eq("status", "new").not("draft", "is", null).is("dup_kind", null)
    .lt("auto_tries", MAX_TRIES).gte("found_at", run.auto_since).order("found_at", { ascending: false }).limit(1);
  const row = cand && cand[0]; if (!row) return json(req, { ok: true, idle: true });
  const { data: c } = await db.from("news_inbox").update({ auto_tries: row.auto_tries + 1 }).eq("id", row.id).eq("auto_tries", row.auto_tries).eq("status", "new").select("id");
  if (!c || !c.length) return json(req, { ok: true, busy: true });
  row.auto_tries += 1;

  try {
    const r = await publishOne(db, row);
    await db.from("news_run").update({ auto_last_at: new Date().toISOString(), auto_last_note: r.published ? `Published${r.top_story ? " (★ top story)" : ""}: ${row.title || r.slug}`.slice(0, 200) : "Skipped a duplicate" }).eq("id", 1);
    return json(req, { ok: true, ...r });
  } catch (e) {
    const m = String((e as Error).message || e).slice(0, 200);
    const final = e instanceof Skip || row.auto_tries >= MAX_TRIES;
    await db.from("news_inbox").update({ auto_note: "Auto-publish " + (final ? "could not publish this story: " : "problem (will retry): ") + m, ...(e instanceof Skip ? { auto_tries: MAX_TRIES } : {}) }).eq("id", row.id);
    if (final) await db.from("news_run").update({ auto_last_at: new Date().toISOString(), auto_last_note: ("Could not publish a story: " + m).slice(0, 200) }).eq("id", 1);
    return json(req, { ok: false, error: m });
  }
});
