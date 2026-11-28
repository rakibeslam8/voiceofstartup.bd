// Voice of Startup Bangladesh — news-source-check (Supabase Edge Function)
// OWNER ONLY. Admin → News inbox → "Add a news source": the owner pastes a website / section address and this function finds out HOW the
// site can be read automatically, WITHOUT saving anything: its RSS/Atom feed, or its sitemap (or the Prothom Alo style sitemap for sites
// we already read). It returns a preview (how many stories, sample headlines, whether the article text can be extracted, a suggested topic).
// The owner then presses "Add this source" (database function news_source_add).
// Only public pages of the pasted website are read: https only, no IP addresses, robots.txt respected.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { get, okHostName, sameSite, robotsAllows, parseFeed, parseSitemapAny, underPrefix, looksLikeStory, txt, tag, type Entry } from "./net.ts";
import { extract } from "./extract.ts";
import { pickTopic } from "./topic.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const TOPICS = ["funding", "founder", "business", "opportunity", "tech", "market", "events", "guide", "international", "interview", "lifestyle"];

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

type Trial = { ok: boolean; words: number; pictures: number; title: string; lang?: string; note?: string };
type Option = { method: "feed" | "sitemap" | "quintype"; feed_url: string; path_prefix: string; count: number; sample: { title: string; url: string; date: string }[]; note: string; trial?: Trial };
const cap = (s: string) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

async function tryFeed(u: string, allow: Set<string>): Promise<Entry[] | null> {
  try { const r = await get(u, allow, { ms: 12000, max: 2_000_000 }); if (r.status !== 200) return null; return parseFeed(r.text, r.url); } catch { return null; }
}
/** read a sitemap; for an index file read the 2 newest child files */
async function trySitemap(u: string, allow: Set<string>): Promise<Entry[] | null> {
  try {
    const r = await get(u, allow, { ms: 15000, max: 6_000_000 }); if (r.status !== 200) return null;
    const p = parseSitemapAny(r.text, r.url); if (!p) return null;
    if (!p.children.length) return p.entries;
    const kids = p.children.filter((c) => sameSite(new URL(c.url).hostname, [...allow][0])).sort((a, b) => (b.last || b.url).localeCompare(a.last || a.url)).slice(0, 2);
    const all: Entry[] = [];
    for (const k of kids) { try { const rr = await get(k.url, allow, { ms: 15000, max: 6_000_000 }); if (rr.status === 200) { const pp = parseSitemapAny(rr.text, rr.url); if (pp) all.push(...pp.entries); } } catch { /* next */ } }
    return all.length ? all : null;
  } catch { return null; }
}
const stamp = (e: Entry) => { const t = Date.parse(e.date); return isNaN(t) ? 0 : t; };
const newestFirst = (a: Entry[]) => [...a].sort((x, y) => stamp(y) - stamp(x));
const sampleOf = (a: Entry[]) => newestFirst(a).slice(0, 5).map((e) => ({ title: e.title || decodeURIComponent(new URL(e.url).pathname.split("/").filter(Boolean).pop() || e.url).replace(/[-_]+/g, " ").slice(0, 120), url: e.url, date: e.date }));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = tok ? await db.auth.getUser(tok) : { data: { user: null } };
  const user = u?.user;
  if (!user || (user.email || "").toLowerCase() !== ADMIN_EMAIL || user.id !== ADMIN_ID) return json(req, { ok: false, error: "Only the owner can add news sources." }, 403);

  const body = await req.json().catch(() => ({})) as { url?: string };
  let raw = String(body.url || "").trim(); if (!raw) return json(req, { ok: false, error: "Paste a website or section address first." });
  if (!/^[a-z]+:\/\//i.test(raw)) raw = "https://" + raw;
  let page: URL; try { page = new URL(raw); } catch { return json(req, { ok: false, error: "That does not look like a web address." }); }
  if (page.protocol !== "https:") return json(req, { ok: false, error: "Only https:// addresses can be added." });
  if (!okHostName(page.hostname)) return json(req, { ok: false, error: "That website address is not allowed." });
  const host = page.hostname, origin = page.origin;
  let prefix = page.pathname.replace(/\/+$/, ""); if (prefix === "/") prefix = "";
  const allow = new Set([host]);
  const options: Option[] = []; const notes: string[] = [];

  try {
    /* robots.txt first: if the site does not want automatic readers here, stop */
    if (!(await robotsAllows(page.href))) return json(req, { ok: false, error: "This website's robots.txt asks automatic readers to stay away from this address, so it cannot be added." });

    /* sites we already read with the Prothom Alo style reader */
    const { data: qs } = await db.from("news_sources").select("host,feed_url").eq("method", "quintype");
    const q = (qs || []).find((x: { host: string }) => x.host && sameSite(x.host, host));
    if (q) {
      const seg = prefix.split("/").filter(Boolean)[0];
      if (!seg) return json(req, { ok: false, error: "This site is already followed through its sections. Paste a section address, for example " + origin + "/technology" });
      const ents = await trySitemap((q as { feed_url: string }).feed_url || `${origin}/news_sitemap.xml`, new Set([q.host]));
      const mine = (ents || []).filter((e) => underPrefix(e.url, "/" + seg));
      options.push({ method: "quintype", feed_url: (q as { feed_url: string }).feed_url || `${origin}/news_sitemap.xml`, path_prefix: "/" + seg, count: mine.length, sample: sampleOf(mine), note: mine.length ? "Read like the other sections of this website." : "No story from this section in the recent sitemap — it may be empty right now, or the name may be wrong." });
    } else {
      /* 2) the page itself, to find feed links and the site name */
      let html = "", siteName = "", pageTitle = "";
      try {
        const r = await get(page.href, allow, { ms: 15000, max: 900_000, accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5" });
        if (r.status >= 400) notes.push(`The page answered ${r.status}.`);
        html = r.text;
        const asFeed = parseFeed(html, r.url);
        if (asFeed && asFeed.length) options.push({ method: "feed", feed_url: r.url, path_prefix: "", count: asFeed.length, sample: sampleOf(asFeed), note: "This address is itself a feed." });
        else {
          const asMap = parseSitemapAny(html, r.url);
          if (asMap && asMap.entries.length) { const e = asMap.entries.filter((x) => looksLikeStory(x.url)); options.push({ method: "sitemap", feed_url: r.url, path_prefix: "", count: e.length, sample: sampleOf(e), note: "This address is itself a sitemap." }); }
        }
        const og = html.match(/<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*property=["']og:site_name["']/i);
        siteName = og ? txt(og[1]) : ""; pageTitle = tag(html, "title");
      } catch (e) { notes.push("Could not open the page: " + (e as Error).message); }

      if (!options.length) {
        /* 3) RSS / Atom feeds: advertised in the page, then the usual places */
        const cand: string[] = [];
        for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
          const t = m[0]; if (!/rel=["']alternate["']/i.test(t) || !/type=["']application\/(rss|atom)\+xml["']/i.test(t)) continue;
          const h = (t.match(/href=["']([^"']+)["']/i) || [])[1]; if (h) { try { cand.push(new URL(txt(h), page.href).href); } catch { /* skip */ } }
        }
        const p = prefix;
        for (const g of [p && p + "/feed", p && p + "/rss", p && p + "/feed.xml", p && p + "/rss.xml", p && p + ".rss", "/feed", "/rss", "/rss.xml", "/feed.xml", "/atom.xml", "/index.xml", "/rss/feed", "/feeds/posts/default"]) if (g) cand.push(origin + g);
        const uniq = Array.from(new Set(cand)).slice(0, 14);
        const found: { u: string; e: Entry[] }[] = [];
        for (let i = 0; i < uniq.length && found.length < 3; i += 4) {
          const rs = await Promise.all(uniq.slice(i, i + 4).map(async (u) => ({ u, e: await tryFeed(u, allow) })));
          for (const r of rs) if (r.e && r.e.length) found.push({ u: r.u, e: r.e });
        }
        for (const f of found) {
          const inPrefix = f.e.filter((e) => underPrefix(e.url, prefix));
          const useP = prefix && inPrefix.length >= 1 ? prefix : "";
          const list = useP ? inPrefix : f.e;
          options.push({ method: "feed", feed_url: f.u, path_prefix: useP, count: list.length, sample: sampleOf(list),
            note: useP ? `Site-wide feed, only stories under ${useP} are taken.` : prefix ? "This feed is already specific, or its links do not follow the section address — all its stories are taken." : "Whole-site feed." });
        }
      }
      if (!options.length) {
        /* 4) sitemaps: robots.txt lists them, then the usual names */
        const sm: string[] = [];
        try { const rb = await get(origin + "/robots.txt", allow, { ms: 8000, max: 300_000, accept: "text/plain,*/*" }); if (rb.status === 200) for (const m of rb.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)) sm.push(m[1]); } catch { /* none */ }
        for (const g of ["/news-sitemap.xml", "/news_sitemap.xml", "/sitemap-news.xml", "/sitemap.xml", "/sitemap_index.xml", "/sitemap/sitemap.xml"]) sm.push(origin + g);
        const uniq = Array.from(new Set(sm)).filter((x) => { try { return sameSite(new URL(x).hostname, host); } catch { return false; } }).slice(0, 8);
        for (const u of uniq) {
          const e = await trySitemap(u, allow); if (!e) continue;
          const st = e.filter((x) => looksLikeStory(x.url) && underPrefix(x.url, prefix));
          if (st.length) { options.push({ method: "sitemap", feed_url: u, path_prefix: prefix, count: st.length, sample: sampleOf(st), note: "Read from the sitemap" + (st.some((x) => x.title) ? "." : " — headlines are read from each page.") }); if (options.length >= 2) break; }
        }
      }

      /* 5) one trial extraction: can the article TEXT be read? */
      const best = options[0];
      if (best && best.sample[0]) {
        try {
          if (await robotsAllows(best.sample[0].url)) {
            const r = await get(best.sample[0].url, allow, { ms: 20000, max: 3_000_000, accept: "text/html,application/xhtml+xml" });
            if (r.status === 200) {
              const ex = extract(r.text, r.url); const words = ex.markdown.split(/\s+/).filter(Boolean).length;
              best.trial = { ok: words >= 60, words, pictures: ex.images.length, title: ex.title.slice(0, 160), lang: ex.lang };
            } else best.trial = { ok: false, words: 0, pictures: 0, title: "", note: `the story page answered ${r.status}` };
          }
        } catch (e) { best.trial = { ok: false, words: 0, pictures: 0, title: "", note: (e as Error).message === "no-article" ? "no article text found on the page" : String((e as Error).message).slice(0, 100) }; }
      }
      const seg = prefix.split("/").filter(Boolean).pop() || "";
      const nm = (siteName || host.replace(/^www\./, "").split(".")[0]).slice(0, 60);
      const label = seg ? `${nm} – ${cap(decodeURIComponent(seg))}` : nm;
      const pick = pickTopic({ title: options[0]?.sample.map((s) => s.title).join(". ") || pageTitle, keywords: "", text: "", subsection: null, sourceTopic: null }, TOPICS);
      return json(req, { ok: options.length > 0, host, path_prefix: prefix, label_en: label.slice(0, 80), topic: pick.id, topic_fit: pick.fit, options, notes,
        error: options.length ? undefined : "No automatic way to read this website was found: it has no public RSS feed or sitemap that I could open. " + (notes[0] || "") });
    }
  } catch (e) { return json(req, { ok: false, error: String((e as Error).message || e).slice(0, 200) }); }

  /* quintype branch result */
  const seg = prefix.split("/").filter(Boolean)[0] || "";
  const pick = pickTopic({ title: options[0]?.sample.map((s) => s.title).join(". ") || "", keywords: "", text: "", subsection: null, sourceTopic: null }, TOPICS);
  return json(req, { ok: true, host, path_prefix: "/" + seg, label_en: cap(seg), topic: pick.id, topic_fit: pick.fit, options, notes });
});
