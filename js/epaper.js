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
  const BN = "০১২৩৪৫৬৭৮৯";
  const bn = (v) => String(v).replace(/\d/g, (d) => BN[d]);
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

  const st = { ed: null, list: null, page: 0, sel: null, fs: 1, cal: null };
  let current = "";   // date being shown

  const skeleton = () => `<div class="ep-sk" aria-busy="true" aria-label="লোড হচ্ছে"><i class="h"></i><i></i><i class="m"></i><i></i><i class="m"></i><i></i></div>`;
  const stateBox = (h, p, btn) => `<div class="ep-state"><h2>${h}</h2><p>${p}</p>${btn || ""}</div>`;

  /* ---- layout of one page's stories ---- */
  function cellHtml(it, c, lv, pi, ii, issue) {
    const slug = safeSlug(it.slug), cover = safeImg(it.img);
    const img = lv === 1 ? `<img class="ep-img" src="${esc(cover || MOTIF)}" alt="" loading="${pi === 0 ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">` : (lv === 2 && cover ? `<img class="ep-img" src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : "");
    const desk = DESK[it.cat] || "ভিওএসবি ডেস্ক:";
    const k = KICK[it.cat] || "";
    const showEx = lv <= 3 && it.x;
    return `<article class="ep-cell lv${lv}${st.sel && st.sel[0] === pi && st.sel[1] === ii ? " sel" : ""}" style="--c:${c}" role="button" tabindex="0" data-pi="${pi}" data-ii="${ii}" aria-label="${esc(it.t)}">
      ${k ? `<div class="ep-k">${esc(k)}</div>` : ""}<h3>${esc(it.t)}</h3>${img}${showEx ? `<p class="ep-ex"><b>${esc(desk)}</b> ${esc(it.x)}</p>` : ""}
      <div class="ep-src">${esc(srcName(it.s))} <span>· ${esc(timeOf(it.at, issue))}</span></div></article>`;
  }
  function gridHtml(items, pi, issue, withIdx) {
    const out = [];
    const idxOf = (it) => items.indexOf(it);
    const rest = items.filter((it) => !it.q || pi !== 0).slice();
    const lead = rest.shift(), side = rest.shift();
    if (lead) out.push(cellHtml(lead, side ? 4 : 6, 1, pi, idxOf(lead), issue));
    if (side) out.push(cellHtml(side, 2, 2, pi, idxOf(side), issue));
    const pat = [[2, 2, 2, 3], [3, 3, 2, 2]];   // [cols..., lv-by-pattern]
    let k = 0;
    while (rest.length) {
      const three = k % 2 === 0, n = three ? 3 : 2, chunk = rest.splice(0, n);
      const span = 6 / chunk.length;
      chunk.forEach((it) => out.push(cellHtml(it, three ? (chunk.length === 3 ? 2 : span) : span, three && chunk.length === 3 ? 3 : 2, pi, idxOf(it), issue)));
      k++;
    }
    return out.join("");
  }
  const house = () => `<div class="ep-house"><a href="/list-your-company"><small>ভিওএসবি সেবা</small><b>আপনার কোম্পানি তালিকাভুক্ত করুন</b><span>ভিওএসবি কোম্পানি ডিরেক্টরি · voiceofstartup.bd/list-your-company</span></a><a href="/pr"><small>ভিওএসবি সেবা</small><b>আপনার স্টার্টআপের খবর পৌঁছে দিন হাজারো পাঠকের কাছে</b><span>পিআর ও প্রচার · voiceofstartup.bd/pr</span></a></div>`;

  function qrSvg() {
    try {
      if (typeof window.qrcode !== "function") return "";
      const q = window.qrcode(0, "M"); q.addData(ORIGIN + "/epaper"); q.make();
      const n = q.getModuleCount(); let r = "";
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) r += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
      return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" fill="#14110d" role="img" aria-label="ই-পেপারের QR কোড">${r}</svg>`;
    } catch (e) { return ""; }
  }

  function pageHtml(pg, pi, ed) {
    const issue = ed.date, items = pg.items || [], total = (ed.pages || []).length;
    let head;
    if (pi === 0) {
      const qs = items.map((it, i) => ({ it, i })).filter((o) => o.it.q).slice(0, 3);
      head = `<div class="ep-m-top"><div style="display:flex;align-items:flex-end;gap:1.2cqw"><div class="ep-qr">${qrSvg()}</div><div class="ep-m-price">মূল্য: বিনামূল্যে<span>স্ক্যান করে ডিজিটাল সংস্করণ</span></div></div>
        <div class="ep-m-tag">স্টার্টআপ ও ব্যবসার ডিজিটাল দৈনিক</div>
        <div class="ep-m-date"><div>${esc(WDAY[dparts(issue).dow])}</div><div>${esc(bn(dparts(issue).d) + " " + MONTHS[dparts(issue).m - 1] + ", " + bn(dparts(issue).y))}</div><div>${esc(banglaDate(issue))}</div><div>বর্ষ ০১ · সংখ্যা ${esc(bn(ed.issue_no || ""))}</div></div></div>
        <div class="ep-mast ep-latin">VOICE OF STARTUP BANGLADESH</div><div class="ep-flag"></div><div class="ep-dl ep-latin">${esc(longEn(issue))}</div>
        <div class="ep-contact"><span>www.voiceofstartup.bd</span><span>ফেসবুক: Voice of Startup Bangladesh</span><span>editor@voiceofstartup.bd</span></div>
        ${qs.length ? `<div class="ep-qs">${qs.map((o) => `<div class="ep-q${st.sel && st.sel[0] === 0 && st.sel[1] === o.i ? " sel" : ""}" role="button" tabindex="0" data-pi="0" data-ii="${o.i}"><h3>${esc(o.it.t)}</h3><div class="ep-src">${esc(srcName(o.it.s))} <span>· ${esc(timeOf(o.it.at, issue))}</span></div></div>`).join("")}</div>` : ""}`;
    } else {
      head = `<div class="ep-head"><div class="pn">পাতা-${esc(bn(pi + 1))}</div><div class="in"><div class="tt ep-latin">VOICE OF STARTUP BANGLADESH</div><div class="nm ep-serif">${esc(pg.name)}</div><div class="dd">${esc(longBn(issue))}</div></div></div>`;
    }
    let body = gridHtml(items, pi, issue);
    if (!items.filter((it) => pi !== 0 || !it.q).length) body = `<div class="ep-none" style="grid-column:1/-1">এই পাতায় আজ নতুন খবর নেই।</div>`;
    if (pi === 0 && total > 1) {
      body += `<div class="ep-idx"><h3>আজকের সংখ্যায়</h3><ol>${ed.pages.slice(1).map((p, j) => { const lead = (p.items || [])[0]; return lead ? `<li><button type="button" data-go="${j + 1}"><b>পৃষ্ঠা ${esc(bn(j + 2))} · ${esc(p.name)}</b><br>${esc(lead.t)}</button></li>` : ""; }).join("")}</ol></div>`;
    }
    if (pi === total - 1 && ed.editorial) {
      const E = ed.editorial, paras = String(E.body || "").split(/\n{2,}/).map((s) => s.trim()).filter(Boolean);
      body = `<div class="ep-edit"><div class="ep-k">সম্পাদকীয়</div><h3>${esc(E.title)}</h3>${paras.map((s) => `<p>${esc(s).replace(/\n/g, "<br>")}</p>`).join("")}<div class="by">${esc(E.author || "VOSB Team")}</div></div>` + body;
    }
    return `<section class="ep-page${pi === st.page ? " on" : ""}" data-p="${pi}" aria-label="${esc(pg.name)}">${head}<div class="ep-grid">${body}${house()}</div>
      <div class="ep-foot"><span>সম্পাদক: VOSB Team · editor@voiceofstartup.bd · ঢাকা, বাংলাদেশ · voiceofstartup.bd/epaper</span><span>পৃষ্ঠা ${esc(bn(pi + 1))} / ${esc(bn(total))}</span></div></section>`;
  }

  /* ---- clip panel ---- */
  const ICON = {
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg>',
    full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    listen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h4l5 4V6l-5 4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>',
  };
  function curItem() { const p = st.ed && st.ed.pages[st.sel ? st.sel[0] : st.page]; return p && p.items ? p.items[st.sel ? st.sel[1] : 0] : null; }
  const FS_B = [14, 16, 18, 20], FS_H = [22, 25, 28, 32];
  function clipHtml() {
    const ed = st.ed, it = st.sel ? ed.pages[st.sel[0]].items[st.sel[1]] : ((ed.pages[st.page] || {}).items || [])[0];
    const pgNo = (st.sel ? st.sel[0] : st.page) + 1;
    const slug = it ? safeSlug(it.slug) : "", link = slug ? ORIGIN + "/read/" + slug : ORIGIN + "/epaper?d=" + ed.date;
    const enc = encodeURIComponent(link), ttl = encodeURIComponent(it ? it.t : "ই-পেপার");
    const nextP = pgNo < ed.pages.length ? pgNo + 1 : 0;
    const cover = it ? safeImg(it.img) : "";
    return `<div class="ep-tools">${nextP ? `<button type="button" class="ep-jump" data-go="${nextP - 1}">পরের পাতা: ${esc(bn(nextP))} →</button>` : `<span class="ep-jump" style="border-color:#c9bea5;color:var(--mut)">শেষের পাতা</span>`}
      <div class="ep-ico"><button type="button" data-act="copy" aria-label="লিংক কপি">${ICON.link}</button><button type="button" data-act="print" aria-label="প্রিন্ট বা পিডিএফ">${ICON.print}</button><button type="button" data-act="full" aria-label="পূর্ণ পর্দা">${ICON.full}</button>
      <a href="https://www.facebook.com/sharer/sharer.php?u=${enc}" target="_blank" rel="noopener noreferrer" aria-label="ফেসবুকে শেয়ার"><span class="ep-dot" style="background:#1877f2">f</span></a>
      <a href="https://twitter.com/intent/tweet?url=${enc}&text=${ttl}" target="_blank" rel="noopener noreferrer" aria-label="এক্সে শেয়ার"><span class="ep-dot" style="background:#14110d;font-size:13px">X</span></a>
      <a href="https://wa.me/?text=${ttl}%20${enc}" target="_blank" rel="noopener noreferrer" aria-label="হোয়াটসঅ্যাপে শেয়ার"><span class="ep-dot" style="background:#25d366;font-size:13px">W</span></a></div></div>
    <div class="ep-card"><div class="row"><button type="button" class="ep-sm" data-act="fs-" aria-label="লেখা ছোট করুন">অ-</button><button type="button" class="ep-sm" data-act="fs+" aria-label="লেখা বড় করুন" style="font-size:1.15rem">অ+</button>
      ${"speechSynthesis" in window ? `<button type="button" class="ep-sm" data-act="listen" style="display:inline-flex;align-items:center;gap:6px">${ICON.listen} শুনুন</button>` : ""}<span style="flex:1"></span><span style="font-size:.8rem;color:var(--mut)">ঢাকা সংস্করণ · পৃষ্ঠা ${esc(bn(pgNo))}</span></div>
      ${it ? `<div class="ep-clipbox"><div class="k">${esc(KICK[it.cat] || "খবর")}</div><h2 style="font-size:${FS_H[st.fs]}px">${esc(it.t)}</h2>${cover ? `<img src="${esc(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
      <p style="font-size:${FS_B[st.fs]}px">${esc(it.x)}</p>
      <div class="meta"><b>সূত্র: ${esc(srcName(it.s))}</b><span>· ${esc(timeOf(it.at, ed.date))}</span><span class="v">যাচাইকৃত সূত্র</span></div>
      ${slug ? `<a class="ep-read" href="/read/${esc(slug)}">পূর্ণ খবর পড়ুন →</a>` : ""}</div>` : `<div class="ep-clipbox"><p>এই পাতার কোনো খবরে ট্যাপ করুন।</p></div>`}</div>
    <div class="ep-note"><small>ই-পেপার</small><b>প্রতিদিন সকালে নতুন সংখ্যা</b><span>৩০ দিনের সংখ্যা সবার জন্য খোলা। পুরোনো সব সংখ্যা পড়তে বিনামূল্যে সদস্য হোন।</span></div>`;
  }
  function paintClip() { const c = document.getElementById("ep-clip"); if (c && st.ed) { c.innerHTML = `<button type="button" class="ep-x" data-act="closeclip" aria-label="বন্ধ করুন">✕</button>` + clipHtml(); } }

  /* ---- main paint ---- */
  function paint() {
    const ed = st.ed;
    const prev = ed.prev, next = ed.next, np = ed.pages.length;
    root.innerHTML = `<div class="ep-bar" role="toolbar" aria-label="ই-পেপার">
        <button type="button" class="ep-b" data-act="day" data-d="${esc(prev || "")}" ${prev ? "" : "disabled"} aria-label="আগের সংখ্যা">‹ আগের দিন</button>
        <span class="ep-date">${esc(longBn(ed.date))}</span>
        <button type="button" class="ep-b" data-act="day" data-d="${esc(next || "")}" ${next ? "" : "disabled"} aria-label="পরের সংখ্যা">পরের দিন ›</button>
        <button type="button" class="ep-b o" data-act="archive">📅 আর্কাইভ</button>
        <button type="button" class="ep-b ln" data-act="print">প্রিন্ট / পিডিএফ</button></div>
      <div class="ep-wrap">
        <nav class="ep-rail" aria-label="সকল পাতা"><h2>সকল পাতা</h2>${ed.pages.map((p, i) => `<button type="button" class="ep-th${i === st.page ? " on" : ""}" data-go="${i}" aria-label="পৃষ্ঠা ${esc(bn(i + 1))}: ${esc(p.name)}"><span class="ti"><i>${esc(bn(i + 1))}</i>${esc(p.name)}<small>${esc(bn((p.items || []).length))}টি খবর</small></span></button>`).join("")}</nav>
        <div class="ep-stage"><button type="button" class="ep-arrow l" data-act="pg-" aria-label="আগের পাতা" ${st.page === 0 ? "disabled" : ""}>‹</button><button type="button" class="ep-arrow r" data-act="pg+" aria-label="পরের পাতা" ${st.page >= np - 1 ? "disabled" : ""}>›</button>
          <div class="ep-sheet" id="ep-sheet" aria-live="polite">${ed.pages.map((p, i) => pageHtml(p, i, ed)).join("")}</div></div>
        <aside class="ep-clip" id="ep-clip" aria-label="নির্বাচিত খবর"></aside></div>`;
    paintClip();
  }
  function show(pi, scroll) {
    st.page = Math.max(0, Math.min(st.ed.pages.length - 1, pi)); st.sel = null;
    root.querySelectorAll(".ep-page").forEach((e) => e.classList.toggle("on", Number(e.dataset.p) === st.page));
    root.querySelectorAll(".ep-th").forEach((e, i) => e.classList.toggle("on", i === st.page));
    root.querySelectorAll(".ep-cell.sel,.ep-q.sel").forEach((e) => e.classList.remove("sel"));
    const l = root.querySelector(".ep-arrow.l"), r = root.querySelector(".ep-arrow.r");
    if (l) l.disabled = st.page === 0; if (r) r.disabled = st.page >= st.ed.pages.length - 1;
    paintClip(); urlSync();
    if (scroll) { const s = document.getElementById("ep-sheet"); if (s) { const y = s.getBoundingClientRect().top + window.scrollY - 70; if (window.scrollY > y) window.scrollTo({ top: y, behavior: "smooth" }); } }
  }
  function pick(pi, ii) {
    st.sel = [pi, ii];
    root.querySelectorAll(".ep-cell.sel,.ep-q.sel").forEach((e) => e.classList.remove("sel"));
    const el = root.querySelector(`.ep-page[data-p="${pi}"] [data-pi="${pi}"][data-ii="${ii}"]`); if (el) el.classList.add("sel");
    paintClip();
    if (window.matchMedia("(max-width:900px)").matches) { const c = document.getElementById("ep-clip"); if (c) { c.classList.add("open"); c.scrollTop = 0; const x = c.querySelector(".ep-x"); if (x) x.focus(); } }
  }
  function urlSync() { try { const u = new URL(location.href); u.searchParams.set("d", st.ed.date); st.page ? u.searchParams.set("p", String(st.page + 1)) : u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + u.search); } catch (e) {} }

  /* ---- loading ---- */
  async function load(d) {
    root.innerHTML = skeleton();
    stopSpeak();
    try {
      const ed = await rpc("epaper_get", d ? { p_date: d } : {});
      if (!ed || ed.none) {
        root.innerHTML = stateBox("আজকের ই-পেপার এখনো প্রস্তুত হয়নি", "প্রতিদিন সকালে নতুন সংখ্যা প্রকাশ হয়। একটু পরে আবার দেখুন, অথবা আগের সংখ্যা পড়ুন।", `<button type="button" class="ep-b o" data-act="archive">📅 আর্কাইভ দেখুন</button>`);
        return;
      }
      if (ed.locked) {
        root.innerHTML = stateBox("এটি ৩০ দিনের পুরোনো সংখ্যা", `${esc(longBn(ed.date))}-এর সংখ্যাটি সদস্যদের জন্য। বিনামূল্যে সাইন-আপ বা লগইন করে পড়ুন।`,
          `<button type="button" class="ep-b o" data-act="login">লগইন / সাইন-আপ</button> <button type="button" class="ep-b ln" data-act="day" data-d="">আজকের সংখ্যা</button>`);
        current = ed.date; return;
      }
      st.ed = ed; current = ed.date;
      const want = Number(new URLSearchParams(location.search).get("p")) || 1;
      st.page = Math.min(Math.max(want - 1, 0), ed.pages.length - 1); st.sel = null;
      document.title = "ই-পেপার · " + longBn(ed.date) + " | Voice of Startup Bangladesh";
      paint(); urlSync();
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
      <div class="ep-cal">${["র", "সো", "ম", "বু", "বৃ", "শু", "শ"].map((w) => `<span class="w">${w}</span>`).join("")}${cells}</div>`;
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

  /* ---- speech (browser built-in, free) ---- */
  let speaking = false;
  function stopSpeak() { try { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); } catch (e) {} speaking = false; }
  function speak() {
    const it = curItem(); if (!it || !("speechSynthesis" in window)) return;
    if (speaking) { stopSpeak(); return; }
    const u = new SpeechSynthesisUtterance(it.t + "। " + (it.x || "")); u.lang = "bn-BD"; u.onend = u.onerror = () => { speaking = false; };
    speaking = true; window.speechSynthesis.speak(u);
  }

  /* a cover picture that fails to load: lead pictures fall back to the drawn motif, others are removed */
  root.addEventListener("error", (e) => {
    const im = e.target;
    if (!im || im.tagName !== "IMG" || !im.classList.contains("ep-img") && !im.closest(".ep-clipbox")) return;
    if (im.classList.contains("ep-img") && im.closest(".lv1") && im.src !== MOTIF) { im.src = MOTIF; return; }
    im.remove();
  }, true);

  /* ---- events ---- */
  const toast = (msg) => { const t = document.createElement("div"); t.textContent = msg; t.setAttribute("role", "status"); t.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#14110d;color:#fff;padding:12px 20px;border-radius:999px;z-index:120;font-weight:700"; document.body.appendChild(t); setTimeout(() => t.remove(), 2200); };
  async function copyLink() {
    const url = ORIGIN + "/epaper?d=" + st.ed.date + (st.page ? "&p=" + (st.page + 1) : "");
    try { await navigator.clipboard.writeText(url); toast("লিংক কপি হয়েছে"); } catch (e) { window.prompt("লিংক কপি করুন", url); }
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act],[data-go],[data-pi],[data-ad]"); if (!t || !root.contains(t) && !t.closest("#ep-ov")) return;
    if (t.dataset.ad) return goDate(t.dataset.ad);
    if (t.dataset.go != null && t.dataset.go !== "") return show(Number(t.dataset.go), true);
    if (t.dataset.pi != null) return pick(Number(t.dataset.pi), Number(t.dataset.ii));
    switch (t.dataset.act) {
      case "pg-": return show(st.page - 1, true);
      case "pg+": return show(st.page + 1, true);
      case "day": { const d = t.dataset.d; const u = new URL(location.href); u.searchParams.delete("p"); history.replaceState(null, "", u.pathname + (d ? "?d=" + encodeURIComponent(d) : "")); load(d || ""); window.scrollTo({ top: 0 }); return; }
      case "archive": return openArchive();
      case "closeov": return closeOv();
      case "mon-": st.cal.m--; if (st.cal.m < 1) { st.cal.m = 12; st.cal.y--; } return drawCal();
      case "mon+": st.cal.m++; if (st.cal.m > 12) { st.cal.m = 1; st.cal.y++; } return drawCal();
      case "print": return window.print();
      case "copy": return copyLink();
      case "full": { const s = document.getElementById("ep-sheet"); try { if (document.fullscreenElement) document.exitFullscreen(); else if (s && s.requestFullscreen) s.requestFullscreen(); } catch (x) {} return; }
      case "fs-": st.fs = Math.max(0, st.fs - 1); return paintClip();
      case "fs+": st.fs = Math.min(3, st.fs + 1); return paintClip();
      case "listen": return speak();
      case "closeclip": { const c = document.getElementById("ep-clip"); if (c) c.classList.remove("open"); return; }
      case "retry": return load(current || new URLSearchParams(location.search).get("d") || "");
      case "login": return login(current);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { closeOv(); const c = document.getElementById("ep-clip"); if (c) c.classList.remove("open"); return; }
    const t = e.target;
    if ((e.key === "Enter" || e.key === " ") && t && t.matches && t.matches(".ep-cell,.ep-q")) { e.preventDefault(); pick(Number(t.dataset.pi), Number(t.dataset.ii)); return; }
    if (!st.ed || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowLeft") show(st.page - 1, true); else if (e.key === "ArrowRight") show(st.page + 1, true);
  });
  const ovEl = document.createElement("div"); ovEl.id = "ep-ov"; ovEl.className = "ep-ov"; ovEl.setAttribute("role", "dialog"); ovEl.setAttribute("aria-modal", "true"); ovEl.setAttribute("aria-label", "আর্কাইভ"); ovEl.innerHTML = '<div class="ep-dlg"></div>';
  ovEl.addEventListener("click", (e) => { if (e.target === ovEl) closeOv(); });
  document.body.appendChild(ovEl);
  /* signed in / out: reload so the 30-day rule is applied for the new state */
  const hookAuth = () => { try { if (window.VOSB_AUTH && window.VOSB_AUTH.onChange) { let first = true; window.VOSB_AUTH.onChange(() => { if (first) { first = false; return; } st.list = null; load(current || ""); }); return true; } } catch (e) {} return false; };
  if (!hookAuth()) { let n = 0; const iv = setInterval(() => { if (hookAuth() || ++n > 20) clearInterval(iv); }, 400); }

  const q = new URLSearchParams(location.search), d0 = q.get("d");
  load(isDate(d0) ? d0 : "");
})();
