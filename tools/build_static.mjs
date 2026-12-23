#!/usr/bin/env node
/* Voice of Startup Bangladesh — static SEO builder.
 *
 * Reads the LIVE articles from Supabase (public anon key from js/config.js — the same data any visitor can read)
 * and writes plain HTML files that Google can crawl with a normal "200 OK":
 *     read/<slug>.html        Bangla article page      -> https://www.voiceofstartup.bd/read/<slug>
 *     en/read/<slug>.html     English article page     -> https://www.voiceofstartup.bd/en/read/<slug>
 *     sitemap.xml             every page (+ hreflang pairs, cover images)
 *     feed.xml, en/feed.xml   RSS feeds
 * Pages of deleted / unpublished articles are removed. Nothing changes (no commit) when nothing changed.
 * Run by .github/workflows/build-static.yml every 15 minutes, or by hand:  node tools/build_static.mjs
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MD = require(path.join(ROOT, "js/md.js"));

/* ---- config: single source of truth is js/config.js ---- */
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB;
const ORIGIN = C.site.origin;
const SB_URL = (process.env.SUPABASE_URL || C.supabase.url || "").replace(/\/+$/, "");
const SB_KEY = process.env.SUPABASE_ANON_KEY || C.supabase.anonKey;
if (!SB_URL || !SB_KEY) { console.error("Supabase is not configured in js/config.js"); process.exit(1); }

const esc = MD.esc;
const cats = C.categories;
const catOf = (id) => cats.find((c) => c.id === id) || cats[0];

/* cache-busting tag = hash of the public JS/CSS, so browsers always load the newest files */
function assetVersion() {
  const h = crypto.createHash("md5");
  for (const f of ["css/style.css", "js/config.js", "js/md.js", "js/api.js", "js/main.js"]) h.update(fs.readFileSync(path.join(ROOT, f)));
  return h.digest("hex").slice(0, 8);
}
const V = assetVersion();

/* ---- fetch live posts ---- */
async function fetchPosts() {
  const now = new Date().toISOString();
  const all = [];
  // Supabase returns at most 1,000 rows per request, so read page by page
  for (let from = 0; from < 100000; from += 1000) {
    const url = `${SB_URL}/rest/v1/posts?select=*&status=eq.published&publish_at=lte.${encodeURIComponent(now)}&order=publish_at.desc,id.asc`;
    const res = await fetch(url, { headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, Range: `${from}-${from + 999}`, "Range-Unit": "items" } });
    if (!res.ok) throw new Error("Supabase responded " + res.status + " " + (await res.text()).slice(0, 200));
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error("Unexpected response");
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/* ---- fetch live (approved) companies: only rows the database already shows to the public ---- */
const CO_COLS = "id,slug,name,name_en,tagline,description,category,stage,founded_year,website,social,logo_url,cover_url,division,district,team_size,business_model,highlights,vosb_valuation,seeking_amount,verified,featured,rating_avg,rating_count,published_at";
async function fetchCompanies() {
  const all = [];
  for (let from = 0; from < 20000; from += 1000) {
    const url = `${SB_URL}/rest/v1/companies?select=${CO_COLS}&status=eq.published&order=published_at.desc,id.asc`;
    const res = await fetch(url, { headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, Range: `${from}-${from + 999}`, "Range-Unit": "items" } });
    if (!res.ok) { console.warn("Companies not readable yet (" + res.status + ") — skipped"); return null; }   // null = keep existing pages untouched
    const rows = await res.json();
    if (!Array.isArray(rows)) return null;
    all.push(...rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/* ---- helpers ---- */
const trim = (s) => String(s || "").trim();
/* keep <title> / meta description inside what Google shows (about 60 / 155 characters) */
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const cut = t.slice(0, n - 1); const sp = cut.lastIndexOf(" "); return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:\-–—]+$/, "") + "…"; };
function view(r, lang) {
  const other = lang === "bn" ? "en" : "bn";
  const title = trim(r["title_" + lang]) || trim(r["title_" + other]);
  const body = trim(r["body_" + lang]) || trim(r["body_" + other]);
  const excerpt = trim(r["excerpt_" + lang]) || MD.excerptFrom(body) || trim(r["excerpt_" + other]);
  return { title, body, excerpt };
}
const hasLang = (r, lang) => !!(trim(r["title_" + lang]) && trim(r["body_" + lang]));
const urlOf = (slug, lang) => `${ORIGIN}${lang === "en" ? "/en" : ""}/read/${slug}`;
const dateFmt = (iso, lang) => new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
const minsOf = (md, lang) => { const m = MD.readingMinutes(md); return lang === "bn" ? `${m.toLocaleString("bn-BD")} মিনিটে পড়া` : `${m} min read`; };
const T = (lang, bn, en) => (lang === "bn" ? bn : en);
const write = (rel, content) => {
  const f = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f) && fs.readFileSync(f, "utf8") === content) return false;
  fs.writeFileSync(f, content);
  return true;
};
const sameAs = Object.values(C.social);

/* ---- article page ---- */
function articlePage(r, lang, all) {
  const v = view(r, lang);
  const actualLang = (hasLang(r, lang) || !hasLang(r, lang === "bn" ? "en" : "bn")) ? lang : (lang === "bn" ? "en" : "bn");
  const c = catOf(r.category);
  const url = urlOf(r.slug, lang);
  const img = r.image_url || `${ORIGIN}/assets/og-image.png`;
  const pageTitle = v.title.length <= 38 ? `${v.title} | Voice of Startup Bangladesh` : `${clip(v.title, 56)} | VOSB`;
  const desc = clip(v.excerpt, 158);
  const bnOk = true, enOk = hasLang(r, "en");
  const alternates = [
    `<link rel="alternate" hreflang="bn" href="${urlOf(r.slug, "bn")}">`,
    enOk ? `<link rel="alternate" hreflang="en" href="${urlOf(r.slug, "en")}">` : "",
    `<link rel="alternate" hreflang="x-default" href="${urlOf(r.slug, "bn")}">`,
  ].filter(Boolean).join("\n  ");
  const ld = [
    {
      "@context": "https://schema.org", "@type": "NewsArticle",
      headline: v.title.slice(0, 110), description: desc, image: [img], inLanguage: actualLang,
      datePublished: r.publish_at, dateModified: r.updated_at || r.publish_at,
      articleSection: c.en, isAccessibleForFree: true,
      keywords: [c.en, c.bn, "Bangladesh startup", "startup news Bangladesh", "Voice of Startup Bangladesh"].join(", "),
      author: r.author && r.author !== "VOSB Desk" ? { "@type": "Person", name: r.author } : { "@type": "Organization", name: C.site.name, url: ORIGIN },
      publisher: { "@type": "Organization", name: C.site.name, url: ORIGIN, logo: { "@type": "ImageObject", url: `${ORIGIN}/assets/icon-512.png`, width: 512, height: 512 }, sameAs },
      mainEntityOfPage: { "@type": "WebPage", "@id": url },
      url,
    },
    {
      "@context": "https://schema.org", "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: T(actualLang, "হোম", "Home"), item: ORIGIN + "/" },
        { "@type": "ListItem", position: 2, name: actualLang === "bn" ? c.bn : c.en, item: `${ORIGIN}/${c.slug}` },
        { "@type": "ListItem", position: 3, name: v.title, item: url },
      ],
    },
  ];
  const related = all.filter((x) => x.slug !== r.slug && x.category === r.category).slice(0, 4);
  const more = related.length < 4 ? all.filter((x) => x.slug !== r.slug && x.category !== r.category).slice(0, 4 - related.length) : [];
  const relHtml = [...related, ...more].map((x) => { const xv = view(x, actualLang); return `<li><a href="${actualLang === "en" ? "/en" : ""}/read/${esc(x.slug)}">${esc(xv.title)}</a></li>`; }).join("");
  const srcLine = r.source === "VOSB"
    ? T(actualLang, "মূল প্রতিবেদন: Voice of Startup Bangladesh", "Original reporting: Voice of Startup Bangladesh")
    : `${T(actualLang, "তথ্যসূত্র", "Source")}: ${r.source_url ? `<a href="${esc(/^https?:\/\//i.test(String(r.source_url).trim()) ? String(r.source_url).trim() : "#")}" target="_blank" rel="noopener noreferrer nofollow">${esc(r.source)} ↗</a>` : esc(r.source)}`;
  const legacyAlt = r.image_alt || "", isBn = (t) => /[ঀ-৿]/.test(t);
  const altL = (actualLang === "bn" ? r.image_alt_bn : r.image_alt_en) || (legacyAlt && (actualLang === "bn") === isBn(legacyAlt) ? legacyAlt : "");   // cover description in the page's own language only
  const auto = actualLang === "en" ? r.auto_translated_en : r.auto_translated_bn;
  const noteHtml = auto ? `<p class="tr-note">🌐 ${actualLang === "bn" ? "এই বাংলা সংস্করণটি স্বয়ংক্রিয়ভাবে অনুবাদ করা হয়েছে।" : "This English version was automatically translated from the original Bangla."}</p>` : "";
  const bodyHtml = `
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">${T(actualLang, "হোম", "Home")}</a><span>›</span><a href="/${c.slug}">${esc(actualLang === "bn" ? c.bn : c.en)}</a></nav>
      <div class="post-meta"><span class="badge">${c.icon} ${esc(actualLang === "bn" ? c.bn : c.en)}</span><span class="badge verified">✔ ${esc(r.source)}</span></div>
      <h1>${esc(v.title)}</h1>
      <div class="byline"><span>${T(actualLang, "লেখক", "By")} <b>${esc(r.author || "VOSB Desk")}</b></span><span>${esc(dateFmt(r.publish_at, actualLang))}</span><span>${esc(minsOf(v.body, actualLang))}</span></div>
      ${r.image_url ? `<figure class="cover"><div class="cv"><img class="cv-bg" src="${esc(r.image_url)}" alt="" aria-hidden="true" decoding="async"><img src="${esc(r.image_url)}" alt="${esc(altL || v.title)}" width="1200" height="675" decoding="async" fetchpriority="high"></div>${altL ? `<figcaption>${esc(altL)}</figcaption>` : ""}</figure>` : ""}
      <div class="prose">${MD.render(v.body)}</div>
      ${noteHtml}
      <div class="src">${srcLine}</div>
      <div id="related"><h2 class="related-h">${T(actualLang, "আরও পড়ুন", "Read more")}</h2><ul class="seo-related">${relHtml}</ul></div>
      <p style="margin-top:28px"><a class="btn btn-outline" href="/news">← ${T(actualLang, "সব সংবাদ", "All news")}</a></p>`;
  // embedded copy of the row so the page can show both languages instantly (no body for private fields)
  const embed = JSON.stringify({
    id: r.id, slug: r.slug, category: r.category, publish_at: r.publish_at, updated_at: r.updated_at, featured: r.featured,
    title_bn: r.title_bn, title_en: r.title_en, excerpt_bn: r.excerpt_bn, excerpt_en: r.excerpt_en, body_bn: r.body_bn, body_en: r.body_en,
    source: r.source, source_url: r.source_url, author: r.author, image_url: r.image_url, image_alt: r.image_alt, image_alt_bn: r.image_alt_bn, image_alt_en: r.image_alt_en,
    views: r.views, shares: r.shares, auto_translated_bn: r.auto_translated_bn, auto_translated_en: r.auto_translated_en,
  }).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="${actualLang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <script>try{if(localStorage.getItem("vosb-theme")==="dark")document.documentElement.dataset.theme="dark"}catch(e){}</script>
  <title>${esc(pageTitle)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="theme-color" content="#ff7522">
  <link rel="canonical" href="${esc(url)}">
  ${alternates}
  <meta property="og:site_name" content="Voice of Startup Bangladesh">
  <meta property="og:type" content="article">
  <meta property="og:locale" content="${actualLang === "bn" ? "bn_BD" : "en_US"}">
  <meta property="og:title" content="${esc(v.title)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:url" content="${esc(url)}">
  <meta property="og:image" content="${esc(img)}">
  <meta property="article:published_time" content="${esc(r.publish_at)}">
  <meta property="article:modified_time" content="${esc(r.updated_at || r.publish_at)}">
  <meta property="article:section" content="${esc(c.en)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@vostartupbd">
  <meta name="twitter:title" content="${esc(v.title)}">
  <meta name="twitter:description" content="${esc(desc)}">
  <meta name="twitter:image" content="${esc(img)}">
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48.png">
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="alternate" type="application/rss+xml" title="Voice of Startup Bangladesh" href="/feed.xml">
  <script src="/js/splash.js?v=20261118f"></script>
  <link rel="preconnect" href="https://hpanuojuazdqolgkafqg.supabase.co" crossorigin>
  <link rel="preconnect" href="https://hpanuojuazdqolgkafqg.supabase.co">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Noto+Serif:wght@600;700;800&family=Noto+Serif+Bengali:wght@600;700;800&family=Source+Sans+3:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/style.css?v=${V}">
  <script type="application/ld+json" id="ld-article">${JSON.stringify(ld[0]).replace(/</g, "\\u003c")}</script>
  <script type="application/ld+json">${JSON.stringify(ld[1]).replace(/</g, "\\u003c")}</script>
</head>
<body>
  <div id="site-top"></div>
  <main>
    <section class="section"><div class="container">
      <article class="article" id="article">${bodyHtml}
      </article>
    </div></section>
  </main>
  <div id="site-bottom"></div>
  <script type="application/json" id="post-data">${embed}</script>
  <script src="/js/config.js?v=${V}"></script>
  <script src="/js/md.js?v=${V}"></script>
  <script src="/js/api.js?v=${V}"></script>
  <script src="/js/main.js?v=${V}"></script>
</body>
</html>
`;
}

/* ---- company profile page (static copy for search engines; js/companies.js then draws the live, interactive page) ---- */
const coLabel = (list, id) => { const o = (list || []).find((x) => x.id === id); return o ? o.en : id || ""; };
function companyPage(c, shell) {
  c = { ...c, name: c.name_en || c.name };   // company names are always shown in English
  const url = `${ORIGIN}/company/${c.slug}`;
  const title = `${clip(c.name, 40)} — Company profile | VOSB`;
  const desc = clip([c.tagline, c.description].filter(Boolean).join(" — "), 158);
  const same = [c.website, ...Object.values(c.social || {})].filter((u) => /^https?:\/\//.test(String(u || "")));
  const ld = { "@context": "https://schema.org", "@type": "Organization", name: c.name, url, description: c.tagline || undefined, logo: c.logo_url || undefined, sameAs: same.length ? same : undefined };
  if (c.rating_count > 0) ld.aggregateRating = { "@type": "AggregateRating", ratingValue: Number(c.rating_avg), reviewCount: c.rating_count, bestRating: 5, worstRating: 1 };
  const paras = String(c.description || "").split(/\n{2,}/).map((p) => trim(p)).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join("");
  const facts = [["Industry", coLabel(C.companies.industries, c.category)], ["Stage", coLabel(C.companies.stages, c.stage)], ["Location", [c.district, c.division].filter(Boolean).join(", ")], ["Founded", c.founded_year || ""]].filter((f) => f[1]).map((f) => `<li><b>${f[0]}:</b> ${esc(f[1])}</li>`).join("");
  const body = `<main>
    <section class="section co-section"><div class="container" id="co-page" data-slug="${esc(c.slug)}">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a><span aria-hidden="true">›</span><a href="/companies">Companies</a><span aria-hidden="true">›</span><span aria-current="page">${esc(c.name)}</span></nav>
      <article class="co-sec"><h1>${esc(c.name)}</h1><p class="co-ptag">${esc(c.tagline || "")}</p>${paras}<ul>${facts}</ul><p><a href="/companies">All listed companies</a></p></article>
    </div></section>
  </main>`;
  let h = shell.replace(/<main>[\s\S]*<\/main>/, () => body);
  h = h.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${esc(desc)}">`)
    .replace(/<meta name="robots" content="[^"]*">/, () => `<meta name="robots" content="index, follow, max-image-preview:large">`)
    .replace(/<link rel="canonical" href="[^"]*">/, () => `<link rel="canonical" href="${url}">`)
    .replace(/<meta property="og:title" content="[^"]*">/, () => `<meta property="og:title" content="${esc(c.name)} | VOSB">`)
    .replace(/<meta property="og:description" content="[^"]*">/, () => `<meta property="og:description" content="${esc(desc)}">`)
    .replace(/<meta property="og:url" content="[^"]*">/, () => `<meta property="og:url" content="${url}">`)
    .replace(/<script type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>\s*/g, "");
  h = h.replace("</head>", () => `  <script type="application/ld+json" id="ld-company">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n</head>`);
  h = h.replace('<body data-page="companies">', '<body data-page="company">').replace(/<body([^>]*)>/, (m) => (m.includes("data-page") ? m : m));
  return h.replace(/<script src="\/js\/companies\.js[^"]*"><\/script>/, (m) => m);
}

/* ---- sitemap + feeds ---- */
const STATIC = ["/", "/news", "/competition", "/companies", "/list-your-company", ...cats.map((c) => "/" + c.slug), "/about", "/contact", "/careers", "/privacy-policy", "/terms-of-service", "/cookie-policy", "/refund-policy", "/usage-policy", "/editorial-policy"];
const day = (iso) => String(iso).slice(0, 10);
function sitemap(posts, companies) {
  const newest = (list) => (list.length ? day(list.reduce((m, p) => ((p.updated_at || p.publish_at) > m ? (p.updated_at || p.publish_at) : m), list[0].updated_at || list[0].publish_at)) : null);
  const urls = [];
  for (const p of STATIC) {
    const hub = p === "/" || p === "/news" || cats.some((c) => "/" + c.slug === p);
    const cat = cats.find((c) => "/" + c.slug === p);
    const latest = newest(cat ? posts.filter((x) => x.category === cat.id) : posts);   // each topic page: date of ITS newest article
    urls.push(`  <url>\n    <loc>${ORIGIN}${p === "/" ? "/" : p}</loc>${hub && latest ? `\n    <lastmod>${latest}</lastmod>` : ""}\n    <changefreq>${hub ? "hourly" : "monthly"}</changefreq>\n    <priority>${p === "/" ? "1.0" : hub ? "0.8" : "0.4"}</priority>\n  </url>`);
  }
  for (const r of posts) {
    const en = hasLang(r, "en");
    const alts = `\n    <xhtml:link rel="alternate" hreflang="bn" href="${urlOf(r.slug, "bn")}"/>${en ? `\n    <xhtml:link rel="alternate" hreflang="en" href="${urlOf(r.slug, "en")}"/>` : ""}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${urlOf(r.slug, "bn")}"/>`;
    const image = r.image_url ? `\n    <image:image><image:loc>${esc(r.image_url)}</image:loc></image:image>` : "";
    for (const lang of en ? ["bn", "en"] : ["bn"]) {
      urls.push(`  <url>\n    <loc>${urlOf(r.slug, lang)}</loc>\n    <lastmod>${day(r.updated_at || r.publish_at)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.7</priority>${alts}${image}\n  </url>`);
    }
  }
  for (const c of companies || []) {
    const image = c.logo_url ? `\n    <image:image><image:loc>${esc(c.logo_url)}</image:loc></image:image>` : "";
    urls.push(`  <url>\n    <loc>${ORIGIN}/company/${c.slug}</loc>\n    <lastmod>${day(c.published_at || new Date().toISOString())}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.6</priority>${image}\n  </url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`;
}
/* Google News sitemap: only articles published in the last 48 hours (Google's rule), one entry per language version */
function newsSitemap(posts) {
  const since = Date.now() - 48 * 3600e3;
  const urls = [];
  for (const r of posts) {
    if (new Date(r.publish_at).getTime() < since) continue;
    for (const lang of hasLang(r, "en") ? ["bn", "en"] : ["bn"]) {
      const v = view(r, lang);
      urls.push(`  <url>\n    <loc>${urlOf(r.slug, lang)}</loc>\n    <news:news>\n      <news:publication>\n        <news:name>${esc(C.site.name)}</news:name>\n        <news:language>${lang}</news:language>\n      </news:publication>\n      <news:publication_date>${new Date(r.publish_at).toISOString()}</news:publication_date>\n      <news:title>${esc(v.title)}</news:title>\n    </news:news>\n  </url>`);
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}
function feed(posts, lang) {
  const items = posts.slice(0, 30).map((r) => {
    const v = view(r, lang); const c = catOf(r.category);
    return `    <item>\n      <title>${esc(v.title)}</title>\n      <link>${urlOf(r.slug, lang)}</link>\n      <guid isPermaLink="true">${urlOf(r.slug, lang)}</guid>\n      <pubDate>${new Date(r.publish_at).toUTCString()}</pubDate>\n      <category>${esc(lang === "bn" ? c.bn : c.en)}</category>\n      <description>${esc(v.excerpt)}</description>\n    </item>`;
  }).join("\n");
  const last = posts.length ? new Date(posts[0].publish_at).toUTCString() : new Date(0).toUTCString();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">\n  <channel>\n    <title>${esc(C.site.name)}</title>\n    <link>${ORIGIN}/</link>\n    <atom:link href="${ORIGIN}${lang === "en" ? "/en" : ""}/feed.xml" rel="self" type="application/rss+xml"/>\n    <description>${lang === "bn" ? "বাংলাদেশের স্টার্টআপ, ব্যবসা ও বিনিয়োগের যাচাইকৃত খবর" : "Verified Bangladesh startup, business and investment news"}</description>\n    <language>${lang}</language>\n    <lastBuildDate>${last}</lastBuildDate>\n${items}\n  </channel>\n</rss>\n`;
}

/* ---- crawlable headline index on the home, news and topic pages ----
 * Article lists on those pages are drawn by js/main.js after the page loads. This adds a plain-HTML
 * "latest headlines" list (descriptive anchor = the article's own headline) so every hub page links to its
 * articles in the raw HTML. It lives between <!--hl--> markers right before </main>. */
function headlineIndex(posts, scope) {
  return "";   // switched off: the site no longer shows a "Latest headlines" list (existing blocks are stripped by injectHeadlines)
  const list = (scope === "all" ? posts : posts.filter((p) => p.category === scope)).slice(0, scope === "all" ? 20 : 12);
  if (!list.length) return "";
  const cat = cats.find((c) => c.id === scope);
  const bnH = cat ? `সর্বশেষ শিরোনাম — ${cat.bn}` : "সর্বশেষ শিরোনাম", enH = cat ? `Latest headlines — ${cat.en}` : "Latest headlines";
  const li = list.map((r) => {
    const bn = view(r, "bn").title, en = view(r, "en").title || bn;
    return `<li><a href="/read/${esc(r.slug)}" data-bn="${esc(bn)}" data-en="${esc(en)}">${esc(bn)}</a></li>`;
  }).join("");
  return `<!--hl--><section class="headline-index"><div class="container"><h2 data-bn="${esc(bnH)}" data-en="${esc(enH)}">${esc(bnH)}</h2><ul>${li}</ul></div></section><!--/hl-->`;
}
function injectHeadlines(posts) {
  const targets = [["index.html", "all"], ["news.html", "all"], ...cats.map((c) => [c.slug + ".html", c.id])];
  let n = 0;
  for (const [file, scope] of targets) {
    const f = path.join(ROOT, file);
    if (!fs.existsSync(f)) continue;
    const s = fs.readFileSync(f, "utf8");
    const block = headlineIndex(posts, scope);
    let out = s.replace(/<!--hl-->[\s\S]*?<!--\/hl-->\s*/, "");
    if (block) out = out.replace(/(\s*)<\/main>/, `\n  ${block}\n  </main>`);
    if (out !== s) { fs.writeFileSync(f, out); n++; }
  }
  return n;
}

/* ---- main ---- */
(async () => {
  const posts = await fetchPosts();
  let companies = await fetchCompanies();
  // Safety net: if the database answers but looks (almost) empty — a new/blank/restoring project — never wipe the pages that already exist.
  const countHtml = (d) => { const x = path.join(ROOT, d); return fs.existsSync(x) ? fs.readdirSync(x).filter((f) => f.endsWith(".html")).length : 0; };
  const have = countHtml("read");
  if (process.env.FORCE_BUILD !== "1" && have >= 5 && posts.length < have * 0.5) { console.error(`REFUSING TO BUILD: the database returned ${posts.length} article(s) but ${have} pages exist. Looks like missing data, not a real deletion. Re-run with FORCE_BUILD=1 if this is intended.`); process.exit(1); }
  const haveCo = countHtml("company");
  if (companies && process.env.FORCE_BUILD !== "1" && haveCo >= 5 && companies.length < haveCo * 0.5) { console.warn(`Companies: ${companies.length} returned vs ${haveCo} pages — keeping the existing company pages.`); companies = null; }
  let changed = 0;
  const keep = new Set();
  for (const r of posts) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug)) continue;
    const bn = `read/${r.slug}.html`;
    keep.add(bn); if (write(bn, articlePage(r, "bn", posts))) changed++;
    if (hasLang(r, "en")) { const en = `en/read/${r.slug}.html`; keep.add(en); if (write(en, articlePage(r, "en", posts))) changed++; }
  }
  // remove pages whose article is gone / unpublished / now only scheduled
  for (const dir of ["read", "en/read"]) {
    const d = path.join(ROOT, dir);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) {
      const rel = `${dir}/${f}`;
      if (f.endsWith(".html") && !keep.has(rel)) { fs.unlinkSync(path.join(ROOT, rel)); changed++; }
    }
  }
  if (companies) {
    const shell = fs.readFileSync(path.join(ROOT, "companies.html"), "utf8");
    const keepCo = new Set();
    for (const c of companies) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(c.slug || "")) continue;
      keepCo.add(`company/${c.slug}.html`); if (write(`company/${c.slug}.html`, companyPage(c, shell))) changed++;
    }
    const cd = path.join(ROOT, "company");
    if (fs.existsSync(cd)) for (const f of fs.readdirSync(cd)) if (f.endsWith(".html") && !keepCo.has(`company/${f}`)) { fs.unlinkSync(path.join(cd, f)); changed++; }
  }
  changed += injectHeadlines(posts);
  if (write("sitemap.xml", sitemap(posts, companies))) changed++;
  if (write("news-sitemap.xml", newsSitemap(posts))) changed++;
  if (write("feed.xml", feed(posts, "bn"))) changed++;
  if (write("en/feed.xml", feed(posts, "en"))) changed++;
  console.log(`Built ${posts.length} article(s), ${companies ? companies.length : "no"} company page(s); ${changed} file(s) changed.`);
})().catch((e) => { console.error("BUILD FAILED:", e.message); process.exit(1); });
