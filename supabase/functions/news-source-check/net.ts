// Shared by news-collect, news-prepare and news-source-check (each function folder has its own copy — keep them identical).
// Safe reading of OTHER websites' public pages: https only, no IP-address or internal hosts, only hosts we were told to read,
// redirects checked at every hop, size and time limits, and the site's robots.txt is respected.
export const UA = "Mozilla/5.0 (compatible; VOSBNewsInbox/1.0; +https://www.voiceofstartup.bd)";
export const BOT = "vosbnewsinbox";

const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
export const sameSite = (a: string, b: string) => bare(a) === bare(b);

/** hostname sanity: a real public-looking domain name, never an IP address or an internal name */
export function okHostName(h: string): boolean {
  h = (h || "").toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h)) return false;
  if (/^[0-9.]+$/.test(h)) return false;
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || h.endsWith(".lan") || h.endsWith(".home")) return false;
  return true;
}
const privIp = (ip: string) => {
  if (ip.includes(":")) { const l = ip.toLowerCase(); return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l.startsWith("::ffff:10.") || l.startsWith("::ffff:192.168."); }
  const p = ip.split(".").map(Number); if (p.length !== 4 || p.some((x) => isNaN(x))) return true;
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
};
const okDns = new Map<string, boolean>();
/** a name that points to a private / internal address is refused (when the platform lets us look it up) */
async function publicByDns(h: string): Promise<boolean> {
  if (okDns.has(h)) return okDns.get(h)!;
  let ok = true;
  try {
    const out: string[] = [];
    try { out.push(...(await Deno.resolveDns(h, "A"))); } catch { /* no A record */ }
    try { out.push(...(await Deno.resolveDns(h, "AAAA"))); } catch { /* no AAAA record */ }
    if (out.length && out.some(privIp)) ok = false;
  } catch { /* lookup not available: the name checks above still apply */ }
  okDns.set(h, ok); return ok;
}

export type Got = { text: string; url: string; ct: string; status: number };
/** GET a page. `allow` = the hosts this call may contact (www. is treated as the same site). Redirects are followed by hand, each hop re-checked. */
export async function get(url: string, allow: Set<string>, o: { ms?: number; max?: number; accept?: string } = {}, hop = 0): Promise<Got> {
  const u = new URL(url);
  if (u.protocol !== "https:") throw new Error("only https addresses are read");
  if (!okHostName(u.hostname)) throw new Error("that address is not allowed");
  if (![...allow].some((a) => sameSite(a, u.hostname))) throw new Error("host not allowed");
  if (!(await publicByDns(u.hostname))) throw new Error("that address is not allowed");
  const res = await fetch(u.href, { headers: { "User-Agent": UA, Accept: o.accept || "application/xml,text/xml,application/rss+xml,text/html;q=0.9,*/*;q=0.5", "Accept-Language": "bn,en;q=0.8" }, redirect: "manual", signal: AbortSignal.timeout(o.ms || 15000) });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location"); if (!loc || hop > 4) throw new Error("too many redirects");
    return get(new URL(loc, u).href, allow, o, hop + 1);
  }
  const max = o.max || 1_000_000;
  const ct = res.headers.get("content-type") || "";
  if (!res.ok) { try { await res.body?.cancel(); } catch { /* */ } return { text: "", url: u.href, ct, status: res.status }; }
  const reader = res.body!.getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    if (n + value.length > max) { const keep = max - n; if (keep > 0) parts.push(value.slice(0, keep)); n += Math.max(keep, 0); try { await reader.cancel(); } catch { /* */ } break; }
    n += value.length; parts.push(value);
  }
  const all = new Uint8Array(n); let p = 0; for (const x of parts) { all.set(x, p); p += x.length; }
  let cs = (ct.match(/charset=([^;\s]+)/i) || [])[1];
  if (!cs) cs = (new TextDecoder("latin1").decode(all.slice(0, 1500)).match(/(?:encoding|charset)=["']?([\w-]+)/i) || [])[1];
  let text: string; try { text = new TextDecoder((cs || "utf-8").toLowerCase()).decode(all); } catch { text = new TextDecoder("utf-8").decode(all); }
  return { text, url: u.href, ct, status: res.status };
}

/* ---------- robots.txt ---------- */
type Rule = { allow: boolean; re: RegExp; len: number };
const robotsCache = new Map<string, Rule[] | "deny">();
const toRe = (p: string) => new RegExp("^" + p.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
async function robotsFor(host: string): Promise<Rule[] | "deny"> {
  const k = bare(host); if (robotsCache.has(k)) return robotsCache.get(k)!;
  let rules: Rule[] | "deny" = [];
  try {
    const r = await get(`https://${host}/robots.txt`, new Set([host]), { ms: 8000, max: 300_000, accept: "text/plain,*/*" });
    if (r.status >= 500) rules = "deny";
    else if (r.status === 200 && !/html/i.test(r.ct)) {
      const star: Rule[] = [], mine: Rule[] = [];
      let agents: string[] = [], grp: Rule[] = [], inAgents = false;
      const flush = () => { if (agents.includes("*")) star.push(...grp); if (agents.some((x) => x.includes(BOT))) mine.push(...grp); agents = []; grp = []; };
      for (const raw of r.text.split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, "").trim(); const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
        const key = m[1].toLowerCase(), val = m[2].trim();
        if (key === "user-agent") { if (!inAgents) flush(); agents.push(val.toLowerCase()); inAgents = true; continue; }
        inAgents = false;
        if ((key === "allow" || key === "disallow") && !(key === "disallow" && !val) && val) grp.push({ allow: key === "allow", re: toRe(val), len: val.length });
      }
      flush();
      rules = mine.length ? mine : star;
    }
  } catch { rules = "deny"; }
  robotsCache.set(k, rules); return rules;
}
/** may an automatic reader fetch this address? (longest matching rule wins, Allow wins a tie) */
export async function robotsAllows(url: string): Promise<boolean> {
  const u = new URL(url); const rules = await robotsFor(u.hostname);
  if (rules === "deny") return false;
  const path = u.pathname + u.search; let best: Rule | null = null;
  for (const r of rules) if (r.re.test(path) && (!best || r.len > best.len || (r.len === best.len && r.allow))) best = r;
  return !best || best.allow;
}

/* ---------- feeds and sitemaps ---------- */
export const ent = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
export const txt = (s: string) => ent(s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
export const tag = (b: string, t: string) => { const m = b.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "i")); return m ? txt(m[1]) : ""; };
const rawTag = (b: string, t: string) => { const m = b.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, "i")); return m ? ent(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : ""; };
const attr = (b: string, t: string, a: string) => { const m = b.match(new RegExp(`<${t}\\b[^>]*\\b${a}=["']([^"']+)["']`, "i")); return m ? ent(m[1]) : ""; };

export type Entry = { url: string; title: string; date: string; keywords: string; img: string; cap: string };
const httpsOnly = (u: string) => (/^https:\/\//i.test(u) ? u : "");
const absu = (u: string, base: string) => { try { return new URL(ent(u).trim(), base).href; } catch { return ""; } };

/** RSS 2.0 or Atom -> entries (null when the text is not a feed) */
export function parseFeed(xml: string, base: string): Entry[] | null {
  const isRss = /<rss[\s>]|<rdf:RDF[\s>]/i.test(xml.slice(0, 3000)) || /<channel[\s>]/i.test(xml.slice(0, 6000));
  const isAtom = /<feed[\s>]/i.test(xml.slice(0, 3000));
  if (!isRss && !isAtom) return null;
  const out: Entry[] = [];
  const re = isAtom && !isRss ? /<entry[\s>]([\s\S]*?)<\/entry>/gi : /<item[\s>]([\s\S]*?)<\/item>/gi; let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && out.length < 300) {
    const b = m[1];
    let link = isAtom && !isRss ? (b.match(/<link\b[^>]*\brel=["']alternate["'][^>]*\bhref=["']([^"']+)["']/i) || b.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']alternate["']/i) || b.match(/<link\b(?![^>]*\brel=["'](?:self|enclosure|replies)["'])[^>]*\bhref=["']([^"']+)["']/i) || [])[1] || "" : tag(b, "link") || (b.match(/<link>([^<]+)<\/link>/i) || [])[1] || "";
    link = absu(link || tag(b, "guid"), base); if (!/^https:\/\//i.test(link)) continue;
    const u = new URL(link); u.hash = ""; ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((p) => u.searchParams.delete(p));
    const html = rawTag(b, "content:encoded") || rawTag(b, "description") || rawTag(b, "summary") || rawTag(b, "content");
    const img = attr(b, "media:content", "url") || attr(b, "media:thumbnail", "url") || (b.match(/<enclosure\b[^>]*type=["']image[^"']*["'][^>]*\burl=["']([^"']+)["']/i) || b.match(/<enclosure\b[^>]*\burl=["']([^"']+)["'][^>]*type=["']image/i) || [])[1] || (html.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i) || [])[1] || "";
    const cats = Array.from(b.matchAll(/<category\b[^>]*?(?:term=["']([^"']+)["'][^>]*\/?>|>([\s\S]*?)<\/category>)/gi)).map((x) => txt(x[1] || x[2] || "")).filter(Boolean);
    out.push({ url: u.href, title: tag(b, "title").slice(0, 400), date: tag(b, "pubDate") || tag(b, "dc:date") || tag(b, "published") || tag(b, "updated"), keywords: cats.join(", ").slice(0, 500), img: img ? httpsOnly(absu(img, base)) : "", cap: "" });   // an empty image must stay empty (absu("") would return the feed address itself)
  }
  return out;
}

/** a sitemap (urlset) -> entries; a sitemapindex -> {children} to read next */
export function parseSitemapAny(xml: string, base: string): { entries: Entry[]; children: { url: string; last: string }[] } | null {
  if (/<sitemapindex[\s>]/i.test(xml.slice(0, 2000))) {
    const ch = Array.from(xml.matchAll(/<sitemap>([\s\S]*?)<\/sitemap>/gi)).map((m) => ({ url: absu(tag(m[1], "loc"), base), last: tag(m[1], "lastmod") })).filter((c) => /^https:\/\//.test(c.url));
    return { entries: [], children: ch };
  }
  if (!/<urlset[\s>]/i.test(xml.slice(0, 3000))) return null;
  const out: Entry[] = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const b = m[1]; const loc = absu(tag(b, "loc"), base); if (!/^https:\/\//.test(loc)) continue;
    const imgBlock = b.match(/<image:image>([\s\S]*?)<\/image:image>/);
    out.push({ url: loc, title: tag(b, "news:title").slice(0, 400), date: tag(b, "news:publication_date") || tag(b, "lastmod"), keywords: tag(b, "news:keywords").slice(0, 500), img: imgBlock ? httpsOnly(tag(imgBlock[1], "image:loc")) : "", cap: "" });
    if (out.length >= 3000) break;
  }
  return { entries: out, children: [] };
}

/** only stories under the chosen section of the site */
export const underPrefix = (url: string, prefix: string) => { if (!prefix || prefix === "/") return true; try { const p = new URL(url).pathname; return p === prefix || p.startsWith(prefix + "/"); } catch { return false; } };
/** looks like one story page (not the home page, a tag page, a file) */
export const looksLikeStory = (url: string) => { try { const u = new URL(url); const segs = u.pathname.split("/").filter(Boolean); if (segs.length < 1) return false; if (/\.(jpe?g|png|gif|webp|pdf|mp4|mp3|zip|xml|json|css|js)$/i.test(u.pathname)) return false; return !/^(tag|tags|category|categories|author|authors|topic|topics|page|search|video|videos|gallery|photo|photos)$/i.test(segs[0]) || segs.length > 2; } catch { return false; } };
