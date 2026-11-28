// Voice of Startup Bangladesh — news-prepare (Supabase Edge Function)
// Turns stories in Admin → News inbox into READY DRAFTS. Every minute (pg_cron) it takes ONE new story, checks whether the site already has it,
// and otherwise reads the story page with the same extractor as "Import from a link" (extract.ts is a copy of import-article's) and stores the
// prepared draft (title, summary, cover, text, picture links, source link) in news_inbox.draft. Nothing is saved to `posts` and nothing is published:
// "Review & publish" in Admin opens the article editor pre-filled with this draft.
// Duplicate check against the articles already on the site (table posts):
//   same source link            -> status "duplicate" (moved out of the way, can be moved back)
//   (almost) identical headline -> status "duplicate"
//   similar headline            -> stays in New, flagged "similar to <your article>" with a link
// Also picks the article TOPIC (topic.ts) and stores it in the draft (category, categoryFit, categoryWhy).
// Callers: the schedule (x-cron-secret) or a signed-in owner / active editor ({"id": "<story id>"} prepares that story right now).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { extract, absUrl } from "./extract.ts";
import { get, robotsAllows, okHostName } from "./net.ts";
import { pickTopic } from "./topic.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const TOPICS = ["funding", "founder", "business", "opportunity", "tech", "market", "events", "guide", "international", "interview", "lifestyle"];
const MAX_HTML = 14_000_000, MAX_TRIES = 3, DUP_AUTO = 0.8, DUP_FLAG = 0.5;

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

/* ---------- reading one story page (only hosts listed in news_sources are ever contacted; robots.txt is respected; see net.ts) ---------- */
async function getPage(url: string, allow: Set<string>): Promise<{ html: string; url: string; ct: string }> {
  const r = await get(url, allow, { ms: 20000, max: MAX_HTML, accept: "text/html,application/xhtml+xml" });
  if (r.status !== 200) throw new Error(`the site answered ${r.status}`);
  return { html: r.text, url: r.url, ct: r.ct };
}
/* a huge page is mostly inline scripts/styles: drop the code before parsing (JSON data blocks are kept — the story lives in one) */
function slim(html: string): string {
  if (html.length < 2_000_000) return html;
  return html.replace(/<script\b(?![^>]*(?:application\/(?:ld\+)?json|id=["']?static-page))[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<!--[\s\S]*?-->/g, "");
}

const decodeURIComponentSafe = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };

/* ---------- is it already on our site? ---------- */
const normUrl = (u: string) => {
  try { const x = new URL(u); let p = x.pathname; try { p = decodeURIComponent(p); } catch { /* keep */ } return (x.hostname.replace(/^www\./, "") + p.replace(/\/+$/, "")).toLowerCase(); } catch { return String(u || "").toLowerCase().replace(/\/+$/, ""); }
};
const toks = (t: string) => (String(t || "").toLowerCase().normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) || []).filter((w) => w.length > 1);
const bigr = (w: string[]) => { const s = w.join(""); const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
const jacc = (a: string[], b: string[]) => { const A = new Set(a), B = new Set(b); if (!A.size || !B.size) return 0; let i = 0; A.forEach((x) => { if (B.has(x)) i++; }); return i / (A.size + B.size - i); };
const dice = (a: Map<string, number>, b: Map<string, number>) => { let ta = 0, tb = 0, it = 0; a.forEach((v) => (ta += v)); b.forEach((v) => (tb += v)); if (!ta || !tb) return 0; a.forEach((v, k) => { const w = b.get(k); if (w) it += Math.min(v, w); }); return (2 * it) / (ta + tb); };
type Post = { id: string; title_bn: string | null; title_en: string | null; source_url: string | null; status: string };
type Dup = { kind: "same_link" | "similar"; score: number; post: Post; title: string };
function findDup(urls: string[], title: string, posts: Post[]): Dup | null {
  const nu = urls.filter(Boolean).map(normUrl);
  for (const p of posts) if (p.source_url && nu.includes(normUrl(p.source_url))) return { kind: "same_link", score: 1, post: p, title: p.title_bn || p.title_en || "" };
  const tt = toks(title); if (tt.length < 3) return null;
  const tb = bigr(tt); let best: Dup | null = null;
  for (const p of posts) for (const cand of [p.title_bn, p.title_en]) {
    if (!cand) continue; const ct = toks(cand); if (ct.length < 3) continue;
    const s = Math.max(jacc(tt, ct), dice(tb, bigr(ct)) - 0.15);
    if (s >= DUP_FLAG && (!best || s > best.score)) best = { kind: "similar", score: Math.round(s * 100) / 100, post: p, title: cand };
  }
  return best;
}

type Row = { id: string; url: string; title: string | null; status: string; prep_tries: number; section: string | null; subsection: string | null; keywords: string | null };
type Srcs = { allow: Set<string>; topic: Map<string, string> };

async function prepare(db: ReturnType<typeof createClient>, r: Row, posts: Post[], manual: boolean, sr: Srcs) {
  const patch: Record<string, unknown> = {};
  const dupPatch = (d: Dup) => ({ dup_kind: d.kind, dup_title: d.title.slice(0, 300), dup_post_id: d.post.id, dup_score: d.score });
  // 1) before any download: same link / same headline as an article we already have
  const d1 = findDup([r.url], r.title || "", posts);
  if (d1) { Object.assign(patch, dupPatch(d1)); if (!manual && (d1.kind === "same_link" || d1.score >= DUP_AUTO) && r.status === "new") patch.status = "duplicate"; }
  if (patch.status === "duplicate") { patch.prepared_at = new Date().toISOString(); patch.prep_note = d1!.kind === "same_link" ? "Already on your site (same source link)." : "Same headline as an article you already have."; await db.from("news_inbox").update(patch).eq("id", r.id); return { ok: true, duplicate: true }; }
  // 2) read the story page and build the draft
  let ex;
  try {
    if (!(await robotsAllows(r.url))) throw new Error("this website does not allow automatic reading of its pages (robots.txt) — open the link and write the article yourself");
    const pg = await getPage(r.url, sr.allow);
    if (pg.ct && !/html|xml/i.test(pg.ct)) throw new Error("not a web page");
    ex = { ...extract(slim(pg.html), pg.url), pageUrl: pg.url };
  } catch (e) {
    const m = (e as Error).message === "no-article" ? "could not find the article text on the page" : String((e as Error).message || e).slice(0, 160);
    const tries = (r.prep_tries || 0);
    await db.from("news_inbox").update({ prep_note: "Could not prepare: " + m, ...(tries >= MAX_TRIES || manual ? { prepared_at: new Date().toISOString() } : {}) }).eq("id", r.id);
    return { ok: false, error: m };
  }
  const canon = ex.canonical && absUrl(ex.canonical, ex.pageUrl) ? absUrl(ex.canonical, ex.pageUrl) : ex.pageUrl;
  // 3) check again with the real headline / canonical address (the sitemap sometimes had none)
  const d2 = findDup([r.url, canon], ex.title, posts);
  if (d2 && (!d1 || d2.score > d1.score)) Object.assign(patch, dupPatch(d2));
  const dd = d2 && (!d1 || d2.score > d1.score) ? d2 : d1;
  if (dd && !manual && (dd.kind === "same_link" || dd.score >= DUP_AUTO) && r.status === "new") { patch.status = "duplicate"; patch.prep_note = dd.kind === "same_link" ? "Already on your site (same source link)." : "Same headline as an article you already have."; patch.prepared_at = new Date().toISOString(); await db.from("news_inbox").update(patch).eq("id", r.id); return { ok: true, duplicate: true }; }
  const draft = { ok: true, lang: ex.lang, title: ex.title, excerpt: ex.excerpt, markdown: ex.markdown, cover: ex.cover, coverAlt: ex.coverAlt, author: ex.author, siteName: ex.siteName,
    sourceUrl: canon, publishedAt: ex.publishedAt, images: ex.images.slice(0, 14), pageUrl: ex.pageUrl, preparedAt: new Date().toISOString() };
  const tp = pickTopic({ title: ex.title || r.title || "", keywords: r.keywords || "", text: ex.markdown || ex.excerpt || "", subsection: r.subsection ? decodeURIComponentSafe(r.subsection) : null, sourceTopic: sr.topic.get(r.section || "") || null }, TOPICS);
  Object.assign(draft, { category: tp.id, categoryFit: tp.fit, categoryWhy: tp.why });
  patch.draft = draft; patch.prepared_at = new Date().toISOString(); patch.prep_note = null;
  if (!r.title && ex.title) patch.title = ex.title;
  await db.from("news_inbox").update(patch).eq("id", r.id);
  return { ok: true, ready: true, similar: dd && dd.kind === "similar" ? { title: dd.title, score: dd.score } : null };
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
    if (tok) {
      const { data: u } = await db.auth.getUser(tok); const user = u?.user;
      if (user) {
        if ((user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true;
        else { const { data: t } = await db.from("admin_team").select("user_id").eq("user_id", user.id).eq("active", true).eq("role", "editor").limit(1); allowed = !!(t && t.length); }
      }
    }
  }
  if (!allowed) return json(req, { ok: false, error: "Not allowed" }, 403);

  const body = await req.json().catch(() => ({})) as { id?: string };
  const cols = "id,url,title,status,prep_tries,section,subsection,keywords";
  let row: Row | null = null, manual = false;
  if (body.id && /^[0-9a-f-]{36}$/i.test(body.id)) {
    const { data } = await db.from("news_inbox").select(cols).eq("id", body.id).maybeSingle(); row = data as Row | null; manual = true;
    if (!row) return json(req, { ok: false, error: "Story not found" }, 404);
  } else {
    const since = new Date(Date.now() - 3 * 864e5).toISOString();
    const { data } = await db.from("news_inbox").select(cols).eq("status", "new").is("prepared_at", null).lt("prep_tries", MAX_TRIES).gte("found_at", since).order("found_at", { ascending: false }).limit(1);
    row = (data && data[0]) as Row | null;
    if (!row) return json(req, { ok: true, idle: true });
    // claim it (another run may be working on the same story)
    const { data: c } = await db.from("news_inbox").update({ prep_tries: row.prep_tries + 1 }).eq("id", row.id).eq("prep_tries", row.prep_tries).is("prepared_at", null).select("id");
    if (!c || !c.length) return json(req, { ok: true, busy: true });
    row.prep_tries += 1;
  }
  const { data: sRows } = await db.from("news_sources").select("section,host,topic");
  const sr: Srcs = { allow: new Set<string>(), topic: new Map<string, string>() };
  for (const x of (sRows || []) as { section: string; host: string | null; topic: string | null }[]) { if (x.host && okHostName(x.host)) sr.allow.add(x.host); if (x.topic) sr.topic.set(x.section, x.topic); }
  const { data: posts } = await db.from("posts").select("id,title_bn,title_en,source_url,status").limit(5000);
  try { return json(req, await prepare(db, row, (posts as Post[]) || [], manual, sr)); }
  catch (e) { await db.from("news_inbox").update({ prep_note: "Could not prepare: " + String((e as Error).message || e).slice(0, 160) }).eq("id", row.id); return json(req, { ok: false, error: String((e as Error).message || e).slice(0, 200) }); }
});
