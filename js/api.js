/* Voice of Startup Bangladesh — public data layer.
   Plain fetch against the Supabase REST API with the public "anon" key. Row Level
   Security in the database guarantees visitors can only ever read LIVE posts
   (published + publish time passed) and can only add +1 to view/share counters. */
(function () {
  const C = window.VOSB || {};
  const S = C.supabase || {};
  const MD = window.VOSB_MD;
  const configured = !!(S.url && S.anonKey);
  const base = configured ? S.url.replace(/\/+$/, "") : "";

  const headers = (extra) => Object.assign({ apikey: S.anonKey, Authorization: "Bearer " + S.anonKey }, extra || {});
  const rest = (path, init) => fetch(base + "/rest/v1/" + path, Object.assign({ headers: headers() }, init || {}));

  const LIST_COLS = "id,slug,category,publish_at,updated_at,featured,views,title_bn,title_en,excerpt_bn,excerpt_en,source,source_url,author,image_url,image_alt,image_alt_bn,image_alt_en,auto_translated_bn,auto_translated_en";

  /* DB row -> object the site renders */
  function normalize(r) {
    const bodyBn = r.body_bn || "";
    const bodyEn = r.body_en || "";
    const titleBn = r.title_bn || r.title_en || "";
    const titleEn = r.title_en || r.title_bn || "";
    const exBn = r.excerpt_bn || (MD ? MD.excerptFrom(bodyBn || bodyEn) : "");
    const exEn = r.excerpt_en || (MD ? MD.excerptFrom(bodyEn || bodyBn) : "");
    return {
      id: r.slug,
      uuid: r.id,
      slug: r.slug,
      cat: r.category,
      date: r.publish_at,
      updated: r.updated_at,
      featured: !!r.featured,
      source: r.source || "VOSB",
      sourceUrl: r.source_url || "",
      author: r.author || "VOSB Desk",
      image: r.image_url || "",
      imageAlt: { bn: r.image_alt_bn || (/[ঀ-৿]/.test(r.image_alt || "") ? r.image_alt : "") || "", en: r.image_alt_en || (r.image_alt && !/[ঀ-৿]/.test(r.image_alt) ? r.image_alt : "") || "" },
      title: { bn: titleBn, en: titleEn },
      excerpt: { bn: exBn || exEn, en: exEn || exBn },
      bodyMd: { bn: bodyBn || bodyEn, en: bodyEn || bodyBn },
      views: r.views,
      shares: r.shares,
      autoBn: !!r.auto_translated_bn,
      autoEn: !!r.auto_translated_en,
    };
  }

  /* ---------- speed: start the main requests at once, and keep the last lists in this browser ----------
     api.js is read before main.js, so the news list (and on the home page the topic lists) start downloading while main.js is still
     being fetched and read, not after it. The last answers are also kept in this browser (localStorage) so the next page opens at once
     with them; the fresh answer replaces them a moment later (main.js redraws only if something changed). Nothing is shown that the
     database has not already shown to every visitor: the same public, live stories. */
  const LIST_CACHE = "vosb-list-v1", CATX_CACHE = "vosb-catx-v1", CACHE_MAX_AGE = 6 * 3600 * 1000;
  let earlyList = null;
  const earlyCats = {};
  const catxKept = {};   // topic lists answered in this page (all written together, so parallel answers do not overwrite each other)
  const lsRead = (k) => { try { const c = JSON.parse(localStorage.getItem(k) || "null"); return c && typeof c === "object" ? c : null; } catch (e) { return null; } };
  const lsWrite = (k, v) => { setTimeout(() => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked: just skip the cache */ } }, 400); };
  { const c0 = lsRead(CATX_CACHE); if (c0 && c0.c && typeof c0.c === "object") Object.keys(c0.c).forEach((k) => { if (/^[a-z0-9_-]+$/.test(k)) catxKept[k] = c0.c[k]; }); }
  const fresh = (t) => typeof t === "number" && Date.now() - t >= 0 && Date.now() - t < CACHE_MAX_AGE;

  async function fetchPosts(limit) {
    const res = await rest(`posts?select=${LIST_COLS}&order=publish_at.desc&limit=${limit || 200}`, { priority: "high" });
    if (!res.ok) throw new Error("posts " + res.status);
    const rows = await res.json();
    if (!limit) lsWrite(LIST_CACHE, { t: Date.now(), rows });
    return rows.map(normalize);
  }

  async function listPosts(limit) {
    if (!configured) return [];
    if (!limit && earlyList) { const p = earlyList; earlyList = null; return p; }
    return fetchPosts(limit);
  }

  /* the list kept from the last visit (null when there is none or it is older than 6 hours) */
  function cachedPosts() {
    const c = lsRead(LIST_CACHE);
    return c && fresh(c.t) && Array.isArray(c.rows) && c.rows.length ? c.rows.map(normalize) : null;
  }

  /* true when two lists show the same stories with the same text and pictures, so the page need not be drawn again */
  function sameList(a, b) {
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      const x = a[i], y = b[i];
      if (x.slug !== y.slug || x.updated !== y.updated || x.cat !== y.cat || x.featured !== y.featured || x.image !== y.image || x.title.bn !== y.title.bn || x.title.en !== y.title.en) return false;
    }
    return true;
  }

  /* older stories: the list above loads only the newest 200; this fetches the next older batch (used by "Read more" on the news page) */
  async function listOlder(beforeIso, limit) {
    if (!configured || !beforeIso) return [];
    const res = await rest(`posts?select=${LIST_COLS}&publish_at=lt.${encodeURIComponent(beforeIso)}&order=publish_at.desc&limit=${Math.min(limit || 60, 100)}`);
    if (!res.ok) throw new Error("posts " + res.status);
    return (await res.json()).map(normalize);
  }

  /* the newest stories of ONE topic (home page sections: a topic whose stories are older than the newest 200 still gets its full set of cards) */
  async function fetchByCat(cat, limit) {
    const res = await rest(`posts?select=${LIST_COLS}&category=eq.${encodeURIComponent(cat)}&order=publish_at.desc&limit=${limit}`);
    if (!res.ok) throw new Error("posts " + res.status);
    const rows = await res.json(), out = rows.map(normalize);
    Object.defineProperty(out, "raw", { value: rows });   // kept for the cache, written only when the page really used this list
    return out;
  }
  function rememberCat(cat, out) {
    if (!out || !out.raw) return;
    catxKept[cat] = { t: Date.now(), rows: out.raw };
    Object.keys(catxKept).forEach((k) => { if (!fresh(catxKept[k] && catxKept[k].t)) delete catxKept[k]; });
    lsWrite(CATX_CACHE, { c: catxKept });
  }
  async function listByCat(cat, limit) {
    if (!configured || !/^[a-z0-9_-]+$/.test(cat || "")) return [];
    const lim = Math.min(limit || 8, 24), key = cat + ":" + lim;
    let p;
    if (earlyCats[key]) { p = earlyCats[key]; delete earlyCats[key]; } else p = fetchByCat(cat, lim);
    if (lim === 8) p.then((out) => rememberCat(cat, out), () => {});
    return p;
  }
  /* topic lists kept from the last visit: { topicId: [stories] } (only those younger than 6 hours) */
  function cachedCats() {
    const c = lsRead(CATX_CACHE), out = {};
    if (c && c.c && typeof c.c === "object") Object.keys(c.c).forEach((k) => { const e = c.c[k]; if (/^[a-z0-9_-]+$/.test(k) && e && fresh(e.t) && Array.isArray(e.rows) && e.rows.length) out[k] = e.rows.map(normalize); });
    return out;
  }

  /* server-side search - only used once the site has more stories than the list loads up front */
  async function searchPosts(q) {
    if (!configured) return [];
    const t = String(q || "").replace(/[^\p{L}\p{N} ]/gu, " ").trim().slice(0, 60);
    if (t.length < 2) return [];
    const pat = encodeURIComponent("*" + t + "*");
    const res = await rest(`posts?select=${LIST_COLS}&or=(title_bn.ilike.${pat},title_en.ilike.${pat},excerpt_bn.ilike.${pat},excerpt_en.ilike.${pat})&order=publish_at.desc&limit=60`);
    if (!res.ok) throw new Error("search " + res.status);
    return (await res.json()).map(normalize);
  }

  async function getPost(slug) {
    if (!configured || !/^[a-z0-9-]+$/.test(slug || "")) return null;
    const res = await rest(`posts?select=*&slug=eq.${encodeURIComponent(slug)}&limit=1`);
    if (!res.ok) throw new Error("post " + res.status);
    const rows = await res.json();
    return rows.length ? normalize(rows[0]) : null;
  }

  function rpc(fn, body) {
    if (!configured) return Promise.resolve();
    return fetch(`${base}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  }

  /* Who is looking: "human" (a normal reader), "owner" (a browser signed in to the admin panel) or "bot"
     (automation, crawlers, link-preview fetchers). Every one of them is counted; the admin panel shows the split.
     Only local previews (localhost) are not sent. */
  const BOT_RE = /bot|crawl|spider|headless|lighthouse|preview|facebookexternalhit|slurp/i;
  function visitKind() {
    try {
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !window.VOSB_FORCE_TRACK) return "";
      if (navigator.webdriver || BOT_RE.test(navigator.userAgent || "")) return "bot";
      try { if (localStorage.getItem("vosb-admin-auth")) return "owner"; } catch (e) {}
    } catch (e) {}
    return "human";
  }

  /* Count one view per browser per article per 6 hours (everyone is counted, labelled by kind). */
  function trackView(slug) {
    const kind = visitKind();
    if (!kind) return Promise.resolve();
    try {
      let seen = {};
      try { seen = JSON.parse(localStorage.getItem("vosb-seen") || "{}"); } catch (e) {}
      const now = Date.now();
      if (seen[slug] && now - seen[slug] < 6 * 3600 * 1000) return Promise.resolve();
      seen[slug] = now;
      for (const k of Object.keys(seen)) if (now - seen[k] > 48 * 3600 * 1000) delete seen[k];
      try { localStorage.setItem("vosb-seen", JSON.stringify(seen)); } catch (e) {}
    } catch (e) {}
    return rpc("increment_view_k", { p_slug: slug, p_kind: kind });
  }

  function trackShare(slug) { return rpc("increment_share", { p_slug: slug }); }

  /* ---------- site-wide visitor analytics (anonymous) ----------
     A random id kept in this browser tells us "unique visitors"; no name, email or IP is stored. */
  const rid = () => {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    return "v" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);
  };
  function skipTracking() {
    const isBot = navigator.webdriver || /bot|crawl|spider|headless|lighthouse|preview|facebookexternalhit|slurp/i.test(navigator.userAgent || "");
    const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    let isAdmin = false;
    try { isAdmin = !!localStorage.getItem("vosb-admin-auth"); } catch (e) {}
    /* "?track=1" (kept for this tab) lets the owner test counting from a signed-in browser */
    let force = !!window.VOSB_FORCE_TRACK;
    try { if (/[?&]track=1\b/.test(location.search)) sessionStorage.setItem("vosb-track", "1"); if (sessionStorage.getItem("vosb-track") === "1") force = true; } catch (e) {}
    return !force && (isBot || isLocal || isAdmin);
  }
  function trackVisit(lang) {
    try {
      const kind = visitKind();
      if (!configured || !kind) return Promise.resolve();
      let visitor = "", isNew = false;
      try { visitor = localStorage.getItem("vosb-vid") || ""; if (!visitor) { visitor = rid(); isNew = true; localStorage.setItem("vosb-vid", visitor); } } catch (e) { visitor = rid(); }
      let sid = "", first = false;
      try { sid = sessionStorage.getItem("vosb-sid") || ""; if (!sid) { sid = rid(); first = true; sessionStorage.setItem("vosb-sid", sid); } } catch (e) { sid = rid(); first = true; }
      let ref = "";
      if (first && document.referrer) {
        try { const h = new URL(document.referrer).hostname.replace(/^www\./, "").toLowerCase(); if (h && h !== location.hostname.replace(/^www\./, "")) ref = h; } catch (e) {}
      }
      const ua = navigator.userAgent || "";
      const device = /iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? "tablet" : /Mobi|iPhone|iPod|Android/i.test(ua) ? "mobile" : "desktop";
      const path = location.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "") || "/";
      return rpc("track_visit_k", { p_path: path, p_visitor: visitor, p_session: sid, p_referrer: ref, p_device: device, p_lang: lang === "en" ? "en" : "bn", p_new: isNew, p_kind: kind });
    } catch (e) { return Promise.resolve(); }
  }

  /* ---------- app installs (Install App button / home-screen app) ----------
     events: "tap" (Install button pressed), "installed" (browser confirmed the install), "launch" (opened as an installed app). */
  function trackApp(event) {
    try {
      const kind = visitKind();
      if (!configured || !kind) return Promise.resolve();
      let visitor = "";
      try { visitor = localStorage.getItem("vosb-vid") || ""; if (!visitor) { visitor = rid(); localStorage.setItem("vosb-vid", visitor); } } catch (e) { visitor = rid(); }
      if (event === "launch") {
        try { const t = Number(localStorage.getItem("vosb-app-launch") || 0); if (Date.now() - t < 12 * 3600 * 1000) return Promise.resolve(); localStorage.setItem("vosb-app-launch", String(Date.now())); } catch (e) {}
      }
      const ua = navigator.userAgent || "";
      const platform = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ? "ios" : /Android/i.test(ua) ? "android" : /Windows/i.test(ua) ? "windows" : /Mac/i.test(ua) ? "mac" : /Linux|CrOS/i.test(ua) ? "linux" : "other";
      const device = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? "tablet" : /Mobi|iPhone|iPod|Android/i.test(ua) ? "mobile" : "desktop";
      return rpc("track_app_event", { p_event: event, p_visitor: visitor, p_platform: platform, p_device: device, p_kind: kind });
    } catch (e) { return Promise.resolve(); }
  }

  /* ---------- ads ---------- */
  const ADS_CACHE = "vosb-ads-cache";
  function cachedAds() { try { const c = JSON.parse(sessionStorage.getItem(ADS_CACHE) || "null"); return c && Array.isArray(c.a) ? c.a : []; } catch (e) { return []; } }
  async function listAds() {
    if (!configured) return [];
    const res = await rest("ads?select=id,placement,kind,image_url,link_url,headline,body,cta,lang,category,priority,freq_hours,start_at,end_at&order=priority.desc&limit=100");
    if (!res.ok) throw new Error("ads " + res.status);
    const rows = await res.json();
    try { sessionStorage.setItem(ADS_CACHE, JSON.stringify({ t: Date.now(), a: rows })); } catch (e) {}
    return rows;
  }
  const adImpression = (id) => (skipTracking() ? Promise.resolve() : rpc("ad_impression", { p_id: id }));
  const adClick = (id) => (skipTracking() ? Promise.resolve() : rpc("ad_click", { p_id: id }));

  /* ---------- newsletter ---------- */
  async function subscribe(email, lang, source) {
    if (!configured) throw new Error("not configured");
    const res = await fetch(`${base}/rest/v1/rpc/subscribe_newsletter`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ p_email: email, p_lang: lang === "en" ? "en" : "bn", p_source: source || "home" }),
    });
    if (!res.ok) throw new Error("subscribe " + res.status);
    return res.json();   // "ok" | "invalid" | "busy"
  }
  async function unsubscribe(token) {
    if (!configured) throw new Error("not configured");
    const res = await fetch(`${base}/rest/v1/rpc/unsubscribe_newsletter`, {
      method: "POST",
      headers: headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ p_token: token }),
    });
    if (!res.ok) throw new Error("unsubscribe " + res.status);
    return res.json();
  }

  /* kick-off (see "speed" above): the news list on every page, the topic lists on the home page, the topic's own list on a topic page */
  if (configured) {
    try {
      earlyList = fetchPosts(); earlyList.catch(() => {});
      const cats = C.categories || [], path = location.pathname.replace(/\/+$/, "").replace(/\.html$/, "") || "/";
      const start = (id, n) => { const p = fetchByCat(id, n); p.catch(() => {}); earlyCats[id + ":" + n] = p; };
      if (path === "/" || path === "/index") {
        const known = Object.keys(catxKept).filter((id) => fresh(catxKept[id] && catxKept[id].t) && cats.some((c) => c.id === id));
        (known.length ? known : cats.map((c) => c.id)).forEach((id) => start(id, 8));   // first visit: all topics; later: only the topics that needed their own list last time
      } else {
        const c = cats.find((x) => "/" + x.slug === path);
        if (c) start(c.id, 24);
      }
    } catch (e) { /* never block the page */ }
  }

  window.VOSB_API = { configured, normalize, listPosts, cachedPosts, sameList, listOlder, listByCat, cachedCats, searchPosts, getPost, trackView, trackShare, trackVisit, trackApp, listAds, cachedAds, adImpression, adClick, subscribe, unsubscribe };
})();
