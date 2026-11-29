// Voice of Startup Bangladesh — news-collect (Supabase Edge Function)
// Fills Admin → News inbox. Every 30 minutes (pg_cron) it reads the publisher's PUBLIC sitemaps
// (news_sitemap.xml = last two days with headlines, sitemap-daily-* = every story of a day) and saves
// headline + link + section + time + picture link for each NEW story of the sections switched on in `news_sources`.
// It never copies article text and never publishes anything: people review the list and write their own article.
// Callers: the schedule (x-cron-secret header, checked in the database vault) or a signed-in owner / active editor ("Check now").
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { get, robotsAllows, parseFeed, parseSitemapAny, underPrefix, looksLikeStory, tag, txt, sameSite, okHostName, type Entry } from "./net.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const MAX_XML = 6_000_000, ENRICH_PER_RUN = 8, MAX_PAGE = 600_000, MAX_AGE_DAYS = 3, PER_SOURCE = 40, BUDGET_MS = 110_000;

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

/* ---------- reading public pages (only hosts listed in news_sources are ever contacted; see net.ts) ---------- */
async function getText(url: string, ms: number, max: number, allow: Set<string>): Promise<string> {
  const r = await get(url, allow, { ms, max }); if (r.status !== 200) throw new Error(`answered ${r.status}`); return r.text;
}
const cleanTitle = (t: string) => t.replace(/\s*[|\-–—]\s*(Prothom Alo|প্রথম আলো)\s*$/i, "").trim().slice(0, 400);

type Item = { site: string; url: string; title: string; date: string; keywords: string; img: string; cap: string; section: string; sub: string | null };
type Src = { id: string; site: string; section: string; method: string; host: string | null; feed_url: string | null; path_prefix: string | null };

/* Prothom Alo style sitemaps (Quintype): the first part of the address IS the section */
function parseQuintype(xml: string, host: string, site: string, active: Set<string>): Item[] {
  const out: Item[] = []; const re = /<url>([\s\S]*?)<\/url>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const b = m[1]; const loc = tag(b, "loc"); if (!loc) continue;
    let u: URL; try { u = new URL(loc); } catch { continue; }
    if (u.protocol !== "https:" || !sameSite(u.hostname, host)) continue;
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs.length < 2 || !active.has(segs[0])) continue;
    const imgBlock = b.match(/<image:image>([\s\S]*?)<\/image:image>/);
    const caps = Array.from(b.matchAll(/<image:caption>([\s\S]*?)<\/image:caption>/g)).map((x) => txt(x[1])).filter(Boolean);
    const img = imgBlock ? tag(imgBlock[1], "image:loc") : "";
    const date = tag(b, "news:publication_date") || tag(b, "lastmod");
    out.push({
      site, url: u.origin + u.pathname, title: cleanTitle(tag(b, "news:title")), date, keywords: tag(b, "news:keywords").slice(0, 500),
      img: /^https:\/\//i.test(img) ? img : "", cap: (caps[0] || "").slice(0, 300), section: segs[0], sub: segs.length >= 3 ? segs[1].slice(0, 60) : null,
    });
  }
  return out;
}

/* a story page, only to find its headline when the feed / sitemap did not carry one */
async function pageTitle(url: string, allow: Set<string>): Promise<{ title: string; img: string }> {
  const html = await getText(url, 12000, MAX_PAGE, allow);
  const meta = (p: string) => {
    const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)["']`, "i")) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, "i"));
    return a ? txt(a[1]) : "";
  };
  let t = meta("og:title") || meta("twitter:title");
  if (!t) { const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i); t = m ? txt(m[1]) : ""; }
  const img = meta("og:image");
  return { title: cleanTitle(t), img: /^https:\/\//i.test(img) ? img : "" };
}

/* ---- one reader per kind of source ---- */
async function readQuintype(host: string, site: string, sections: string[], note: string[]): Promise<{ items: Item[]; scanned: number }> {
  const allow = new Set([host]); const active = new Set(sections);
  const files: string[] = [`https://${host}/news_sitemap.xml`];
  try {
    const idx = await getText(`https://${host}/sitemap/sitemap.xml`, 15000, 2_000_000, allow);
    const daily = Array.from(idx.matchAll(/<loc>\s*([^<\s]*sitemap-daily-\d{4}-\d{2}-\d{2}\.xml)\s*<\/loc>/g)).map((m) => m[1]).sort().reverse().slice(0, 2);
    files.push(...daily);
  } catch (e) { note.push(`${host} index: ` + (e as Error).message); }
  const found = new Map<string, Item>(); let scanned = 0;
  for (const f of files) {
    try {
      const xml = await getText(f, 25000, MAX_XML, allow);
      for (const it of parseQuintype(xml, host, site, active)) {
        const old = found.get(it.url);
        if (!old) found.set(it.url, it);
        else { if (!old.title && it.title) old.title = it.title; if (!old.img && it.img) { old.img = it.img; old.cap = old.cap || it.cap; } if (it.title && it.date) old.date = it.date; if (!old.keywords) old.keywords = it.keywords; }
      }
      scanned += 1;
    } catch (e) {
      /* today's daily sitemap may not exist yet (404) — harmless, the other sitemaps already cover it */
      const m = (e as Error).message;
      if (!(m === "answered 404" && /sitemap-daily-/.test(f))) note.push(f.split("/").pop() + ": " + m);
    }
  }
  if (!scanned) throw new Error(`none of the sitemaps of ${host} could be read (` + note.join("; ") + ")");
  return { items: Array.from(found.values()), scanned };
}

/* an RSS/Atom feed or a plain sitemap added by the owner */
async function readGeneric(s: Src): Promise<Item[]> {
  const host = s.host || ""; if (!host || !okHostName(host) || !s.feed_url) throw new Error("the source is not set up correctly");
  const allow = new Set([host]);
  if (!(await robotsAllows(s.feed_url))) throw new Error("the website's robots.txt does not allow automatic reading of this address");
  const r = await get(s.feed_url, allow, { ms: 20000, max: MAX_XML }); if (r.status !== 200) throw new Error(`answered ${r.status}`);
  let ents: Entry[] = [];
  if (s.method === "feed") { const f = parseFeed(r.text, r.url); if (!f) throw new Error("the address no longer returns a feed"); ents = f; }
  else {
    const p = parseSitemapAny(r.text, r.url); if (!p) throw new Error("the address no longer returns a sitemap");
    ents = p.entries;
    if (p.children.length) {
      const kids = p.children.filter((c) => { try { return sameSite(new URL(c.url).hostname, host); } catch { return false; } }).sort((a, b) => (b.last || b.url).localeCompare(a.last || a.url)).slice(0, 2);
      for (const k of kids) { try { const rr = await get(k.url, allow, { ms: 20000, max: MAX_XML }); if (rr.status === 200) { const pp = parseSitemapAny(rr.text, rr.url); if (pp) ents.push(...pp.entries); } } catch { /* next file */ } }
    }
  }
  const cutoff = Date.now() - MAX_AGE_DAYS * 864e5;
  const mine = ents.filter((e) => sameSite(new URL(e.url).hostname, host) && underPrefix(e.url, s.path_prefix || "") && looksLikeStory(e.url) && (() => { const t = Date.parse(e.date); return isNaN(t) || t >= cutoff; })());
  mine.sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return mine.slice(0, PER_SOURCE).map((e) => ({ site: s.site, url: e.url, title: e.title.slice(0, 400), date: e.date, keywords: e.keywords, img: e.img, cap: e.cap, section: s.section, sub: null }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  /* who is calling: the schedule, the owner, or an active editor */
  let allowed = false, byHand = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("news_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) {
      const { data: u } = await db.auth.getUser(tok); const user = u?.user;
      if (user) {
        if ((user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true;
        else { const { data: t } = await db.from("admin_team").select("user_id").eq("user_id", user.id).eq("active", true).eq("role", "editor").limit(1); allowed = !!(t && t.length); }
        byHand = allowed;
      }
    }
  }
  if (!allowed) return json(req, { ok: false, error: "Not allowed" }, 403);

  /* "Check now" pressed twice in a row: do not hit the publishers again */
  const { data: run } = await db.from("news_run").select("last_run_at").eq("id", 1).maybeSingle();
  if (byHand && run?.last_run_at && Date.now() - new Date(run.last_run_at).getTime() < 45_000) return json(req, { ok: true, skipped: true, note: "Just checked a moment ago." });

  const t0 = Date.now();
  const note: string[] = []; let scanned = 0, added = 0, titled = 0, seen = 0, ok = true;
  try {
    const { data: srcAll, error: se } = await db.from("news_sources").select("id,site,section,method,host,feed_url,path_prefix,active,last_checked_at").order("last_checked_at", { ascending: true, nullsFirst: true });
    if (se) throw new Error("could not read the source list: " + se.message);
    const all = (srcAll || []) as (Src & { active: boolean })[];
    const active = all.filter((s) => s.active);
    if (!active.length) { await db.from("news_run").update({ last_run_at: new Date().toISOString(), last_ok: true, last_note: "No source is switched on.", last_scanned: 0, last_added: 0 }).eq("id", 1); return json(req, { ok: true, added: 0, note: "No source is switched on." }); }
    const allowHosts = new Set<string>(all.map((s) => s.host || "").filter((h) => h && okHostName(h)));

    const items = new Map<string, Item>();
    const stat = new Map<string, { found: number; err: string | null }>();   // per source id
    /* 1) Prothom Alo style sources: one read per website covers all its sections */
    const qGroups = new Map<string, Src[]>();
    for (const s of active) if (s.method === "quintype" && s.host) qGroups.set(s.host, [...(qGroups.get(s.host) || []), s]);
    for (const [host, list] of qGroups) {
      try {
        const r = await readQuintype(host, list[0].site, list.map((s) => s.section), note); scanned += r.scanned;
        for (const it of r.items) { const old = items.get(it.url); if (!old) items.set(it.url, it); }
        for (const s of list) stat.set(s.id, { found: r.items.filter((i) => i.section === s.section).length, err: null });
      } catch (e) { ok = false; note.push((e as Error).message); for (const s of list) stat.set(s.id, { found: 0, err: (e as Error).message.slice(0, 200) }); }
    }
    /* 2) feeds and sitemaps added by the owner (a few at a time, least recently checked first) */
    const gen = active.filter((s) => s.method !== "quintype");
    for (let i = 0; i < gen.length; i += 3) {
      if (Date.now() - t0 > BUDGET_MS) { note.push(`${gen.length - i} source(s) left for the next check`); break; }
      await Promise.all(gen.slice(i, i + 3).map(async (s) => {
        try { const its = await readGeneric(s); scanned += 1; for (const it of its) if (!items.has(it.url)) items.set(it.url, it); stat.set(s.id, { found: its.length, err: null }); }
        catch (e) { const m = String((e as Error).message || e).slice(0, 200); note.push(`${s.host || s.section}: ${m}`); stat.set(s.id, { found: 0, err: m }); }
      }));
    }
    seen = items.size;
    if (!scanned) throw new Error("no source could be read (" + note.join("; ") + ")");

    /* 3) what we already have (recent rows) */
    const since = new Date(Date.now() - 6 * 864e5).toISOString();
    const { data: have, error: he } = await db.from("news_inbox").select("url,title,title_tries,image_url").gte("found_at", since).limit(5000);
    if (he) throw new Error("could not read the inbox: " + he.message);
    const known = new Map<string, { title: string | null; title_tries: number; image_url: string | null }>((have || []).map((r: any) => [r.url, r]));

    /* 4) add new stories (the unique address makes a repeat harmless) */
    const fresh = Array.from(items.values()).filter((it) => !known.has(it.url));
    for (let i = 0; i < fresh.length; i += 100) {
      const rows = fresh.slice(i, i + 100).map((it) => ({
        site: it.site, section: it.section, subsection: it.sub, url: it.url, title: it.title || null, keywords: it.keywords || null,
        image_url: it.img || null, image_caption: it.cap || null, published_at: it.date && !isNaN(Date.parse(it.date)) ? new Date(it.date).toISOString() : null,
      }));
      const { data: ins, error: ie } = await db.from("news_inbox").upsert(rows, { onConflict: "url", ignoreDuplicates: true }).select("id");
      if (ie) throw new Error("could not save new stories: " + ie.message);
      added += (ins || []).length;
    }
    /* stories saved earlier without a headline: the feed / sitemap may carry it now */
    for (const it of items.values()) {
      const k = known.get(it.url); if (!k) continue;
      const patch: Record<string, unknown> = {};
      if (!k.title && it.title) patch.title = it.title;
      if (!k.image_url && it.img) { patch.image_url = it.img; patch.image_caption = it.cap || null; }
      if (Object.keys(patch).length) { await db.from("news_inbox").update(patch).eq("url", it.url); if (patch.title) titled += 1; }
    }

    /* 5) a few stories still without a headline: read the story page head */
    const { data: need } = await db.from("news_inbox").select("id,url,title_tries").is("title", null).lt("title_tries", 4).order("found_at", { ascending: false }).limit(ENRICH_PER_RUN);
    for (const r of need || []) {
      let t = "", img = "";
      try { const p = await pageTitle(r.url, allowHosts); t = p.title; img = p.img; } catch (e) { note.push("page: " + (e as Error).message); }
      const patch: Record<string, unknown> = { title_tries: (r.title_tries || 0) + 1 };
      if (t) { patch.title = t; titled += 1; }
      if (img) patch.image_url = img;
      await db.from("news_inbox").update(patch).eq("id", r.id);
    }
    /* 6) tell each source how its check went */
    const now = new Date().toISOString();
    for (const [id, st] of stat) await db.from("news_sources").update({ last_checked_at: now, last_found: st.found, last_error: st.err }).eq("id", id);
  } catch (e) { ok = false; note.push((e as Error).message); }

  const summary = (ok ? `${added} new` + (seen ? ` (${seen} stories on the sites, ${Math.max(0, seen - added)} already in the list)` : "") + (titled ? `, ${titled} headlines filled in` : "") : "problem") + (note.length ? " · " + note.join("; ").slice(0, 300) : "");
  await db.from("news_run").update({ last_run_at: new Date().toISOString(), last_ok: ok, last_note: summary, last_scanned: scanned, last_added: added }).eq("id", 1);
  return json(req, { ok, added, titled, scanned, note });
});
