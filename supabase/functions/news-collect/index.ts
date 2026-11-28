// Voice of Startup Bangladesh — news-collect (Supabase Edge Function)
// Fills Admin → News inbox. Every 30 minutes (pg_cron) it reads the publisher's PUBLIC sitemaps
// (news_sitemap.xml = last two days with headlines, sitemap-daily-* = every story of a day) and saves
// headline + link + section + time + picture link for each NEW story of the sections switched on in `news_sources`.
// It never copies article text and never publishes anything: people review the list and write their own article.
// Callers: the schedule (x-cron-secret header, checked in the database vault) or a signed-in owner / active editor ("Check now").
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const HOST = "www.prothomalo.com", SITE = "prothomalo.com";
const UA = "Mozilla/5.0 (compatible; VOSBNewsInbox/1.0; +https://www.voiceofstartup.bd)";
const MAX_XML = 6_000_000, ENRICH_PER_RUN = 8, MAX_PAGE = 600_000;

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

/* ---------- reading the publisher's public pages (only this one host is ever contacted) ---------- */
async function getText(url: string, ms: number, max: number): Promise<string> {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.hostname !== HOST) throw new Error("host not allowed");
  const res = await fetch(u.href, { headers: { "User-Agent": UA, Accept: "application/xml,text/xml,text/html;q=0.9,*/*;q=0.5", "Accept-Language": "bn,en;q=0.8" }, redirect: "manual", signal: AbortSignal.timeout(ms) });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location"); if (!loc) throw new Error("redirect without address");
    const nu = new URL(loc, u); if (nu.hostname !== HOST) throw new Error("redirect to another site refused");
    return getText(nu.href, ms, max);
  }
  if (!res.ok) throw new Error(`answered ${res.status}`);
  const reader = res.body!.getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    if (n + value.length > max) { const keep = max - n; if (keep > 0) parts.push(value.slice(0, keep)); n += Math.max(keep, 0); try { await reader.cancel(); } catch { /* */ } break; }
    n += value.length; parts.push(value);
  }
  const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return new TextDecoder("utf-8").decode(all);
}

const ent = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const txt = (s: string) => ent(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/\s+/g, " ").trim();
const tag = (b: string, t: string) => { const m = b.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`)); return m ? txt(m[1]) : ""; };
const cleanTitle = (t: string) => t.replace(/\s*[|\-–—]\s*(Prothom Alo|প্রথম আলো)\s*$/i, "").trim().slice(0, 400);

type Item = { url: string; title: string; date: string; keywords: string; img: string; cap: string; section: string; sub: string | null };

function parseSitemap(xml: string, active: Set<string>): Item[] {
  const out: Item[] = []; const re = /<url>([\s\S]*?)<\/url>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const b = m[1]; const loc = tag(b, "loc"); if (!loc) continue;
    let u: URL; try { u = new URL(loc); } catch { continue; }
    if (u.protocol !== "https:" || u.hostname !== HOST) continue;
    const segs = u.pathname.split("/").filter(Boolean);
    if (segs.length < 2 || !active.has(segs[0])) continue;
    const imgBlock = b.match(/<image:image>([\s\S]*?)<\/image:image>/);
    const caps = Array.from(b.matchAll(/<image:caption>([\s\S]*?)<\/image:caption>/g)).map((x) => txt(x[1])).filter(Boolean);
    const img = imgBlock ? tag(imgBlock[1], "image:loc") : "";
    const date = tag(b, "news:publication_date") || tag(b, "lastmod");
    out.push({
      url: u.origin + u.pathname, title: cleanTitle(tag(b, "news:title")), date, keywords: tag(b, "news:keywords").slice(0, 500),
      img: /^https:\/\//i.test(img) ? img : "", cap: (caps[0] || "").slice(0, 300), section: segs[0], sub: segs.length >= 3 ? segs[1].slice(0, 60) : null,
    });
  }
  return out;
}

/* a story page, only to find its headline when the sitemaps did not carry one */
async function pageTitle(url: string): Promise<{ title: string; img: string }> {
  const html = await getText(url, 12000, MAX_PAGE);
  const meta = (p: string) => {
    const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${p}["'][^>]*content=["']([^"']*)["']`, "i")) || html.match(new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${p}["']`, "i"));
    return a ? txt(a[1]) : "";
  };
  let t = meta("og:title") || meta("twitter:title");
  if (!t) { const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i); t = m ? txt(m[1]) : ""; }
  const img = meta("og:image");
  return { title: cleanTitle(t), img: /^https:\/\//i.test(img) ? img : "" };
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

  /* "Check now" pressed twice in a row: do not hit the publisher again */
  const { data: run } = await db.from("news_run").select("last_run_at").eq("id", 1).maybeSingle();
  if (byHand && run?.last_run_at && Date.now() - new Date(run.last_run_at).getTime() < 45_000) return json(req, { ok: true, skipped: true, note: "Just checked a moment ago." });

  const note: string[] = []; let scanned = 0, added = 0, titled = 0, ok = true;
  try {
    const { data: src, error: se } = await db.from("news_sources").select("section").eq("site", SITE).eq("active", true);
    if (se) throw new Error("could not read the section list: " + se.message);
    const active = new Set((src || []).map((s: { section: string }) => s.section));
    if (!active.size) { await db.from("news_run").update({ last_run_at: new Date().toISOString(), last_ok: true, last_note: "No section is switched on.", last_scanned: 0, last_added: 0 }).eq("id", 1); return json(req, { ok: true, added: 0, note: "No section is switched on." }); }

    /* 1) the sitemaps */
    const files: string[] = [`https://${HOST}/news_sitemap.xml`];
    try {
      const idx = await getText(`https://${HOST}/sitemap/sitemap.xml`, 15000, 2_000_000);
      const daily = Array.from(idx.matchAll(/<loc>\s*([^<\s]*sitemap-daily-\d{4}-\d{2}-\d{2}\.xml)\s*<\/loc>/g)).map((m) => m[1]).sort().reverse().slice(0, 2);
      files.push(...daily);
    } catch (e) { note.push("index: " + (e as Error).message); }

    const found = new Map<string, Item>();
    for (const f of files) {
      try {
        const xml = await getText(f, 25000, MAX_XML);
        for (const it of parseSitemap(xml, active)) {
          const old = found.get(it.url);
          if (!old) found.set(it.url, it);
          else { if (!old.title && it.title) old.title = it.title; if (!old.img && it.img) { old.img = it.img; old.cap = old.cap || it.cap; } if (it.title && it.date) old.date = it.date; if (!old.keywords) old.keywords = it.keywords; }
        }
        scanned += 1;
      } catch (e) { note.push(f.split("/").pop() + ": " + (e as Error).message); }
    }
    if (!scanned) throw new Error("none of the sitemaps could be read (" + note.join("; ") + ")");

    /* 2) what we already have (recent rows) */
    const since = new Date(Date.now() - 6 * 864e5).toISOString();
    const { data: have, error: he } = await db.from("news_inbox").select("url,title,title_tries,image_url").gte("found_at", since).limit(5000);
    if (he) throw new Error("could not read the inbox: " + he.message);
    const known = new Map<string, { title: string | null; title_tries: number; image_url: string | null }>((have || []).map((r: any) => [r.url, r]));

    /* 3) add new stories (the unique address makes a repeat harmless) */
    const fresh = Array.from(found.values()).filter((it) => !known.has(it.url));
    for (let i = 0; i < fresh.length; i += 100) {
      const rows = fresh.slice(i, i + 100).map((it) => ({
        site: SITE, section: it.section, subsection: it.sub, url: it.url, title: it.title || null, keywords: it.keywords || null,
        image_url: it.img || null, image_caption: it.cap || null, published_at: it.date && !isNaN(Date.parse(it.date)) ? new Date(it.date).toISOString() : null,
      }));
      const { data: ins, error: ie } = await db.from("news_inbox").upsert(rows, { onConflict: "url", ignoreDuplicates: true }).select("id");
      if (ie) throw new Error("could not save new stories: " + ie.message);
      added += (ins || []).length;
    }
    /* stories saved earlier without a headline: the sitemap may carry it now */
    for (const it of found.values()) {
      const k = known.get(it.url); if (!k) continue;
      const patch: Record<string, unknown> = {};
      if (!k.title && it.title) patch.title = it.title;
      if (!k.image_url && it.img) { patch.image_url = it.img; patch.image_caption = it.cap || null; }
      if (Object.keys(patch).length) { await db.from("news_inbox").update(patch).eq("url", it.url); if (patch.title) titled += 1; }
    }

    /* 4) a few stories still without a headline: read the story page head */
    const { data: need } = await db.from("news_inbox").select("id,url,title_tries").is("title", null).lt("title_tries", 4).order("found_at", { ascending: false }).limit(ENRICH_PER_RUN);
    for (const r of need || []) {
      let t = "", img = "";
      try { const p = await pageTitle(r.url); t = p.title; img = p.img; } catch (e) { note.push("page: " + (e as Error).message); }
      const patch: Record<string, unknown> = { title_tries: (r.title_tries || 0) + 1 };
      if (t) { patch.title = t; titled += 1; }
      if (img) patch.image_url = img;
      await db.from("news_inbox").update(patch).eq("id", r.id);
    }
  } catch (e) { ok = false; note.push((e as Error).message); }

  const summary = (ok ? `${added} new` + (titled ? `, ${titled} headlines filled in` : "") : "problem") + (note.length ? " · " + note.join("; ").slice(0, 300) : "");
  await db.from("news_run").update({ last_run_at: new Date().toISOString(), last_ok: ok, last_note: summary, last_scanned: scanned, last_added: added }).eq("id", 1);
  return json(req, { ok, added, titled, scanned, note });
});
