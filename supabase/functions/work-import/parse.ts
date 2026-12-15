// Voice of Startup Bangladesh — reads the public "link preview" tags of a post / reel / video / article page
// and turns them into the fields of the admin "Our work" form. Pure functions only (no network), so they can be tested alone.
// Numbers (views, reactions, comments, shares) are only taken when the page itself prints them in its preview text
// (public Facebook reels/videos and Instagram posts usually do; many plain Facebook posts do not). Nothing is guessed.

export type WorkMeta = {
  kind: "graphic" | "reel" | "article" | "event" | "other";
  title: string; lang: "bn" | "en"; description: string; image: string; date: string;
  views: number | null; reactions: number | null; comments: number | null; shares: number | null;
  site: string; found: string[];
};

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function dec(s: string): string {
  return String(s || "").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    try {
      if (e[0] === "#") { const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; }
      return NAMED[e.toLowerCase()] ?? m;
    } catch { return ""; }
  });
}

/** every <meta> tag → first value per property / name / itemprop key */
export function metaMap(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  const head = html.slice(0, 1_500_000);
  for (const tag of head.match(/<meta\b[^>]*>/gi) || []) {
    const at: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) at[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
    const key = (at.property || at.name || at.itemprop || "").toLowerCase();
    if (key && at.content != null && !(key in out)) out[key] = dec(at.content).trim();
  }
  return out;
}

const BN = "০১২৩৪৫৬৭৮৯";
const latin = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));

/** "1.2K" → 1200, "3,456" → 3456, "2M" → 2000000, "১২ হাজার" → 12000 */
export function toNum(raw: string): number | null {
  const s = latin(String(raw || "")).trim().replace(/\s+/g, " ");
  const m = s.match(/^(\d[\d.,]*)\s*(k|m|b|হাজার|লাখ)?$/i);
  if (!m) return null;
  const suf = (m[2] || "").toLowerCase();
  const base = parseFloat(m[1].replace(/,/g, ""));
  if (!isFinite(base)) return null;
  const mul = suf === "k" || suf === "হাজার" ? 1e3 : suf === "m" ? 1e6 : suf === "b" ? 1e9 : suf === "লাখ" ? 1e5 : 1;
  const n = Math.round(base * mul);
  return n >= 0 && n <= 1e10 ? n : null;
}

const NUM = "(\\d[\\d.,]*\\s?(?:[KkMmBb]|হাজার|লাখ)?|[০-৯][০-৯.,]*\\s?(?:হাজার|লাখ)?)";
const WORDS: Record<"views" | "reactions" | "comments" | "shares", string> = {
  views: "views?|plays?|ভিউ|বার দেখা",
  reactions: "reactions?|likes?|রিঅ্যাকশন|রিয়্যাকশন|লাইক",
  comments: "comments?|কমেন্ট|মন্তব্য",
  shares: "shares?|শেয়ার",
};
function pick(text: string, kind: keyof typeof WORDS): number | null {
  const m = text.match(new RegExp(NUM + "\\s+(?:" + WORDS[kind] + ")(?![\\p{L}])", "iu"));
  return m ? toNum(m[1]) : null;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
function ymd(y: number, mo: number, d: number): string {
  if (y < 2005 || mo < 1 || mo > 12 || d < 1 || d > 31) return "";
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** ISO timestamp → calendar date in Bangladesh time (UTC+6); a plain date stays as it is */
export function dhakaDate(iso: string): string {
  const s = String(iso || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const t = Date.parse(s);
  if (!isFinite(t)) return "";
  const d = new Date(t + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const y = Number(d.slice(0, 4));
  return y >= 2005 && t <= Date.now() + 36 * 3600 * 1000 ? d : "";
}
function textDate(text: string): string {
  const m = text.match(/\bon ([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  if (!m) return "";
  const mo = MONTHS.indexOf(m[1].toLowerCase()) + 1;
  return mo ? ymd(Number(m[3]), mo, Number(m[2])) : "";
}

const isStat = (seg: string) => new RegExp("^" + NUM + "\\s+(?:" + Object.values(WORDS).join("|") + ")\\b", "iu").test(seg.trim());

export function kindOf(u: URL, ogType: string): WorkMeta["kind"] {
  const h = u.hostname.toLowerCase().replace(/^(www|m|web|mbasic|l)\./, ""), p = u.pathname.toLowerCase();
  if (h === "fb.watch") return "reel";
  if (h === "facebook.com" || h === "fb.com" || h === "fb.me") {
    if (/\/(reel|reels|watch|videos?)\b|\/share\/[rv]\//.test(p)) return "reel";
    if (/\/events?\//.test(p)) return "event";
    return "graphic";
  }
  if (h === "instagram.com") return /\/(reels?|tv)\//.test(p) ? "reel" : "graphic";
  if (h === "youtube.com" || h === "youtu.be" || h === "tiktok.com" || h.endsWith(".tiktok.com")) return "reel";
  if (/^video/.test(ogType)) return "reel";
  return "article";
}

export function parseWork(html: string, finalUrl: string): WorkMeta {
  const m = metaMap(html), u = new URL(finalUrl);
  const found: string[] = [];
  const ogTitle = m["og:title"] || m["twitter:title"] || "", ogDesc = m["og:description"] || m["description"] || m["twitter:description"] || "";
  const titleTag = dec((html.slice(0, 600_000).match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim();
  const site = m["og:site_name"] || u.hostname.replace(/^www\./, "");

  /* numbers: look in the preview title and description. Page-level counts ("12K likes · 340 talking about this") are skipped. */
  const pageLevel = /talking about this|were here|followers|following/i.test(ogTitle + " " + ogDesc);   // a Facebook PAGE preview: its numbers are about the page, not one post
  const stats = pageLevel ? [] : (ogTitle + " | " + ogDesc).split(/\s*[|·•]\s*|\s+-\s+(?=[^-]*:)/).filter(Boolean);
  const statText = stats.join(" | ").slice(0, 600);
  let views = pick(statText, "views"), reactions = pick(statText, "reactions"), comments = pick(statText, "comments"), shares = pick(statText, "shares");
  // YouTube-style hidden counters
  if (views == null && m["interactioncount"]) views = toNum(m["interactioncount"]);

  /* title: first piece of the preview title that is not a number line; if the page only names itself, use the first line of the text */
  let title = "";
  for (const seg of ogTitle.split(/\s*\|\s*/)) {
    const s = seg.trim();
    if (!s || isStat(s) || s.toLowerCase() === site.toLowerCase() || /^(facebook|instagram|youtube)$/i.test(s)) continue;
    title = s; break;
  }
  if (!title) {
    const cleaned = ogDesc.replace(/^[^:]{0,80}\bon [A-Z][a-z]+ \d{1,2}, \d{4}:\s*/, "").replace(/^["“]|["”]\.?$/g, "");
    title = cleaned.split(/\n|\s\|\s/).find((x) => x.trim() && !isStat(x)) || "";
  }
  if (!title && titleTag && !/^(facebook|instagram|youtube|log in|login)/i.test(titleTag)) title = titleTag;
  title = title.replace(/\s+/g, " ").trim().slice(0, 190);

  let image = m["og:image:secure_url"] || m["og:image"] || m["twitter:image"] || "";
  try { image = image ? new URL(image, u).href : ""; } catch { image = ""; }
  if (!/^https:\/\//i.test(image)) image = "";

  /* date: published time tags, JSON-LD, or Instagram's "… on December 3, 2026:" text */
  let date = dhakaDate(m["article:published_time"] || m["og:published_time"] || m["datepublished"] || m["uploaddate"] || m["video:release_date"] || "");
  if (!date) { const j = html.slice(0, 900_000).match(/"(?:datePublished|uploadDate)"\s*:\s*"([^"]{8,40})"/); if (j) date = dhakaDate(j[1]); }
  if (!date) date = textDate(ogDesc);

  const bnLetters = (title.match(/[ঀ-৿]/g) || []).length, letters = (title.match(/\p{L}/gu) || []).length;
  const lang: "bn" | "en" = letters && bnLetters / letters > 0.4 ? "bn" : "en";

  if (title) found.push("title"); if (image) found.push("picture"); if (date) found.push("date");
  if (views != null) found.push("views"); if (reactions != null) found.push("reactions"); if (comments != null) found.push("comments"); if (shares != null) found.push("shares");
  return { kind: kindOf(u, m["og:type"] || ""), title, lang, description: ogDesc.slice(0, 300), image, date, views, reactions, comments, shares, site, found };
}
