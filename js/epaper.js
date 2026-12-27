/* Voice of Startup Bangladesh — ই-পেপার reader (daily digital edition).
   Data: the public database functions epaper_get(date) and epaper_list() (rate limited; issues older than 30 days need a signed-in member).
   Every piece of text from the database is escaped before it is shown; links are built only from a checked story slug (/read/<slug>) or fixed site paths;
   cover pictures are used only when they are https links. Nothing here writes data. */
(function () {
  "use strict";
  const C = window.VOSB || {}, S = C.supabase || {};
  const base = S.url ? S.url.replace(/\/+$/, "") : "";
  const ORIGIN = (C.site && C.site.origin) || "https://www.voiceofstartup.bd";
  const root = document.getElementById("epaper");
  if (!root) return;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const I18 = window.VOSB_EP_I18N || { en: false, loc: (x) => x, watch() {}, wd: null };
  const EN_MODE = !!I18.en, loc = I18.loc, LGQ = EN_MODE ? "en" : "bn";   // English edition: English headlines, summaries and article text; all fixed words come from js/epaper-i18n.js
  const BN = "০১২৩৪৫৬৭৮৯";
  const bn = (v) => (EN_MODE ? String(v) : String(v).replace(/\d/g, (d) => BN[d]));
  const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || "");
  const safeSlug = (s) => (/^[A-Za-z0-9_-]{1,200}$/.test(s || "") ? s : "");
  const safeImg = (u) => (/^https:\/\/[^\s"'<>]+$/.test(u || "") && u.length <= 600 ? u : "");
  const SRC = { Prothomalo: "প্রথম আলো", "Dhaka Post": "ঢাকা পোস্ট", "The Daily Star": "দ্য ডেইলি স্টার", "bdnews24.com": "বিডিনিউজ২৪", "The Business Standard": "টিবিএস", VOSB: "ভিওএসবি", "Future Startup": "ফিউচার স্টার্টআপ" };
  const KICK = { business: "ব্যবসা", tech: "প্রযুক্তি", market: "বাজার", international: "আন্তর্জাতিক", founder: "ফাউন্ডার স্টোরি", opportunity: "সুযোগ", events: "ইভেন্ট", funding: "ফান্ডিং", guide: "গাইড", interview: "সাক্ষাৎকার", editorial: "সম্পাদকীয়" };
  const DESK = { business: "অর্থনীতি ডেস্ক:", tech: "প্রযুক্তি ডেস্ক:", funding: "ফান্ডিং ডেস্ক:", founder: "ফাউন্ডার ডেস্ক:", interview: "ফাউন্ডার ডেস্ক:", market: "বাজার ডেস্ক:", international: "বাজার ডেস্ক:", opportunity: "সুযোগ ডেস্ক:", events: "সুযোগ ডেস্ক:" };
  const srcName = (s) => SRC[s] || s || "ভিওএসবি";
  const BDMONTH = ["বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন", "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র"];
  const MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "মে", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর"];
  const WDAY = ["রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার", "শনিবার"];
  const EN_M = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const EN_W = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MOTIF = "data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 560 250'><rect width='560' height='250' fill='#14110d'/><g fill='#ff7522'><rect x='40' y='170' width='46' height='60'/><rect x='104' y='140' width='46' height='90'/><rect x='168' y='150' width='46' height='80'/><rect x='232' y='110' width='46' height='120'/><rect x='296' y='120' width='46' height='110'/></g><rect x='360' y='40' width='64' height='190' fill='#e8312f'/><g fill='#6d6658'><rect x='446' y='160' width='46' height='70'/><rect x='508' y='180' width='30' height='50'/></g></svg>");

  /* ---- date helpers (the issue date is a plain calendar date in Dhaka) ---- */
  const dparts = (d) => { const [y, m, dd] = d.split("-").map(Number); return { y, m, d: dd, dow: new Date(Date.UTC(y, m - 1, dd)).getUTCDay() }; };
  const dhakaToday = () => { try { const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); return isDate(p) ? p : new Date().toISOString().slice(0, 10); } catch (e) { return new Date().toISOString().slice(0, 10); } };
  const longBn = (d) => { const p = dparts(d); return `${WDAY[p.dow]}, ${bn(p.d)} ${MONTHS[p.m - 1]} ${bn(p.y)}`; };
  const longEn = (d) => { const p = dparts(d); return `Dhaka • ${EN_W[p.dow]} • ${EN_M[p.m - 1]} ${p.d}, ${p.y}`; };
  function banglaDate(d) {   // Bangladesh revised Bangla calendar (new year 14 April)
    const p = dparts(d), t = Date.UTC(p.y, p.m - 1, p.d), ny = Date.UTC(p.y, 3, 14);
    const startY = t >= ny ? p.y : p.y - 1, by = startY - 593, off = Math.round((t - Date.UTC(startY, 3, 14)) / 864e5);
    const gy = startY + 1, leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
    const L = [31, 31, 31, 31, 31, 30, 30, 30, 30, 30, leap ? 30 : 29, 30];
    let o = off, i = 0; while (i < 11 && o >= L[i]) { o -= L[i]; i++; }
    return `${bn(o + 1)} ${BDMONTH[i]}, ${bn(by)}`;
  }
  const timeOf = (iso, issue) => {
    if (!iso) return "";
    const t = new Date(iso); if (isNaN(t)) return "";
    try {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(t);
      if (day === issue) return bn(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", hour12: false }).format(t));
      return bn(Number(day.slice(8))) + " " + MONTHS[Number(day.slice(5, 7)) - 1];
    } catch (e) { return ""; }
  };

  /* ---- data ---- */
  async function rpc(name, args) {
    const A = window.VOSB_AUTH;
    if (A && A.isIn && A.isIn() && A.rpc) { const r = await A.rpc(name, args || {}); if (r.error) throw new Error(r.error.message || "error"); return r.data; }
    const res = await fetch(base + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: S.anonKey, Authorization: "Bearer " + S.anonKey, "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
    if (!res.ok) { let m = ""; try { m = (await res.json()).message; } catch (e) {} throw new Error(m || "HTTP " + res.status); }
    return res.json();
  }

  const IS_PDF = new URLSearchParams(location.search).get("pdf") === "1";   // opened by the file job: do not count ad views
const FILES = base + "/storage/v1/object/public/epaper/";
const FP = (d) => d + (EN_MODE ? "-en" : "");   // file name stem: 2026-12-26 (Bangla) / 2026-12-26-en (English)
const st = { ed: null, list: null, page: 0, sel: null, fs: 1, cal: null, mail: null, pend: null };
  let ADS = [];
  let current = "";   // date being shown

  const skeleton = () => `<div class="ep-sk" aria-busy="true" aria-label="লোড হচ্ছে"><i class="h"></i><i></i><i class="m"></i><i></i><i class="m"></i><i></i></div>`;
  const stateBox = (h, p, btn) => `<div class="ep-state"><h2>${h}</h2><p>${p}</p>${btn || ""}</div>`;

  const L = window.VOSB_EP_LAYOUT;
  const DIMS = {};   // picture address -> { w, h } (read before the pages are made, so every picture can be shown whole, in its own proportions)
  const X = { esc, safeImg, safeSlug, KICK, DESK, srcName, bn, dims: DIMS, loc, en: EN_MODE, deep: IS_PDF };
  const LOGO = "/assets/ep-logo.png";
  const NAME = "VOICE OF STARTUP BANGLADESH";
  let BODIES = {}, FULL = {}, FULLP = {}, PAGES = [], CONT = {}, ENG = null, ADP = [], BTOK = 0, DIMP = {};

  /* ---- ads: bottom of a page, only where a live ad exists (no ad = the news fills the page) ---- */
  const adLive = (a) => a && /^https?:\/\//i.test(a.link_url || "") && (a.lang === "all" || a.lang === LGQ) && (!a.start_at || new Date(a.start_at) <= new Date()) && (!a.end_at || new Date(a.end_at) > new Date()) && (a.kind === "text" ? !!a.headline : !!safeImg(a.image_url));
  function adBox(a) {
    const attrs = `href="${esc(a.link_url)}" target="_blank" rel="sponsored nofollow noopener" data-adid="${esc(a.id)}"`;
    if (a.kind === "image") return `<a class="ep-ad" ${attrs} aria-label="${esc(a.headline || loc("বিজ্ঞাপন"))}"><small>${loc("বিজ্ঞাপন")}</small><img src="${esc(safeImg(a.image_url))}" alt="${esc(a.headline || loc("বিজ্ঞাপন"))}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>`;
    return `<a class="ep-ad t" ${attrs}><small>${loc("বিজ্ঞাপন")}</small><b>${esc(a.headline)}</b>${a.body ? `<span>${esc(a.body)}</span>` : ""}<em>${esc(a.cta || loc("বিস্তারিত দেখুন"))} →</em></a>`;
  }
  const BAND_ORDER = [3, 5, 7, 1, 2, 4, 6, 0];   // pages (0 = front page) that get an ad first when the admin has not chosen a page: 4, 6, 8, 2, 3, 5, 7, then the front page last (it is the tightest page; the admin can still pick page 1)
  /* up to 8 live ads. An ad with a page chosen in Admin -> Ads goes there (two on one page share it); the others are spread over the pages
     one per page in BAND_ORDER, a second one only when every page already has one. A page without an ad keeps all its room for news. */
  function assignAds(np) {
    const live = ADS.filter(adLive).slice(0, 8); ADP = Array.from({ length: np }, () => []);
    const auto = [];
    live.forEach((a) => { const k = Number(a.epaper_page) - 1; if (k >= 0 && k < np && ADP[k].length < 2) ADP[k].push(a); else auto.push(a); });
    auto.forEach((a) => {
      const order = BAND_ORDER.filter((k) => k < np);
      const k = order.find((x) => !ADP[x].length) ?? order.find((x) => ADP[x].length < 2);
      if (k !== undefined) ADP[k].push(a);
    });
  }
  const seenAd = new Set();
  const adPost = (fn, id) => { if (IS_PDF || !/^[0-9a-f-]{36}$/i.test(id || "")) return; try { fetch(base + "/rest/v1/rpc/" + fn, { method: "POST", keepalive: true, headers: { apikey: S.anonKey, Authorization: "Bearer " + S.anonKey, "Content-Type": "application/json" }, body: JSON.stringify({ p_id: id }) }).catch(() => {}); } catch (e) {} };
  function trackAds(pi) { (ADP[pi] || []).forEach((a) => { if (!seenAd.has(a.id)) { seenAd.add(a.id); adPost("ad_impression", a.id); } }); }
  async function loadAds() {
    try {
      const r = await fetch(base + "/rest/v1/ads?select=id,kind,image_url,link_url,headline,body,cta,lang,priority,start_at,end_at,epaper_page&placement=eq.epaper&order=priority.desc&limit=16", { headers: { apikey: S.anonKey, Authorization: "Bearer " + S.anonKey } });
      if (r.ok) { const j = await r.json(); if (Array.isArray(j)) ADS = j; }
    } catch (e) {}
  }

  /* ---- one newspaper page ---- */
  const nameBar = (withLogo) => `<div class="ep-nm">${withLogo ? `<img src="${LOGO}" alt="" width="58" height="38">` : ""}<span>${NAME}</span></div>`;
  const IC = {
    web: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M2.5 12h19M12 2.5c3 2.8 4.4 6 4.4 9.5s-1.4 6.700-4.400 9.500c-3-2.800-4.400-6-4.400-9.500S9 5.300 12 2.500z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    fb: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#1877f2"/><path d="M13.400 20v-6.800h2.300l.4-2.700h-2.700V8.800c0-.8.300-1.300 1.400-1.300h1.400V5.100c-.3 0-1.100-.1-2.100-.1-2.100 0-3.500 1.300-3.500 3.600v2h-2.300v2.700h2.300V20z" fill="#fff"/></svg>',
    mail: '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="2.500" y="5" width="19" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3 6.500l9 7 9-7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>'
  };
  function header(pi, pg, ed) {
    const issue = ed.date, items = pg.items || [];
    if (pi === 0) {
      const qs = items.map((it, i) => ({ it, i })).filter((o) => o.it.q).slice(0, 3);
      const p = dparts(issue);
      return `<div class="ep-m1"><div class="mL"><img src="${LOGO}" alt="Voice of Startup Bangladesh" width="92" height="60"></div>
        <div class="mC"><div class="tag">${loc("স্টার্টআপ ও ব্যবসার ডিজিটাল দৈনিক")}</div>${nameBar(false)}<div class="ep-flag"></div><div class="ep-dl">${loc("প্রধান সংস্করণ")}</div></div>
        <div class="mR"><div>${esc(loc(WDAY[p.dow]))}</div><div>${esc(loc(bn(p.d) + " " + MONTHS[p.m - 1] + ", " + bn(p.y)))}</div>${EN_MODE ? "" : `<div>${esc(banglaDate(issue))}</div>`}<div>${loc("বর্ষ ০১ · সংখ্যা")} ${esc(bn(ed.issue_no || ""))}</div></div></div>
        <div class="ep-contact"><span>${IC.web}www.voiceofstartup.bd</span><span>${IC.fb}${loc("ফেসবুক: Voice of Startup Bangladesh")}</span><span>${IC.mail}editor@voiceofstartup.bd</span></div>
        ${qs.length ? `<div class="ep-qs">${qs.map((o) => { const im = safeImg(o.it.img); return `<div class="ep-q" role="button" tabindex="0" data-pi="0" data-ii="${o.i}" aria-label="${esc(o.it.t)}"><span class="ph"><img src="${esc(im || LOGO)}" alt="" loading="eager" decoding="async" referrerpolicy="no-referrer"${im ? "" : ' style="object-fit:contain;padding:5px"'}></span><h3>${esc(o.it.t)}</h3></div>`; }).join("")}</div>` : ""}`;
    }
    return `<div class="ep-hd"><div class="pn">${EN_MODE ? "Page " : "পাতা-"}${esc(bn(pi + 1))}</div><div class="in">${nameBar(false)}<div class="nmc${pg.name.length > 20 ? " sm" : ""}">${esc(loc(pg.name))}</div><div class="dd">${esc(loc(longBn(issue)))}</div><img class="lg" src="${LOGO}" alt="" width="46" height="30"></div></div>`;
  }
  function shell(ed, pi, bodyHtml, sc) {
    const pg = ed.pages[pi], np = ed.pages.length, ads = ADP[pi] || [];
    const ah = ads.length === 2 ? 290 : ads.length === 1 ? 210 : 0;
    const adHtml = ads.length ? `<div class="ep-ads n${ads.length}" style="--ah:${ah}px">${ads.map(adBox).join("")}</div>` : "";
    return `<section class="ep-pg" data-p="${pi}"${EN_MODE ? ' lang="en"' : ""}${sc && sc.fs ? ` style="--fs:${sc.fs}px;--lh:${sc.lh}px"` : ""} aria-label="${esc(loc(pg.name))}">${header(pi, pg, ed)}<div class="ep-body">${bodyHtml}</div>${adHtml}
      <div class="ep-foot"><span>${loc("সম্পাদক: VOSB Team · editor@voiceofstartup.bd · ঢাকা, বাংলাদেশ · voiceofstartup.bd/epaper")}</span><span>${loc("পৃষ্ঠা")} ${esc(bn(pi + 1))} / ${esc(bn(np))}</span></div></section>`;
  }
  const thumbOf = (h) => h.replace(/ data-pi="\d+" data-ii="\d+" tabindex="0" role="button" aria-label="[^"]*"/g, "").replace(/ data-adid="[^"]*"/g, "").replace(/<div class="ep-jump"[^>]*>/g, '<div class="ep-jump">').replace(/ href="[^"]*"/g, "").replace(/<a /g, "<span ").replace(/<\/a>/g, "</span>").replace(/ loading="eager"/g, ' loading="lazy"');

  /* ---- picture mode: the daily file job photographs every finished page (the same picture that is in the PDF) and stores where each story / jump line / link sits on it.
     The reader then shows that picture with clickable areas on top: every device sees exactly the same typesetting, and there is no text to lay out. ---- */
  const imgModeOk = (lay, ed) => !IS_PDF && !st.noImg && lay && lay.i === 1 && typeof lay.v === "string" && /^[0-9A-Za-z_-]{3,40}$/.test(lay.v) && Array.isArray(lay.h) && lay.h.length === ed.pages.length
    && Array.isArray(lay.t) && lay.t.length === ed.pages.length && lay.t.every((u) => typeof u === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(u) && u.length < 60000)
    && ed.imgs >= ed.pages.length && lay.k === contentKey(ed);
  const nn = (v) => { v = Math.round(Number(v)); return isFinite(v) ? Math.max(-50, Math.min(1600, v)) : 0; };
  const hrefOk = (u) => typeof u === "string" && /^(https?:\/\/|mailto:)/i.test(u) && u.length < 600;
  function pageImg(ed, pi) {
    const L2 = st.lay, nm = (ed.pages[pi] && ed.pages[pi].name) || "";
    const src = FILES + FP(ed.date) + "-p" + (pi + 1) + ".jpg?v=" + encodeURIComponent(L2.v);
    let hs = "";
    (L2.h[pi] || []).forEach((h) => {
      if (!Array.isArray(h)) return;
      const t = h[0];
      if (t === 0 || t === 1) {
        const p0 = nn(h[1]), i0 = nn(h[2]), it = ed.pages[p0] && ed.pages[p0].items[i0]; if (!it) return;
        const geo = `left:${nn(h[4])}px;top:${nn(h[5])}px;width:${nn(h[6])}px;height:${nn(h[7])}px`;
        if (t === 0) hs += `<div class="ep-bk${h[3] ? " cont" : ""}" data-pi="${p0}" data-ii="${i0}" tabindex="0" role="button" aria-label="${esc(loc(it.t))}" style="${geo}"></div>`;
        else hs += `<div class="ep-jump" data-act="jump" data-to="${nn(h[3])}" data-pi="${p0}" data-ii="${i0}" tabindex="0" role="button" aria-label="${esc(loc("পরের পাতায়"))}" style="${geo}"></div>`;
      } else if (t === 2 && hrefOk(h[1])) {
        const ad = /^[0-9a-f-]{36}$/i.test(h[2] || "") ? ` data-adid="${esc(h[2])}"` : "";
        hs += `<a class="ep-ad" href="${esc(h[1])}" target="_blank" rel="sponsored nofollow noopener"${ad} aria-label="${esc(loc("লিংক"))}" style="left:${nn(h[3])}px;top:${nn(h[4])}px;width:${nn(h[5])}px;height:${nn(h[6])}px"></a>`;
      }
    });
    return `<section class="ep-pg ep-img" data-p="${pi}"${EN_MODE ? ' lang="en"' : ""}><img src="${esc(src)}" class="ep-pimg" width="1000" height="1520" alt="${esc(loc(nm))}" decoding="async" draggable="false"${pi === st.page ? ' fetchpriority="high"' : ""}>${hs}</section>`;
  }
  /* ---- speed helpers (tablets / desktop): the thumbnail strip has no pictures, other pages load their pictures one by one after the open page, and every page is laid out once in the background so turning a page is only a switch ---- */
  const railOf = (h) => thumbOf(h).replace(/<img [^>]*src="https?:[^>]*>/g, "");
  const lazyPics = (h) => IS_PDF ? h : h.replace(/<img src="(https?:\/\/[^"]+)"/g, '<img data-ls="$1"');
  function wakePics(el) { if (el) el.querySelectorAll("img[data-ls]").forEach((im) => { im.src = im.getAttribute("data-ls"); im.removeAttribute("data-ls"); }); }
  const wakePage = (i) => wakePics(root.querySelector('.ep-pgw[data-p="' + i + '"]'));
  let warmT = 0;
  function warmUp(tok) {   // after the open page is drawn: rail thumbnails, then the other pages' pictures and layout, one at a time
    if (IS_PDF) return; clearTimeout(warmT);
    const np = PAGES.length, cur = st.page, order = []; for (let d = 0; d < np; d++) { [cur + d, cur - d].forEach((i) => { if (i >= 0 && i < np && !order.includes(i)) order.push(i); }); }
    if (st.img) { order.splice(0, order.length, ...order.filter((i) => Math.abs(i - cur) <= 1)); }   // picture mode: only the pages next to the open one are fetched
    let k = 0;
    const step = () => {
      if (tok !== BTOK || !st.ed) return;
      if (k >= order.length) return;
      const i = order[k++], w = root.querySelector('.ep-pgw[data-p="' + i + '"]'), t = root.querySelector('.ep-th[data-go="' + i + '"] .tp');
      if (!st.img && t && !t.firstChild && PAGES[i].indexOf("ep-wait") < 0) t.innerHTML = railOf(PAGES[i]);
      if (w && PAGES[i].indexOf("ep-wait") < 0) { wakePics(w); if (!st.img) w.classList.add("w"); }
      warmT = setTimeout(step, 220);
    };
    warmT = setTimeout(step, 600);
  }

  async function fontsReady() {
    try {
      const t = "বাংলা ঢাকা ০১২ ABC", ps = ["400 12px", "700 12px", "800 30px"].map((f) => document.fonts.load(f + ' "EP Bengali"', t));
      // the Bengali digits have a font of their own: it must be here before the text is measured, or numbers in headlines are measured too narrow
      ["400 12px", "700 12px", "800 30px"].forEach((f) => ps.push(document.fonts.load(f + ' "VOSB Digits"', "০১২৩৪৫৬৭৮৯")));
      await Promise.race([Promise.all(ps), new Promise((r) => setTimeout(r, 4000))]);
      await (document.fonts.ready || Promise.resolve());
    } catch (e) {}
  }
  /* look at the cover pictures of some pages (at most ~ms): their real proportions decide how tall they are on the page; a picture that cannot be loaded is left out */
  function loadDims(ed, from, to, ms) {
    const urls = []; (ed.pages || []).slice(from, to).forEach((pg) => (pg.items || []).forEach((it) => { const u = safeImg(it.img); if (u && !(u in DIMS) && urls.indexOf(u) < 0) urls.push(u); }));
    const jobs = urls.map((u) => DIMP[u] || (DIMP[u] = new Promise((ok) => {
      const im = new Image(); im.referrerPolicy = "no-referrer"; im.decoding = "async";
      im.onload = () => { DIMS[u] = im.naturalWidth > 0 && im.naturalHeight > 0 ? { w: im.naturalWidth, h: im.naturalHeight } : null; ok(); };
      im.onerror = () => { DIMS[u] = null; ok(); };
      im.src = u;
    })));
    return Promise.race([Promise.all(jobs), new Promise((ok) => setTimeout(ok, ms || 6000))]);
  }
  /* saved pages: laying out 8 pages is the slow part, so the result is kept on the device (only the latest issue) */
  const hash = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  /* The finished layout of an issue is also kept on the server (table epaper_layouts, written by the daily file job) so a reader never has to measure
     8 pages. It is used only when the page maker code is the same (stamp) and the stories, ads and texts it was made from are the same (key). */
  const layoutStamp = (ed) => [LGQ, ed.date, String(ed.issue_no || ""), L.create.toString().length, shell.toString().length, header.toString().length, "q7"].join("|");
  function contentKey(ed) {
    const parts = [];
    ed.pages.forEach((pg) => { parts.push(pg.name); (pg.items || []).forEach((it) => parts.push(it.id, it.t, it.x, it.s, it.img, it.q ? 1 : 0)); });
    parts.push(ed.editorial ? ed.editorial.title + ed.editorial.body : "");
    ADP.forEach((a, i) => (a || []).forEach((x) => parts.push(i, x.id, x.headline, x.image_url)));
    return hash(parts.join("\u0001"));
  }
  const snapUsable = (lay, ed) => !IS_PDF && lay && typeof lay === "object" && Array.isArray(lay.p) && lay.p.length === ed.pages.length && lay.p.every((h) => typeof h === "string" && h.indexOf("ep-wait") < 0)
    && lay.c && typeof lay.c === "object" && lay.s === layoutStamp(ed) && lay.k === contentKey(ed);
  function cacheKey(ed) {
    const parts = [LGQ, ed.date, String(ed.issue_no || ""), L.create.toString().length, shell.toString().length, header.toString().length, "q7"];
    ed.pages.forEach((pg) => { parts.push(pg.name); (pg.items || []).forEach((it) => parts.push(it.id, it.t, it.x, it.s, it.img, it.q ? 1 : 0, (X.sums && X.sums[it.id] || "").length, (BODIES[it.id] || "").length)); });
    parts.push(ed.editorial ? ed.editorial.title + ed.editorial.body : "");
    ADP.forEach((a, i) => (a || []).forEach((x) => parts.push(i, x.id, x.headline, x.image_url)));
    return "vosb-ep-" + hash(parts.join("\u0001")) + "-" + ed.date;
  }
  function cacheGet(k) { try { const j = JSON.parse(localStorage.getItem("vosb-ep-last") || "null"); return j && j.k === k && Array.isArray(j.d.p) && j.d.p.length ? j.d : null; } catch (e) { return null; } }
  function cachePut(k, d) { try { localStorage.setItem("vosb-ep-last", JSON.stringify({ k, d })); } catch (e) { try { localStorage.removeItem("vosb-ep-last"); } catch (e2) {} } }
  /* The pages are made one after the other. As soon as the page the reader wants is ready it is shown; the others fill in behind it
     (a slow tablet must not look frozen while 8 pages are laid out). `st.done` resolves when every page is ready. */
  async function buildPages(ed) {
    const tok = ++BTOK;
    BODIES = {}; FULL = {}; FULLP = {}; X.sums = {}; st.painted = 0;
    const np = ed.pages.length;
    assignAds(np);
    st.img = false;
    if (st.lay && imgModeOk(st.lay, ed)) {   // the finished page pictures + clickable areas (made by the daily file job): nothing to measure, no fonts to wait for
      st.img = true; PAGES = ed.pages.map((_, i) => pageImg(ed, i)); CONT = st.lay.c && typeof st.lay.c === "object" ? st.lay.c : {}; st.done = Promise.resolve(); st.fromServer = true;
      setTimeout(() => bgTexts(ed, tok), 1500);
      return;
    }
    if (st.lay && snapUsable(st.lay, ed)) {   // made by the daily file job: nothing to measure, the pages are shown at once; the texts for the story panel follow in the background
      PAGES = st.lay.p; CONT = st.lay.c; st.done = Promise.resolve(); st.fromServer = true;
      await Promise.race([fontsReady(), new Promise((r) => setTimeout(r, 1500))]);   // the page fonts first, so the text does not jump
      setTimeout(() => bgTexts(ed, tok), 400);
      return;
    }
    const want = Math.min(Math.max(st.pend ? st.pend[0] : st.page, 0), np - 1);
    const dims1 = loadDims(ed, 0, want + 1, 2500);
    try {   // short text for every story (to fill the pages) + the whole text of the front page (so the jump lines have something to carry on with)
      const [m, f, sm] = await Promise.all([rpc("epaper_bodies", { p_date: ed.date, p_max: 3200, p_lang: LGQ }), rpc("epaper_bodies", { p_date: ed.date, p_page: 1, p_lang: LGQ }).catch(() => null), rpc("epaper_summaries", { p_date: ed.date, p_lang: LGQ }).catch(() => null)])
      X.sums = sm && typeof sm === "object" && !Array.isArray(sm) ? sm : {};
      if (m && typeof m === "object" && !Array.isArray(m)) BODIES = m;
      if (f && typeof f === "object" && !Array.isArray(f)) { Object.assign(BODIES, f); FULL[0] = f; FULLP[0] = 2; }
    } catch (e) {}
    // the same issue, the same texts, the same ads and the same page maker as last time on this device: show the saved pages at once
    const ckey = cacheKey(ed), hit = cacheGet(ckey);
    if (hit) { PAGES = hit.p; CONT = hit.c; st.done = Promise.resolve(); return; }
    await Promise.all([fontsReady(), dims1]);
    if (tok !== BTOK) return;
    let meas = document.getElementById("ep-meas");
    if (!meas) { meas = document.createElement("div"); meas.id = "ep-meas"; meas.className = "ep-meas"; meas.setAttribute("aria-hidden", "true"); document.body.appendChild(meas); }
    meas.innerHTML = ""; const eng = ENG = L.create(X, meas);
    let conts = []; CONT = {};
    PAGES = ed.pages.map((_, i) => shell(ed, i, `<div class="ep-wait">${loc("পাতা তৈরি হচ্ছে…")}</div>`));
    let first; const ready = new Promise((r) => { first = r; });
    st.done = (async () => {
      try {
        for (let pi = 0; pi < np && tok === BTOK; pi++) {
          if (pi > want) await loadDims(ed, pi, pi + 1, 4000);   // the pictures of later pages were asked for while the first page was shown
          if (tok !== BTOK) break;
          const sk = document.createElement("div"); sk.innerHTML = shell(ed, pi, ""); meas.appendChild(sk);
          const Hb = sk.querySelector(".ep-body").clientHeight; sk.remove();
          const res = eng.body(ed.pages[pi], pi, Hb, BODIES, { canJump: pi < np - 1, conts, editorial: pi === np - 1 && !EN_MODE ? ed.editorial : null });
          conts = res.conts; conts.forEach((c) => { const u0 = c.units && c.units[0]; CONT[c.pi + ":" + c.ii] = { p: u0 ? u0.pi : 0, h: u0 ? u0.html : "", to: pi }; });
          PAGES[pi] = shell(ed, pi, res.html, res);
          if (pi === want) { first(); if (pi < np - 1) loadDims(ed, want + 1, np, 8000); }
          else if (pi > want && st.painted === tok) fillPage(pi);
          await new Promise((r) => setTimeout(r, 0));   // let the browser breathe between pages
        }
        if (tok === BTOK && !PAGES.some((h) => h.indexOf("ep-wait") > 0)) cachePut(ckey, { p: PAGES, c: CONT });
      } finally {
        if (tok === BTOK) { eng.destroy(); if (ENG === eng) ENG = null; meas.innerHTML = ""; }
        first();
      }
    })();
    await ready;
  }
  // texts needed only when a story is opened (the pages themselves came ready-made from the server)
  async function bgTexts(ed, tok) {
    try {
      const [m, f] = await Promise.all([rpc("epaper_bodies", { p_date: ed.date, p_max: 3200, p_lang: LGQ }), rpc("epaper_bodies", { p_date: ed.date, p_page: 1, p_lang: LGQ }).catch(() => null)]);
      if (tok !== BTOK || st.ed !== ed) return;
      if (m && typeof m === "object" && !Array.isArray(m)) BODIES = m;
      if (f && typeof f === "object" && !Array.isArray(f)) { Object.assign(BODIES, f); FULL[0] = f; FULLP[0] = 2; }
      if (st.sel) paintClip();
    } catch (e) {}
  }
  // a page that was made after the screen was drawn: put it in its place and in the thumbnail strip
  function fillPage(i) {
    const w = root.querySelector(`.ep-pgw[data-p="${i}"]`), t = root.querySelector(`.ep-th[data-go="${i}"] .tp`);
    if (w) { w.innerHTML = i === st.page ? PAGES[i] : lazyPics(PAGES[i]); if (i !== st.page && !IS_PDF) w.classList.add("w"); }
    if (t) t.innerHTML = railOf(PAGES[i]);
  }

  /* ---- clip: one story, readable ---- */
  const ICON = { listen: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h4l5 4V6l-5 4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>' };
  const CI = {
    share: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/></svg>',
    img: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="14" height="14" rx="2"/><circle cx="8" cy="9" r="1.4"/><path d="M3 15l4-4 4 4 3-3 3 3"/><path d="M19 12v7m0 0l-2.5-2.5M19 19l2.5-2.5"/></svg>',
    pdf: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5"/><text x="12.5" y="18" font-size="6.5" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none" font-family="sans-serif">PDF</text></svg>',
    link: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><rect x="7" y="14" width="10" height="7"/></svg>',
    full: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    fb: '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#1877f2"/><path fill="#fff" d="M13.4 20v-7h2.3l.4-2.8h-2.7V8.4c0-.8.3-1.3 1.4-1.3h1.4V4.6c-.3 0-1.1-.1-2.1-.1-2.1 0-3.5 1.3-3.5 3.6v2.1H8.3V13h2.3v7z"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#14110d"/><path fill="#fff" d="M16.9 6.5h2.1l-4.6 5.2 5.4 7.1h-4.2l-3.3-4.4-3.8 4.4H6.4l4.9-5.6L6.1 6.5h4.3l3 4 3.5-4zm-.7 11.1h1.2L9.5 7.7H8.2z"/></svg>',
    wa: '<svg viewBox="0 0 24 24" width="26" height="26"><circle cx="12" cy="12" r="11" fill="#25d366"/><path fill="#fff" d="M12 5.2a6.8 6.8 0 0 0-5.8 10.3L5.2 19l3.6-.9A6.8 6.8 0 1 0 12 5.2zm3.7 9.6c-.2.5-1 .9-1.4 1-.4 0-.8.2-2.7-.6-2.3-.9-3.7-3.2-3.8-3.4-.1-.1-.9-1.2-.9-2.3s.6-1.6.8-1.9c.2-.2.4-.3.5-.3h.4c.1 0 .3 0 .4.3l.6 1.5c.1.1.1.3 0 .4l-.3.4c-.1.1-.2.3-.1.4.1.2.6 1 1.3 1.6.9.8 1.6 1 1.8 1.1.2.1.3.1.4-.1l.6-.7c.1-.2.3-.2.5-.1l1.4.7c.2.1.3.2.4.3 0 .2 0 .6-.2 1.1z"/></svg>',
    cropm: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/></svg>',
    fbm: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M13.4 21v-8h2.7l.5-3.2h-3.2V7.7c0-.9.3-1.5 1.600-1.500h1.700V3.300c-.3 0-1.300-.1-2.500-.1-2.500 0-4.100 1.500-4.100 4.200v2.400H7.300V13h2.800v8z"/></svg>',
    xm: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M17.800 3h3l-6.600 7.500L22 21h-6.100l-4.800-6.300L5.600 21h-3l7-8L2 3h6.200l4.300 5.700zm-1.100 16.200h1.700L7.400 4.700H5.600z"/></svg>',
    wam: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a9 9 0 0 0-7.700 13.600L3 21l4.500-1.200A9 9 0 1 0 12 3z"/><path d="M8.800 8.500c.2-.6.8-.7 1.100-.2l.7 1.300c.2.400 0 .7-.3 1 .5 1 1.300 1.800 2.400 2.300.3-.3.600-.7 1-.5l1.300.7c.5.3.4.9-.2 1.400-.8.700-2.200.6-3.700-.2-1.700-.9-3-2.300-3.400-3.800-.2-.8-.1-1.500.1-2z"/></svg>',
  };
  const curSel = () => { if (!st.ed || !st.sel) return null; const p = st.ed.pages[st.sel[0]]; return p && p.items ? p.items[st.sel[1]] || null : null; };
  const curItem = curSel;
  const ORD = ["প্রথম পাতার", "২য় পাতার", "৩য় পাতার", "৪র্থ পাতার", "৫ম পাতার", "৬ষ্ঠ পাতার", "৭ম পাতার", "৮ম পাতার", "৯ম পাতার", "১০ম পাতার"];
  const FS_B = [13.5, 15, 17, 19], FS_H = [20, 23, 26, 30];
  const textOf = (it, pi) => (FULL[pi] && FULL[pi][it.id]) || BODIES[it.id] || "";
  /* the story exactly as it is printed on the page (picture, headline, columns), enlarged to the width of the reader panel — like a newspaper site shows a clipping */
  function snapOf(pi, ii, cvOn) {
    const els = [...root.querySelectorAll(`.ep-pgw .ep-bk[data-pi="${pi}"][data-ii="${ii}"]`)];
    const el = els.find((e) => e.classList.contains("cont") === !!cvOn) || (cvOn ? null : els[0]);
    if (!el) return null;
    wakePics(el.closest(".ep-pgw"));
    if (st.img) {
      const w = el.offsetWidth, h = el.offsetHeight, im = el.closest(".ep-pgw").querySelector(".ep-pimg"), u = im && (im.getAttribute("src") || "");
      if (!(w > 20 && h > 20 && u)) return null;
      return { w, h, vars: "", html: `<div class="ep-crop" style="background-image:url('${esc(u)}');background-size:1000px 1520px;background-position:-${el.offsetLeft}px -${el.offsetTop}px"></div>` };
    }
    const sp = /span (\d)/.exec(el.getAttribute("style") || ""), row = el.parentElement;
    const w = el.offsetWidth || (sp ? Number(sp[1]) * 160 : 0), h = el.offsetHeight || (row ? parseInt(row.style.height, 10) : 0);
    if (!(w > 100 && h > 40)) return null;
    const pg = el.closest(".ep-pg"), v = pg ? (pg.getAttribute("style") || "").match(/--(?:fs|lh):[^;]+/g) : null;
    return { w, h, vars: v ? v.join(";") : "", html: thumbOf(el.outerHTML).replace(/ loading="lazy"/g, ' loading="eager"').replace(/ class="ep-bk ([^"]*)"/, (m, c) => ` class="ep-bk ${c.replace(/\b(sel|flash)\b/g, "")}"`) };
  }
  function fitSnap() {
    const c = document.getElementById("ep-clip"), b = c && c.querySelector(".ep-snapbox"); if (!b) return;
    const w = Number(b.dataset.w), h = Number(b.dataset.h), P = b.clientWidth; if (!(w > 0 && P > 0)) return;
    const k = Math.min(3, P / w);
    b.firstElementChild.style.transform = "scale(" + k.toFixed(4) + ")"; b.style.height = Math.ceil(h * k) + "px";
  }
  function clipHtml() {
    const ed = st.ed, it = curSel();
    if (!it) return `<div class="ep-ch"><span>প্রধান সংস্করণ · পৃষ্ঠা ${esc(bn(st.page + 1))}</span><button type="button" class="ep-x" data-act="closeclip" aria-label="বন্ধ করুন">✕</button></div><div class="ep-hint"><b>খবর পড়তে পাতার যেকোনো লেখায় ট্যাপ করুন।</b><br>এখানে পুরো খবর বড় অক্ষরে খুলবে — শেয়ার, ডাউনলোড ও শুনুন সুবিধাসহ।</div>
      <div class="ep-note"><small>ই-পেপার</small><b>প্রতিদিন সকালে নতুন সংখ্যা</b><span>৩০ দিনের সংখ্যা সবার জন্য খোলা। পুরোনো সব সংখ্যা পড়তে বিনামূল্যে সদস্য হোন।</span></div>`;
    const pi = st.sel[0], pgNo = pi + 1;
    const slug = safeSlug(it.slug), link = slug ? ORIGIN + (EN_MODE ? "/en/read/" : "/read/") + slug : ORIGIN + "/epaper?d=" + ed.date;
    const enc = encodeURIComponent(link), ttl = encodeURIComponent(it.t);
    const cover = safeImg(it.img), cont = CONT[pi + ":" + st.sel[1]];
    let ps = L.paras(textOf(it, pi), it.x, X);
    const cvOn = !!(cont && st.cv);
    if (cvOn) {   // opened from "এরপর … পাতায়": show the part that carries on, not the whole story
      let at = -1, cut = 0;
      if (cont.h) ps.some((p, i) => { const x = p.html.indexOf(cont.h); if (x >= 0) { at = i; cut = x; return true; } return false; });
      if (at < 0) at = Math.max(0, ps.findIndex((p) => p.pi >= cont.p));
      ps = ps.slice(at).map((p, i) => (i === 0 && cut ? { h: p.h, html: p.html.slice(cut), pi: p.pi } : p));
    }
    const desk = esc(DESK[it.cat] || "ভিওএসবি ডেস্ক:");
    const loading = !FULL[pi] && FULLP[pi] === 1;
    const ct = ps.map((p, i) => p.h ? `<h4>${p.html}</h4>` : `<p>${i === 0 && !cvOn ? `<b class="by">${desk}</b> ` : ""}${p.html}</p>`).join("");
    const snap = snapOf(pi, st.sel[1], cvOn);
    const tw = "https://twitter.com/intent/tweet?text=" + ttl + "&url=" + enc;
    const tool = (inner, attrs, label) => `<${attrs.startsWith("href") ? "a" : "button type=\"button\""} class="ep-ic" ${attrs} aria-label="${label}" title="${label}">${inner}</${attrs.startsWith("href") ? "a" : "button"}>`;
    const tools = [
      ed.imgs >= pgNo ? tool(CI.img, 'data-act="dlstory" data-k="jpg"', "খবরের ছবি ডাউনলোড") : tool(CI.img, 'data-act="print"', "ডাউনলোড"),
      ed.imgs >= pgNo ? tool(CI.pdf, 'data-act="dlstory" data-k="pdf"', "খবরের পিডিএফ ডাউনলোড") : "",
      ed.imgs >= pgNo ? tool(CI.cropm, 'data-act="dl"', "পাতা বা পাতার অংশ ডাউনলোড") : "",
      tool(CI.link, 'data-act="copy"', "লিংক কপি"),
      tool(CI.print, 'data-act="print"', "প্রিন্ট"),
      tool(CI.full, 'data-act="clipfull" data-wide="1"', "বড় পর্দায় দেখুন"),
      tool(CI.fbm, `href="https://www.facebook.com/sharer/sharer.php?u=${enc}" target="_blank" rel="noopener noreferrer"`, "ফেসবুকে শেয়ার"),
      tool(CI.xm, `href="${tw}" target="_blank" rel="noopener noreferrer"`, "এক্সে শেয়ার"),
      tool(CI.wam, `href="https://wa.me/?text=${ttl}%20${enc}" target="_blank" rel="noopener noreferrer"`, "হোয়াটসঅ্যাপে শেয়ার"),
    ].join("");
    const pill = (inner, attrs, cls) => attrs.startsWith("href") ? `<a class="ep-pill${cls || ""}" ${attrs}>${inner}</a>` : `<button type="button" class="ep-pill${cls || ""}" ${attrs}>${inner}</button>`;
    const pills = [
      cont ? pill(`বাকি অংশ: পৃষ্ঠা ${esc(bn(pi + 2))} →`, `data-act="jump" data-to="${pi + 1}" data-pi="${pi}" data-ii="${st.sel[1]}"`, " red") : "",
      ed.imgs >= pgNo ? pill(CI.img + " খবরের ছবি", 'data-act="dlstory" data-k="jpg"') : pill(CI.print + " ডাউনলোড", 'data-act="print"'),
      ed.imgs >= pgNo ? pill(CI.print + " খবর পিডিএফ", 'data-act="dlstory" data-k="pdf"') : "",
      ed.imgs >= pgNo ? pill(CI.img + " পুরো পাতা/অংশ", 'data-act="dl"') : "",
      pill(CI.share + " শেয়ার", 'data-act="share"'),
      pill(CI.fb + " ফেসবুক", `href="https://www.facebook.com/sharer/sharer.php?u=${enc}" target="_blank" rel="noopener noreferrer"`),
      pill(CI.wa + " হোয়াটসঅ্যাপ", `href="https://wa.me/?text=${ttl}%20${enc}" target="_blank" rel="noopener noreferrer"`),
      pill(CI.link + " লিংক", 'data-act="copy"'),
      snap ? pill("অ বড় অক্ষরে পড়ুন", 'data-act="bigtext"') : "",
    ].join("");
    return `<div class="ep-ch"><span>প্রধান সংস্করণ · পৃষ্ঠা ${esc(bn(pgNo))}</span><button type="button" class="ep-x" data-act="closeclip" aria-label="বন্ধ করুন">✕</button></div>
      <div class="ep-pills">${pills}</div>
      <div class="ep-tools">${tools}</div>
      <div class="ep-fs">${cont ? `<button type="button" class="ep-chip" data-act="jump" data-to="${pi + 1}" data-pi="${pi}" data-ii="${st.sel[1]}">বাকি অংশ: পৃষ্ঠা ${esc(bn(pi + 2))} →</button>` : ""}<button type="button" class="ep-sm" data-act="fs-" aria-label="লেখা ছোট করুন">${EN_MODE ? "A-" : "অ-"}</button><button type="button" class="ep-sm" data-act="fs+" aria-label="লেখা বড় করুন" style="font-size:1.1rem">${EN_MODE ? "A+" : "অ+"}</button>
        ${"speechSynthesis" in window ? `<button type="button" class="ep-sm" data-act="listen">${ICON.listen} শুনুন</button>` : ""}</div>
      ${snap ? `<div class="ep-clipbox snapmode"><div class="ep-snapbox" data-act="clipfull" data-w="${snap.w}" data-h="${snap.h}" title="বড় করে দেখুন"><div class="ep-snap" style="width:${snap.w}px;height:${snap.h}px;${esc(snap.vars)}">${snap.html}</div></div>
        <div class="meta"><b>${esc((DESK[it.cat] || "ভিওএসবি ডেস্ক:").replace(/:$/, ""))}</b><span>· ${esc(timeOf(it.at, ed.date))}</span><span class="v">যাচাইকৃত সূত্র</span></div>
        ${cvOn ? `<div class="ep-cvnote"><span>${EN_MODE ? "Continued from page " + esc(String(pi + 1)) + " — starts here" : esc(ORD[pi] || bn(pi + 1) + " পাতার") + " পর — এখান থেকে চলছে"}</span><button type="button" data-act="fullstory">শুরু থেকে পড়ুন</button></div>` : ""}
        <div class="ep-big"><div class="ep-rdh">পড়ার সুবিধার জন্য বড় লেখা</div><div class="ct" style="font-size:calc(var(--bz, 1) * ${FS_B[st.fs]}px)">${ct}</div>${loading ? `<p class="ld">পুরো খবর আনা হচ্ছে…</p>` : ""}
        ${slug ? `<a class="ep-read" href="${EN_MODE ? "/en/read/" : "/read/"}${esc(slug)}">পূর্ণ খবর পড়ুন →</a>` : ""}</div></div>` : `<div class="ep-clipbox"><div class="k">${esc(KICK[it.cat] || "খবর")}</div><h2 style="font-size:calc(var(--hz, 1) * ${FS_H[st.fs]}px)">${esc(it.t)}</h2>
        <div class="meta"><b>${esc((DESK[it.cat] || "ভিওএসবি ডেস্ক:").replace(/:$/, ""))}</b><span>· ${esc(timeOf(it.at, ed.date))}</span><span class="v">যাচাইকৃত সূত্র</span></div>
        ${cover ? `<img class="cv" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
        ${cvOn ? `<div class="ep-cvnote"><span>${EN_MODE ? "Continued from page " + esc(String(pi + 1)) + " — starts here" : esc(ORD[pi] || bn(pi + 1) + " পাতার") + " পর — এখান থেকে চলছে"}</span><button type="button" data-act="fullstory">শুরু থেকে পড়ুন</button></div>` : ""}<div class="ct" style="font-size:calc(var(--bz, 1) * ${FS_B[st.fs]}px)">${ct}</div>${loading ? `<p class="ld">পুরো খবর আনা হচ্ছে…</p>` : ""}
        ${slug ? `<a class="ep-read" href="${EN_MODE ? "/en/read/" : "/read/"}${esc(slug)}">পূর্ণ খবর পড়ুন →</a>` : ""}</div>`}`;
  }
  window.addEventListener("resize", () => { try { fitSnap(); } catch (e) {} });
  function paintClip() { const c = document.getElementById("ep-clip"); if (c && st.ed) { const y = c.scrollTop; c.innerHTML = clipHtml(); fitSnap(); c.scrollTop = y; } }
  function ensureFull(pi) {
    if (FULL[pi] || FULLP[pi] === 1 || !st.ed) return;
    FULLP[pi] = 1; const d = st.ed.date;
    rpc("epaper_bodies", { p_date: d, p_page: pi + 1, p_lang: LGQ }).then((m) => { if (!st.ed || st.ed.date !== d) return; FULL[pi] = m && typeof m === "object" ? m : {}; FULLP[pi] = 2; if (st.sel && st.sel[0] === pi) paintClip(); }).catch(() => { FULLP[pi] = 0; if (st.sel && st.sel[0] === pi) paintClip(); });
  }

  const EI = { cal: "M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4", dl: "M12 3v11M8 10l4 4 4-4M5 20h14", mail: "M4 6h16v12H4zM4 7l8 6 8-6", ok: "M5 12.500l4.500 4.500L19 7", print: "M7 9V3h10v6M5 9h14a2 2 0 0 1 2 2v5h-4M7 16H3v-5a2 2 0 0 1 2-2M7 14h10v7H7z", globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.600 2.500 3.800 5.500 3.800 9s-1.200 6.500-3.800 9c-2.600-2.500-3.800-5.500-3.800-9S9.400 5.500 12 3z", prev: "M14.500 5l-7 7 7 7", next: "M9.500 5l7 7-7 7" };
  const ei = (k) => `<svg class="ep-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${EI[k]}"/></svg>`;
  const mailLabel = () => (st.mail ? ei("ok") + '<span class="hm"> ইমেইলে পাচ্ছেন</span>' : ei("mail") + '<span class="hm"> ইমেইলে ই-পেপার</span>');

  /* ---- main paint ---- */
  let ro = null;
  function fitScale() {
    const b = document.getElementById("ep-stagebox"); if (!b) return;
    const s = IS_PDF ? 1 : Math.min(1.6, Math.max(0.2, b.clientWidth / 1000));
    b.style.setProperty("--s", s.toFixed(4));
  }
  function paint() {
    const ed = st.ed, prev = ed.prev, next = ed.next, np = ed.pages.length;
    const dp = dparts(ed.date), dShort = esc(bn(dp.d) + " " + MONTHS[dp.m - 1]);
    root.innerHTML = `<div class="ep-bar" role="toolbar" aria-label="ই-পেপার">
        <button type="button" class="ep-b" data-act="day" data-d="${esc(prev || "")}" ${prev ? "" : "disabled"} aria-label="আগের সংখ্যা">${ei("prev")}<span class="hm"> আগের দিন</span></button>
        <button type="button" class="ep-b o" data-act="archive" aria-label="আর্কাইভ">${ei("cal")}<span class="ep-dt"><span class="hm">${esc(WDAY[dparts(ed.date).dow])}, </span>${esc(bn(dparts(ed.date).d) + " " + MONTHS[dparts(ed.date).m - 1] + " " + bn(dparts(ed.date).y))}</span></button>
        <button type="button" class="ep-b" data-act="day" data-d="${esc(next || "")}" ${next ? "" : "disabled"} aria-label="পরের সংখ্যা"><span class="hm">পরের দিন </span>${ei("next")}</button>
        <select class="ep-sel" id="ep-sel" aria-label="পাতা বেছে নিন">${ed.pages.map((p, i) => `<option value="${i}"${i === st.page ? " selected" : ""}>পাতা ${esc(bn(i + 1))} · ${esc(p.name)}</option>`).join("")}</select>
        <div class="ep-bt"><button type="button" class="ep-b ln" data-act="search" aria-label="খুঁজুন">${ei("search")}<span class="hm"> খুঁজুন</span></button>
        <button type="button" class="ep-b ln ep-lang" data-act="eplang" aria-label="${EN_MODE ? "বাংলায় পড়ুন" : "Read in English"}" title="${EN_MODE ? "বাংলায় পড়ুন" : "Read in English"}">${ei("globe")}<span>${EN_MODE ? "বাংলা" : "EN"}</span></button>
        <button type="button" class="ep-b ln" data-act="dl" aria-label="ডাউনলোড">${ei("dl")}<span class="hm"> ডাউনলোড</span></button>
        <button type="button" class="ep-b ln hm" data-act="print">${ei("print")}<span> প্রিন্ট</span></button>
        <button type="button" class="ep-b ln" data-act="mail" aria-label="ইমেইলে ই-পেপার">${mailLabel()}</button></div></div>
      <div class="ep-wrap">
        <nav class="ep-rail" aria-label="সকল পাতা"><h2>সকল পাতা</h2>${PAGES.map((h, i) => `<div class="ep-th${i === st.page ? " on" : ""}" role="button" tabindex="0" data-go="${i}" aria-label="পৃষ্ঠা ${esc(bn(i + 1))}: ${esc(ed.pages[i].name)}"><i>${esc(bn(i + 1))}</i><span class="tp">${st.img ? `<img class="ep-timg" src="${esc(st.lay.t[i])}" alt="" draggable="false">` : i === st.page ? railOf(h) : ""}</span></div>`).join("")}</nav>
        <div class="ep-stagebox" id="ep-stagebox"><button type="button" class="ep-arrow l" data-act="pg-" aria-label="আগের পাতা" ${st.page === 0 ? "disabled" : ""}>‹</button><button type="button" class="ep-arrow r" data-act="pg+" aria-label="পরের পাতা" ${st.page >= np - 1 ? "disabled" : ""}>›</button>
          <div id="ep-sheet" aria-live="polite">${PAGES.map((h, i) => `<div class="ep-pgw${i === st.page ? " on" : ""}" data-p="${i}">${i === st.page ? h : lazyPics(h)}</div>`).join("")}</div>
          <div class="ep-pgno" id="ep-pgno">পৃষ্ঠা ${esc(bn(st.page + 1))} / ${esc(bn(np))}</div></div>
        <aside class="ep-clip" id="ep-clip" aria-label="নির্বাচিত খবর"></aside></div>`;
    fitScale();
    const b = document.getElementById("ep-stagebox");
    if (ro) ro.disconnect();
    if ("ResizeObserver" in window && b) { ro = new ResizeObserver(fitScale); ro.observe(b); }
    paintClip();
  }
  function show(pi, scroll) {
    st.page = Math.max(0, Math.min(st.ed.pages.length - 1, pi)); st.sel = null; st.cv = false;
    wakePage(st.page); if (st.img) { wakePage(st.page + 1); wakePage(st.page - 1); }
    root.querySelectorAll(".ep-pgw").forEach((e) => e.classList.toggle("on", Number(e.dataset.p) === st.page));
    root.querySelectorAll(".ep-th").forEach((e) => e.classList.toggle("on", Number(e.dataset.go) === st.page));
    root.querySelectorAll(".ep-pgw .sel").forEach((e) => e.classList.remove("sel"));
    const l = root.querySelector(".ep-arrow.l"), r = root.querySelector(".ep-arrow.r"), sel = document.getElementById("ep-sel"), no = document.getElementById("ep-pgno");
    if (l) l.disabled = st.page === 0; if (r) r.disabled = st.page >= st.ed.pages.length - 1;
    if (sel) sel.value = String(st.page);
    if (no) no.textContent = "পৃষ্ঠা " + bn(st.page + 1) + " / " + bn(st.ed.pages.length);
    const c = document.getElementById("ep-clip"); if (c) c.classList.remove("open");
    paintClip(); urlSync(); trackAds(st.page);
    if (scroll) { const s = document.getElementById("ep-stagebox"); if (s) { const y = s.getBoundingClientRect().top + window.scrollY - 60; if (window.scrollY > y) window.scrollTo({ top: y, behavior: "smooth" }); } }
  }
  function jumpTo(to, pi, ii) {   // "এরপর N এর পাতায়": open that page and the part of the story that carries on there
    show(to, true); pick(pi, ii, true);
    const el = root.querySelector(`.ep-pgw[data-p="${st.page}"] .ep-bk.cont[data-pi="${pi}"][data-ii="${ii}"]`);
    if (el) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
  }
  function pick(pi, ii, cv) {
    st.sel = [pi, ii]; st.cv = !!cv;
    root.querySelectorAll(".ep-pgw .sel").forEach((e) => e.classList.remove("sel"));
    root.querySelectorAll(`.ep-pgw [data-pi="${pi}"][data-ii="${ii}"]`).forEach((e) => e.classList.add("sel"));
    paintClip(); ensureFull(pi);
    if (window.VOSB_DL && window.VOSB_DL.prep && window.matchMedia("(max-width:600px)").matches) setTimeout(() => window.VOSB_DL.prep(), 250);
    const c = document.getElementById("ep-clip"); if (c) { c.scrollTop = 0; if (window.matchMedia("(max-width:1180px)").matches) { c.classList.add("open"); fitSnap(); const x = c.querySelector(".ep-x"); if (x) x.focus(); } }
  }
  function urlSync() { try { const u = new URL(location.href); u.searchParams.set("d", st.ed.date); u.searchParams.delete("s"); st.page ? u.searchParams.set("p", String(st.page + 1)) : u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + u.search); } catch (e) {} }

  /* ---- loading ---- */
  /* While the interactive pages are being laid out (a few seconds the first time on a device), show the page picture the server already made,
     so the reader sees the paper at once instead of an empty box. Skipped when the saved layout of this day is on the device (it opens at once anyway). */
  function previewPaint(ed) {
    try {
      const np = ed.pages.length; if (!(ed.imgs >= np) || IS_PDF) return;
      let k = ""; try { k = (JSON.parse(localStorage.getItem("vosb-ep-last") || "null") || {}).k || ""; } catch (e) {}
      if (k.slice(-ed.date.length - 1) === "-" + ed.date) return;
      const n = Math.min(Math.max(st.pend ? st.pend[0] : st.page, 0), np - 1) + 1;
      root.innerHTML = `<div class="ep-prev"><img src="${esc(FILES + FP(ed.date) + "-p" + n + ".jpg")}" alt="" fetchpriority="high" referrerpolicy="no-referrer"><span class="ep-prevnote">ইন্টারেক্টিভ পাতা তৈরি হচ্ছে…</span></div>`;
      const im = root.querySelector(".ep-prev img"); if (im) im.addEventListener("error", () => { const b = im.parentNode; if (b) b.remove(); });
    } catch (e) {}
  }
  async function load(d) {
    root.innerHTML = skeleton();
    document.body.classList.remove("ep-all");
    stopSpeak();
    try {
      st.lay = null; st.fromServer = false;
      const layP = IS_PDF ? Promise.resolve(null) : rpc("epaper_layout", { p_date: d || null, p_lang: LGQ }).catch(() => null);
      const adsP = !ADS.length && !st.adsTried ? (st.adsTried = true, loadAds()) : Promise.resolve();
      const [ed, lay0] = await Promise.all([rpc("epaper_get", d ? { p_date: d } : {}), layP]);
      st.lay = lay0 && typeof lay0 === "object" ? lay0 : null;
      if (!ed || ed.none) {
        root.innerHTML = stateBox("আজকের ই-পেপার এখনো প্রস্তুত হয়নি", "প্রতিদিন সকালে নতুন সংখ্যা প্রকাশ হয়। একটু পরে আবার দেখুন, অথবা আগের সংখ্যা পড়ুন।", `<button type="button" class="ep-b o" data-act="archive">📅 আর্কাইভ দেখুন</button>`);
        return;
      }
      if (ed.locked) {
        root.innerHTML = stateBox("এটি ৩০ দিনের পুরোনো সংখ্যা", `${esc(longBn(ed.date))}-এর সংখ্যাটি সদস্যদের জন্য। বিনামূল্যে সাইন-আপ বা লগইন করে পড়ুন।`,
          `<button type="button" class="ep-b o" data-act="login">লগইন / সাইন-আপ</button> <button type="button" class="ep-b ln" data-act="day" data-d="">আজকের সংখ্যা</button>`);
        current = ed.date; return;
      }
      if (EN_MODE) {   // English edition: English headline + intro of every story (the stories and their places stay the same); the files are the English ones
        try { const tt = await rpc("epaper_titles", { p_date: ed.date }); (ed.pages || []).forEach((pg) => (pg.items || []).forEach((it) => { const o = tt && tt[it.id]; if (o && o.t) { it.t = o.t; it.x = o.x || ""; } else { it.x = ""; } })); } catch (e) {}
        ed.pdf = !!ed.pdf_en; ed.imgs = ed.imgs_en || 0;
      }
      st.ed = ed; current = ed.date;
      const qs = new URLSearchParams(location.search), want = Number(qs.get("p")) || 1, sg = safeSlug(qs.get("s") || "");
      if (sg && !st.pend) { for (let a = 0; a < ed.pages.length && !st.pend; a++) { const ix = (ed.pages[a].items || []).findIndex((o) => o.slug === sg); if (ix >= 0) st.pend = [a, ix]; } }
      st.page = Math.min(Math.max(want - 1, 0), ed.pages.length - 1); st.sel = null;
      document.title = loc("ই-পেপার ·") + " " + loc(longBn(ed.date)) + " | Voice of Startup Bangladesh";
      if (!st.lay) previewPaint(ed);
      await adsP;
      if (st.mail === null) mailStatus();
      if (st.pend) { st.page = Math.min(st.pend[0], ed.pages.length - 1); }
      await buildPages(ed);
      paint(); st.painted = BTOK; urlSync(); trackAds(st.page); warmUp(BTOK);
      document.body.classList.add("ep-ready");
      Promise.resolve(st.done).then(() => { if (st.ed === ed) document.body.classList.add("ep-all"); }, () => {});
      if (st.pend) { const [pp, ii] = st.pend; st.pend = null; if (ed.pages[pp] && ed.pages[pp].items[ii]) pick(pp, ii); }
    } catch (e) {
      root.innerHTML = stateBox("ই-পেপার খোলা যায়নি", "ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।", `<button type="button" class="ep-b o" data-act="retry">আবার চেষ্টা করুন</button>`);
    }
  }

  /* ---- archive (calendar) ---- */
  async function openArchive() {
    const ov = document.getElementById("ep-ov"); ov.classList.add("on"); ov.querySelector(".ep-dlg").innerHTML = `<button type="button" class="cx" data-act="closeov" aria-label="বন্ধ করুন">✕</button><h2>আর্কাইভ</h2><p class="s">লোড হচ্ছে…</p>`;
    try {
      if (!st.list) st.list = await rpc("epaper_list", {});
      const t = current || dhakaToday(); if (!st.cal) st.cal = { y: Number(t.slice(0, 4)), m: Number(t.slice(5, 7)) };
      drawCal();
    } catch (e) { ov.querySelector(".ep-dlg").innerHTML = `<button type="button" class="cx" data-act="closeov" aria-label="বন্ধ করুন">✕</button><h2>আর্কাইভ</h2><p class="s">আর্কাইভ লোড হয়নি। একটু পরে আবার চেষ্টা করুন।</p>`; }
  }
  function drawCal() {
    const { y, m } = st.cal, map = {}; (st.list || []).forEach((r) => { map[r.d] = r; });
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const keys = Object.keys(map).sort(), lo = keys[0] ? Number(keys[0].slice(0, 4)) * 12 + Number(keys[0].slice(5, 7)) : 0, hi = keys.length ? Number(keys[keys.length - 1].slice(0, 4)) * 12 + Number(keys[keys.length - 1].slice(5, 7)) : 0, cur = y * 12 + m;
    let cells = "";
    for (let i = 0; i < first; i++) cells += `<span class="e"></span>`;
    for (let d = 1; d <= dim; d++) {
      const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, r = map[key];
      cells += r ? `<button type="button" data-ad="${key}" class="${key === current ? "on " : ""}${r.lock ? "lk" : ""}" aria-label="${esc(longBn(key))}${r.lock ? " (সদস্যদের জন্য)" : ""}">${esc(bn(d))}<small>${r.lock ? "🔒" : "সংখ্যা " + esc(bn(r.n || ""))}</small></button>` : `<span class="e">${esc(bn(d))}</span>`;
    }
    const guest = !(window.VOSB_AUTH && window.VOSB_AUTH.isIn && window.VOSB_AUTH.isIn());
    document.querySelector("#ep-ov .ep-dlg").innerHTML = `<button type="button" class="cx" data-act="closeov" aria-label="বন্ধ করুন">✕</button><h2>আর্কাইভ</h2>
      <p class="s">তারিখ বেছে নিন। শেষ ৩০ দিনের সংখ্যা সবার জন্য খোলা${guest ? "; পুরোনো সংখ্যা (🔒) পড়তে বিনামূল্যে লগইন করুন" : ""}।</p>
      <div class="ep-mon"><button type="button" class="ep-sm" data-act="mon-" ${cur <= lo ? "disabled" : ""} aria-label="আগের মাস">‹</button><span>${esc(MONTHS[m - 1])} ${esc(bn(y))}</span><button type="button" class="ep-sm" data-act="mon+" ${cur >= hi ? "disabled" : ""} aria-label="পরের মাস">›</button></div>
      <div class="ep-cal">${(I18.wd || ["র", "সো", "ম", "বু", "বৃ", "শু", "শ"]).map((w) => `<span class="w">${w}</span>`).join("")}${cells}</div>
      <p class="s" style="margin:14px 0 0"><a href="/edition/" style="color:var(--orgd);font-weight:700">সব সংখ্যার তালিকা (টেক্সট) →</a></p>`;
  }
  const closeOv = () => { const ov = document.getElementById("ep-ov"); if (ov) ov.classList.remove("on"); };
  function goDate(d) {
    closeOv();
    const r = (st.list || []).find((x) => x.d === d);
    if (r && r.lock && !(window.VOSB_AUTH && window.VOSB_AUTH.isIn && window.VOSB_AUTH.isIn())) { login(d); return; }
    const u = new URL(location.href); u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + "?d=" + encodeURIComponent(d));
    load(d); window.scrollTo({ top: 0 });
  }
  async function login(d) {
    const A = window.VOSB_AUTH;
    if (!A || !A.requireLogin) { location.href = "/account"; return; }
    const u = await A.requireLogin("পুরোনো সংখ্যা পড়তে লগইন করুন", "Sign in to read older issues");
    if (u) { st.list = null; load(d || current); }
  }

  /* ---- search (this issue at once, all issues through the database) ---- */
  const norm = (s) => String(s || "").toLowerCase();
  let searchT = 0, searchSeq = 0;
  function openSearch() {
    const ov = document.getElementById("ep-ov"); ov.classList.add("on");
    ov.querySelector(".ep-dlg").innerHTML = `<button type="button" class="cx" data-act="closeov" aria-label="বন্ধ করুন">✕</button><h2>খুঁজুন</h2>
      <p class="s">শিরোনাম বা খবরের শব্দ লিখুন। প্রথমে এই সংখ্যায়, তারপর সব সংখ্যায় খোঁজা হবে।</p>
      <input class="ep-in" id="ep-q" type="search" maxlength="60" placeholder="যেমন: ফান্ডিং, বিকাশ, আইপিও" autocomplete="off" aria-label="খোঁজার শব্দ">
      <div id="ep-res" class="ep-res" aria-live="polite"></div>`;
    const inp = document.getElementById("ep-q"); inp.focus();
    inp.addEventListener("input", () => { clearTimeout(searchT); searchT = setTimeout(() => runSearch(inp.value.trim()), 350); });
  }
  async function runSearch(q) {
    const box = document.getElementById("ep-res"); if (!box) return;
    const seq = ++searchSeq;
    if (q.length < 2) { box.innerHTML = ""; return; }
    const nq = norm(q), here = [];
    if (st.ed) st.ed.pages.forEach((p, pi) => (p.items || []).forEach((it, ii) => { if (norm(it.t).includes(nq) || norm(it.x).includes(nq)) here.push({ pi, ii, t: it.t, s: it.s }); }));
    const row = (attrs, t, meta) => `<button type="button" class="ep-hit" ${attrs}><b>${esc(t)}</b><span>${esc(meta)}</span></button>`;
    const part1 = `<h3>এই সংখ্যায়${here.length ? " (" + esc(bn(here.length)) + ")" : ""}</h3>` + (here.length ? here.slice(0, 20).map((o) => row(`data-sp="${o.pi}" data-si="${o.ii}"`, o.t, "পাতা " + bn(o.pi + 1) + " · " + srcName(o.s))).join("") : `<p class="s">এই সংখ্যায় কিছু পাওয়া যায়নি।</p>`);
    box.innerHTML = part1 + `<h3>সব সংখ্যায়</h3><p class="s">খুঁজছি…</p>`;
    try {
      const r = await rpc("epaper_search", { p_q: q });
      if (seq !== searchSeq) return;
      const rest = (r || []).filter((x) => !(st.ed && x.d === st.ed.date));
      box.innerHTML = part1 + `<h3>অন্য সংখ্যায়${rest.length ? " (" + esc(bn(rest.length)) + ")" : ""}</h3>` + (rest.length ? rest.map((x) => row(`data-sd="${esc(x.d)}" data-sp="${Number(x.p) - 1}" data-si="${Number(x.i)}"`, x.t, longBn(x.d) + " · পাতা " + bn(x.p) + " · " + srcName(x.s))).join("") : `<p class="s">অন্য সংখ্যায় কিছু পাওয়া যায়নি।</p>`);
    } catch (e) { if (seq === searchSeq) box.innerHTML = part1 + `<p class="s">সব সংখ্যায় খোঁজা এখন যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।</p>`; }
  }
  function openHit(d, pi, ii) {
    closeOv();
    if (d && st.ed && d !== st.ed.date) { st.pend = [pi, ii]; const u = new URL(location.href); u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + "?d=" + encodeURIComponent(d)); load(d); window.scrollTo({ top: 0 }); return; }
    show(pi, true); pick(pi, ii);
  }

  /* ---- e-mail edition (members who ask for it) ---- */
  async function mailStatus() { const A = window.VOSB_AUTH; if (!(A && A.isIn && A.isIn())) { st.mail = false; return; } try { st.mail = !!(await rpc("epaper_mail_get", {})); } catch (e) { st.mail = false; } const b = document.querySelector('.ep-bar [data-act="mail"]'); if (b) b.innerHTML = mailLabel(); }
  async function toggleMail() {
    const A = window.VOSB_AUTH;
    if (!(A && A.isIn && A.isIn())) { const u = A && A.requireLogin ? await A.requireLogin("ইমেইলে ই-পেপার পেতে লগইন করুন", "Sign in to get the e-paper by e-mail") : null; if (!u) return; await mailStatus(); }
    try {
      const on = !st.mail; st.mail = !!(await rpc("epaper_mail_set", { p_on: on }));
      const b = root.querySelector('[data-act="mail"]'); if (b) b.innerHTML = mailLabel();
      toast(st.mail ? "প্রতিদিন সকালে ই-পেপার ইমেইলে পাবেন" : "ইমেইল বন্ধ করা হয়েছে");
    } catch (e) { toast("এখন হচ্ছে না, একটু পরে চেষ্টা করুন"); }
  }

  /* ---- print: the finished page pictures when they exist (they print exactly like the screen), else the live pages ---- */
  async function printIssue() {
    const ed = st.ed; if (!ed) return window.print();
    try { await st.done; } catch (e) {}
    let box = document.getElementById("ep-pi");
    if (ed.imgs >= 1 && (!box || box.dataset.d !== ed.date)) {
      if (box) box.remove();
      box = document.createElement("div"); box.id = "ep-pi"; box.className = "ep-pi"; box.dataset.d = ed.date;
      box.innerHTML = "";
      const base = FILES + FP(ed.date), loads = [];
      for (let i = 0; i < Math.min(ed.imgs, 8); i++) {   // print uses the high-quality picture (3000 px wide); if it is missing, the normal one
        const im = new Image(); im.alt = ""; im.referrerPolicy = "no-referrer"; let again = false;
        loads.push(new Promise((r) => { im.onload = () => r(); im.onerror = () => { if (!again) { again = true; im.src = base + "-p" + (i + 1) + ".jpg"; } else r(); }; setTimeout(r, 30000); }));
        im.src = base + "-hq-p" + (i + 1) + ".jpg"; box.appendChild(im);
      }
      document.body.appendChild(box);
      await Promise.all(loads);
    }
    root.querySelectorAll(".ep-pgw").forEach((w) => wakePics(w));
    window.print();
  }

  /* ---- one page as a picture ---- */
  async function saveImage() {
    const ed = st.ed, n = (st.sel ? st.sel[0] : st.page) + 1, base = FILES + FP(ed.date), name = "voice-of-startup-" + ed.date + "-page-" + n + ".jpg";
    let url = base + "-p" + n + ".jpg";
    try {
      let r = null; try { r = await fetch(base + "-hq-p" + n + ".jpg"); } catch (x) { r = null; }   // the high-quality picture (3000 px wide) when it exists
      if (r && r.ok) url = base + "-hq-p" + n + ".jpg"; else { r = await fetch(url); if (!r.ok) throw new Error("x"); }
      const a = document.createElement("a"); a.href = URL.createObjectURL(await r.blob()); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) { window.open(url, "_blank", "noopener"); }
  }

  /* ---- speech (browser built-in, free) ---- */
  let speaking = false;
  function stopSpeak() { try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch (e) {} speaking = false; }
  function speak() {
    const it = curItem(); if (!it || !("speechSynthesis" in window)) return;
    if (speaking) { stopSpeak(); return; }
    const txt = L.paras(textOf(it, st.sel[0]), it.x, X).map((p) => p.html.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")).join(" ").slice(0, 3500);
    const u = new SpeechSynthesisUtterance(it.t + "। " + txt); u.lang = EN_MODE ? "en-US" : "bn-BD"; u.onend = u.onerror = () => { speaking = false; };
    speaking = true; window.speechSynthesis.speak(u);
  }

  /* a picture that fails to load: show the logo instead, so the page keeps its shape */
  root.addEventListener("error", (e) => {
    const im = e.target;
    if (!im || im.tagName !== "IMG" || im.getAttribute("src") === LOGO) return;
    if (im.closest(".ep-fig,.ep-q")) { im.src = LOGO; im.style.objectFit = "contain"; im.style.padding = "12px"; return; }
    if (im.classList.contains("cv")) im.remove();
  }, true);

  /* ---- events ---- */
  const toast = (msg) => { const t = document.createElement("div"); t.textContent = msg; t.setAttribute("role", "status"); t.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#14110d;color:#fff;padding:12px 20px;border-radius:999px;z-index:2200;font-weight:700"; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); };
  /* link to the NEWSPAPER (issue date + page + the story), not to the website article: opening it shows this page with the story selected */
  const shareUrl = () => { const it = curSel(), slug = it ? safeSlug(it.slug) : "", pg = st.sel ? st.sel[0] : st.page; return ORIGIN + "/epaper?d=" + st.ed.date + (pg ? "&p=" + (pg + 1) : "") + (slug ? "&s=" + slug : ""); };
  async function copyLink() {
    const url = shareUrl();
    try { await navigator.clipboard.writeText(url); toast("লিংক কপি হয়েছে"); } catch (e) { window.prompt("লিংক কপি করুন", url); }
  }
  async function share() {
    const it = curSel(), url = shareUrl(), title = it ? it.t : "ই-পেপার";
    try {   // the high-quality picture of the story (made in advance, see epaper-dl.js), with the newspaper link in the text
      const f = window.VOSB_DL && window.VOSB_DL.shareFile ? window.VOSB_DL.shareFile() : null;
      if (f && navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title, text: title + "\n" + url }); return; }
    } catch (e) { if (e && e.name === "AbortError") return; }
    try { if (navigator.share) { await navigator.share({ title, url }); return; } } catch (e) { return; }
    copyLink();
  }
  document.addEventListener("click", (e) => {
    const ad = e.target.closest("[data-adid]"); if (ad) { adPost("ad_click", ad.dataset.adid); return; }
    const t = e.target.closest("[data-act],[data-go],[data-pi],[data-ad],[data-sp]"); if (!t || !root.contains(t) && !t.closest("#ep-ov")) return;
    if (t.dataset.sp != null) return openHit(t.dataset.sd || "", Number(t.dataset.sp), Number(t.dataset.si));
    if (t.dataset.ad) return goDate(t.dataset.ad);
    if (t.dataset.act === "jump") { e.preventDefault(); return jumpTo(Number(t.dataset.to), Number(t.dataset.pi), Number(t.dataset.ii)); }
    if (t.dataset.go != null && t.dataset.go !== "") return show(Number(t.dataset.go), true);
    if (t.dataset.pi != null) return pick(Number(t.dataset.pi), Number(t.dataset.ii), t.classList.contains("cont"));
    switch (t.dataset.act) {
      case "fullstory": st.cv = false; paintClip(); { const c = document.getElementById("ep-clip"); if (c) c.scrollTop = 0; } return;
      case "pg-": return show(st.page - 1, true);
      case "pg+": return show(st.page + 1, true);
      case "day": { const d = t.dataset.d; const u = new URL(location.href); u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + (d ? "?d=" + encodeURIComponent(d) : "")); load(d || ""); window.scrollTo({ top: 0 }); return; }
      case "archive": return openArchive();
      case "search": return openSearch();
      case "mail": return toggleMail();
      case "img": return saveImage();
      case "dl": if (window.VOSB_DL) window.VOSB_DL.open(); return;
      case "eplang": return switchLang(EN_MODE ? "bn" : "en");
      case "dlstory": if (window.VOSB_DL) window.VOSB_DL.story(t.dataset.k === "pdf" ? "pdf" : "jpg"); return;
      case "share": return share();
      case "closeov": return closeOv();
      case "mon-": st.cal.m--; if (st.cal.m < 1) { st.cal.m = 12; st.cal.y--; } return drawCal();
      case "mon+": st.cal.m++; if (st.cal.m > 12) { st.cal.m = 1; st.cal.y++; } return drawCal();
      case "print": return printIssue();
      case "copy": return copyLink();
      case "fs-": st.fs = Math.max(0, st.fs - 1); return paintClip();
      case "fs+": st.fs = Math.min(3, st.fs + 1); return paintClip();
      case "listen": return speak();
      case "bigtext": { const c = document.getElementById("ep-clip"); if (c) { c.classList.toggle("bigon"); if (c.classList.contains("bigon")) { const b = c.querySelector(".ep-big"); if (b) b.scrollIntoView({ block: "start", behavior: "smooth" }); } } return; }
      case "closeclip": { const c = document.getElementById("ep-clip"); if (c) { if (c.classList.contains("full")) { c.classList.remove("full"); fitSnap(); } else c.classList.remove("open"); } return; }
      case "clipfull": { const c = document.getElementById("ep-clip"); if (c) { c.classList.add("full"); c.scrollTop = 0; fitSnap(); } return; }
      case "retry": return load(current || new URLSearchParams(location.search).get("d") || "");
      case "login": return login(current);
    }
  });
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "ep-sel") show(Number(e.target.value) || 0, true); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeOv(); const c = document.getElementById("ep-clip"); if (c) c.classList.remove("open"); return; }
    const t = e.target;
    if ((e.key === "Enter" || e.key === " ") && t && t.matches && t.matches(".ep-bk,.ep-q,.ep-th,.ep-jump")) { e.preventDefault(); if (t.dataset.act === "jump") jumpTo(Number(t.dataset.to), Number(t.dataset.pi), Number(t.dataset.ii)); else if (t.dataset.go != null && t.dataset.go !== "") show(Number(t.dataset.go), true); else pick(Number(t.dataset.pi), Number(t.dataset.ii)); return; }
    if (!st.ed || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowLeft") show(st.page - 1, true); else if (e.key === "ArrowRight") show(st.page + 1, true);
  });
  /* swipe sideways on the page (phones) to turn it */
  let tx0 = null, ty0 = 0;
  root.addEventListener("touchstart", (e) => { if (e.touches.length !== 1 || !e.target.closest(".ep-pgw")) { tx0 = null; return; } tx0 = e.touches[0].clientX; ty0 = e.touches[0].clientY; }, { passive: true });
  root.addEventListener("touchend", (e) => { if (tx0 == null || !st.ed) return; const t = e.changedTouches[0], dx = t.clientX - tx0, dy = t.clientY - ty0; tx0 = null; if (Math.abs(dx) > 70 && Math.abs(dy) < 45) show(st.page + (dx < 0 ? 1 : -1), false); }, { passive: true });
  const ovEl = document.createElement("div"); ovEl.id = "ep-ov"; ovEl.className = "ep-ov"; ovEl.setAttribute("role", "dialog"); ovEl.setAttribute("aria-modal", "true"); ovEl.setAttribute("aria-label", "আর্কাইভ"); ovEl.innerHTML = '<div class="ep-dlg"></div>';
  ovEl.addEventListener("click", (e) => { if (e.target === ovEl) closeOv(); });
  document.body.appendChild(ovEl);
  /* signed in / out: reload so the 30-day rule is applied for the new state */
  const hookAuth = () => { try { if (window.VOSB_AUTH && window.VOSB_AUTH.onChange) { let first = true; window.VOSB_AUTH.onChange(() => { if (first) { first = false; return; } st.list = null; st.mail = null; load(current || ""); }); return true; } } catch (e) {} return false; };
  if (!hookAuth()) { let n = 0; const iv = setInterval(() => { if (hookAuth() || ++n > 20) clearInterval(iv); }, 400); }

  /* if a page picture cannot be fetched, go back to the interactive pages (made on the device) */
  root.addEventListener("error", (e) => { const t = e.target; if (t && t.classList && t.classList.contains("ep-pimg") && !st.noImg && st.img) { st.noImg = true; load(current || ""); } }, true);

  /* one click: switch the e-paper (and the whole site) between Bangla and English, using the site's own language setting */
  function switchLang(to) {
    try { localStorage.setItem("vosb-lang", to); } catch (e) {}
    const u = new URL(location.href); u.searchParams.delete("lang"); history.replaceState(null, "", u.pathname + (u.search || ""));
    location.reload();
  }
  document.addEventListener("vosb:lang", (e) => { const to = e.detail === "en" ? "en" : "bn"; if (to !== LGQ) location.reload(); });
  window.VOSB_EP = { st, FILES, FP, EN: EN_MODE, loc, toast, show, snap: () => (st.ed && PAGES.length === st.ed.pages.length && !PAGES.some((h) => h.indexOf("ep-wait") >= 0) ? { s: layoutStamp(st.ed), k: contentKey(st.ed), p: PAGES, c: CONT } : null) };
  if (EN_MODE) I18.watch(document.body);   // the download module (js/epaper-dl.js) reads the open issue through this
  const q = new URLSearchParams(location.search), d0 = q.get("d");
  if (IS_PDF) document.body.classList.add("ep-pdfmode");
  load(isDate(d0) ? d0 : "");
})();
