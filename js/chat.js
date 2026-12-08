/* Voice of Startup Bangladesh — company messaging (chat between a signed-in visitor and a company owner).
   Loaded on demand by js/companies.js (the "Message" button on a company page) and js/account.js (the "Messages" tab).
     window.VOSB_CHAT.openCompany(company)      -> opens the chat window with that company's owner
     window.VOSB_CHAT.openThread(threadId)      -> opens one existing conversation in a window
     window.VOSB_CHAT.inbox(el, {thread, onUnread})  -> full inbox (list + conversation) inside an element
   Security: this file is only the screen. Who may read or write a conversation is decided by the database (chat_* functions, row-level
   security, private storage bucket "company-chat"). Every piece of text is escaped before it is shown; links are limited to http(s). */
(function () {
  "use strict";
  if (window.VOSB_CHAT) return;
  const U = () => window.VOSB_UI;
  const A = () => window.VOSB_AUTH;
  const T = (bn, en) => U().T(bn, en);
  const esc = (s) => U().esc(s == null ? "" : s);
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const VER = "20261208a";
  const BUCKET = "company-chat";
  const MAX_FILE = 5 * 1024 * 1024;
  const EXT_MIME = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf", txt: "text/plain", csv: "text/csv",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };
  const ACCEPT = ".jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,image/jpeg,image/png,image/webp";

  if (!document.getElementById("chat-css")) { const l = document.createElement("link"); l.id = "chat-css"; l.rel = "stylesheet"; l.href = "/css/chat.css?v=" + VER; document.head.appendChild(l); }

  const ERR = [
    [/Too many new conversations/i, "আজ অনেকগুলো নতুন কথোপকথন শুরু করেছেন — আগেরগুলো চালিয়ে যান।", "You started many new conversations today — please continue the ones you have."],
    [/Too many messages in this conversation/i, "আজকের জন্য এই কথোপকথনে বার্তার সীমা শেষ — কাল আবার লিখুন।", "Daily message limit for this conversation reached — please continue tomorrow."],
    [/Too many|too fast/i, "অনেক দ্রুত পাঠানো হচ্ছে। কয়েক মিনিট পর আবার চেষ্টা করুন।", "You are sending too fast. Please try again in a few minutes."],
    [/closed by VOSB/i, "VOSB এই কথোপকথন বন্ধ করেছে।", "This conversation was closed by VOSB."],
    [/closed by the company/i, "কোম্পানি এই কথোপকথন বন্ধ করেছে।", "This conversation was closed by the company."],
    [/own company/i, "নিজের কোম্পানিকে বার্তা পাঠানো যায় না।", "You cannot message your own company."],
    [/cannot receive messages/i, "এই কোম্পানি এখনো বার্তা নিতে পারছে না।", "This company cannot receive messages yet."],
    [/not available/i, "এই কোম্পানি এখন পাওয়া যাচ্ছে না।", "This company is not available right now."],
    [/Write a message/i, "বার্তা লিখুন বা ফাইল যুক্ত করুন।", "Write a message or attach a file."],
    [/too big/i, "ফাইলটি বড় (সর্বোচ্চ ৫ MB)।", "That file is too big (max 5 MB)."],
    [/already sent|duplicate key/i, "এই ফাইলটি আগেই পাঠানো হয়েছে।", "This file was already sent."],
    [/not uploaded|Invalid attachment/i, "ফাইল আপলোড হয়নি — আবার চেষ্টা করুন।", "The file did not upload — please try again."],
    [/suspended/i, "আপনার অ্যাকাউন্ট স্থগিত আছে। VOSB-এর সাথে যোগাযোগ করুন।", "Your account is suspended. Please contact VOSB."],
    [/Please sign in|JWT|expired|not authenticated/i, "সেশন শেষ — আবার লগইন করুন।", "Your session has expired — please log in again."],
    [/Not allowed/i, "এই কাজের অনুমতি নেই।", "You are not allowed to do this."],
    [/not found/i, "কথোপকথনটি পাওয়া যায়নি।", "Conversation not found."],
    [/Failed to fetch|NetworkError|network/i, "ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।", "Please check your internet connection and try again."],
  ];
  function friendly(e) {
    const m = String((e && (e.message || e.error_description)) || e || "");
    for (const [re, bn, en] of ERR) if (re.test(m)) return T(bn, en);
    return /^[\x20-\x7E—–’‘“”…]+$/.test(m) && m.length < 140 ? m : T("কিছু একটা ভুল হয়েছে। আবার চেষ্টা করুন।", "Something went wrong. Please try again.");
  }
  const toast = (m, k) => { try { A().toast(m, k); } catch (e) { /* no toast available */ } };
  async function rpc(name, args) { const r = await A().rpc(name, args || {}); if (r && r.error) throw r.error; return r ? r.data : null; }

  /* ---------- small helpers ---------- */
  const TZ = "Asia/Dhaka";
  const dayKey = (iso) => { try { return new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ }); } catch (e) { return ""; } };
  const timeOf = (iso) => { try { return U().bnDigits(new Date(iso).toLocaleTimeString(U().lang === "bn" ? "bn-BD" : "en-GB", { hour: "numeric", minute: "2-digit", timeZone: TZ })); } catch (e) { return ""; } };
  function dayLabel(iso) {
    const k = dayKey(iso), today = dayKey(new Date().toISOString()), yest = dayKey(new Date(Date.now() - 864e5).toISOString());
    if (k === today) return T("আজ", "Today"); if (k === yest) return T("গতকাল", "Yesterday");
    try { return U().bnDigits(new Date(iso).toLocaleDateString(U().lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ })); } catch (e) { return ""; }
  }
  function ago(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return T("এইমাত্র", "now");
    if (dayKey(iso) === dayKey(new Date().toISOString())) return timeOf(iso);
    if (s < 86400 * 2) return T("গতকাল", "Yesterday");
    if (s < 86400 * 7) return U().bnDigits(new Date(iso).toLocaleDateString(U().lang === "bn" ? "bn-BD" : "en-GB", { weekday: "short", timeZone: TZ }));
    return U().bnDigits(new Date(iso).toLocaleDateString(U().lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", timeZone: TZ }));
  }
  const initial = (n) => (String(n || "?").trim()[0] || "?").toUpperCase();
  const avatar = (url, name, cls) => (url && /^https:\/\//.test(url) ? `<img class="${cls || "ch-av"}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="${cls || "ch-av"}" aria-hidden="true">${esc(initial(name))}</span>`);
  const sizeText = (n) => { n = Number(n) || 0; return n >= 1048576 ? U().bnDigits((n / 1048576).toFixed(1)) + " MB" : U().bnDigits(Math.max(1, Math.round(n / 1024))) + " KB"; };
  const coName = (c) => (U().lang === "bn" ? c.name_bn || c.name : c.name || c.name_bn) || "";
  /* escape, keep line breaks, and turn http(s) links into safe links */
  function fmt(s) {
    return esc(s).replace(/\n/g, "<br>").replace(/(https?:\/\/[^\s<]{3,200})/g, (m) => {
      let url = m, tail = ""; const t = /[.,;:!?)\]]+$/.exec(url); if (t) { tail = t[0]; url = url.slice(0, -tail.length); }
      const raw = url.replace(/&amp;/g, "&"); let safe = ""; try { safe = U().safeHref(raw); } catch (e) { safe = ""; }
      return safe && /^https?:/i.test(safe) ? `<a href="${esc(safe)}" target="_blank" rel="noopener nofollow ugc">${url}</a>${tail}` : m;
    });
  }
  const fileIcon = (name) => { const x = String(name || "").split(".").pop().toLowerCase(); return x === "pdf" ? "📕" : /^(xls|xlsx|csv)$/.test(x) ? "📊" : /^(ppt|pptx)$/.test(x) ? "📽️" : /^(doc|docx|txt)$/.test(x) ? "📄" : "📎"; };

  /* ---------- pictures: shrink before upload (max 1600 px, JPEG) ---------- */
  function shrinkImage(file) {
    return new Promise((res) => {
      const u = URL.createObjectURL(file), im = new Image();
      im.onload = () => {
        URL.revokeObjectURL(u);
        const k = Math.min(1, 1600 / Math.max(im.width, im.height));
        if (k === 1 && file.size <= 600 * 1024) return res(file);
        const cv = document.createElement("canvas"); cv.width = Math.max(1, Math.round(im.width * k)); cv.height = Math.max(1, Math.round(im.height * k));
        const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, 0, 0, cv.width, cv.height);
        cv.toBlob((b) => res(b && b.size < file.size ? b : file), "image/jpeg", 0.82);
      };
      im.onerror = () => { URL.revokeObjectURL(u); res(file); };
      im.src = u;
    });
  }

  /* ---------- signed links for private files ---------- */
  const urlCache = {};
  async function signed(paths) {
    const need = paths.filter((p) => !urlCache[p] || urlCache[p].exp < Date.now() + 60000);
    if (need.length) {
      const c = await A().client();
      const r = await c.storage.from(BUCKET).createSignedUrls(need, 3600);
      (r.data || []).forEach((x) => { if (x && x.signedUrl && x.path) urlCache[x.path] = { url: x.signedUrl, exp: Date.now() + 3500 * 1000 }; });
    }
    return paths.map((p) => (urlCache[p] && urlCache[p].url) || "");
  }
  async function openFile(path, name, inline) {
    const u = (await signed([path]))[0]; if (!u) throw new Error("not found");
    const a = document.createElement("a"); a.href = u; a.target = "_blank"; a.rel = "noopener"; if (!inline && name) a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function lightbox(url, name) {
    const o = document.createElement("div"); o.className = "ch-lb"; o.setAttribute("role", "dialog"); o.setAttribute("aria-modal", "true");
    o.innerHTML = `<button type="button" class="ch-lb-x" aria-label="${esc(T("বন্ধ করুন", "Close"))}">✕</button><img alt="${esc(name || "")}" src="${esc(url)}"><a class="ch-lb-dl" href="${esc(url)}" target="_blank" rel="noopener" download="${esc(name || "photo.jpg")}">⬇ ${esc(T("ডাউনলোড", "Download"))}</a>`;
    const close = () => { o.remove(); document.removeEventListener("keydown", key, true); };
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    o.addEventListener("click", (e) => { if (e.target === o || e.target.closest(".ch-lb-x")) close(); });
    document.addEventListener("keydown", key, true); document.body.appendChild(o);
  }

  /* small question box (for the report reason) */
  function askText(title, placeholder, okLabel) {
    return new Promise((res) => {
      const o = document.createElement("div"); o.className = "ch-ask";
      o.innerHTML = `<div class="ch-ask-box" role="dialog" aria-modal="true"><h3>${esc(title)}</h3><textarea rows="3" maxlength="300" placeholder="${esc(placeholder)}"></textarea><div class="ch-ask-a"><button type="button" class="btn btn-outline ac-sm" data-n>${esc(T("বাতিল", "Cancel"))}</button><button type="button" class="btn btn-orange ac-sm" data-y>${esc(okLabel)}</button></div></div>`;
      document.body.appendChild(o); const ta = $("textarea", o); ta.focus();
      const done = (v) => { o.remove(); res(v); };
      o.addEventListener("click", (e) => { if (e.target === o || e.target.closest("[data-n]")) done(null); else if (e.target.closest("[data-y]")) done(ta.value.trim() || ""); });
    });
  }

  /* =====================================================================================
     ONE CONVERSATION
     ===================================================================================== */
  function conversation(el, threadId, opts) {
    opts = opts || {};
    const S = { id: threadId, role: "", msgs: [], last: 0, otherSeen: 0, info: null, pend: null, busy: false, timer: null, polls: 0, idleSince: Date.now(), dead: false, blocked: null };
    el.innerHTML = `<div class="ch-conv">
      <header class="ch-head">${opts.onBack ? `<button type="button" class="ch-back" data-a="back" aria-label="${esc(T("পেছনে", "Back"))}">←</button>` : ""}<div class="ch-who"></div>
        <div class="ch-menu"><button type="button" class="ch-dots" data-a="menu" aria-haspopup="menu" aria-label="${esc(T("আরও", "More"))}">⋯</button><div class="ch-pop" role="menu" hidden></div></div>${opts.onClose ? `<button type="button" class="ch-x" data-a="close" aria-label="${esc(T("বন্ধ করুন", "Close"))}">✕</button>` : ""}</header>
      <p class="ch-note">🔒 ${esc(T("বার্তা শুধু আপনারা দুজন দেখতে পান। নিরাপত্তার জন্য VOSB প্রয়োজনে বার্তা পর্যালোচনা করতে পারে। পাসওয়ার্ড বা পেমেন্টের তথ্য শেয়ার করবেন না।", "Only the two of you can read this. To keep everyone safe, VOSB may review messages if needed. Never share passwords or payment details."))}</p>
      <div class="ch-msgs" role="log" aria-live="polite" tabindex="0"><div class="ch-load">${esc(T("লোড হচ্ছে…", "Loading…"))}</div></div>
      <div class="ch-closed" hidden></div>
      <form class="ch-form" autocomplete="off"><div class="ch-att" hidden></div>
        <div class="ch-row"><button type="button" class="ch-clip" data-a="attach" aria-label="${esc(T("ফাইল বা ছবি যুক্ত করুন", "Attach a photo or file"))}">📎</button><input type="file" class="ch-file-in" accept="${ACCEPT}" hidden>
          <textarea rows="1" maxlength="2000" enterkeyhint="send" placeholder="${esc(T("বার্তা লিখুন…", "Write a message…"))}" aria-label="${esc(T("বার্তা", "Message"))}"></textarea>
          <button type="submit" class="ch-send" aria-label="${esc(T("পাঠান", "Send"))}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg></button></div></form></div>`;
    const box = $(".ch-msgs", el), ta = $("textarea", el), fin = $(".ch-file-in", el), form = $(".ch-form", el), attEl = $(".ch-att", el), sendBtn = $(".ch-send", el), pop = $(".ch-pop", el), closedEl = $(".ch-closed", el);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; };
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : send(); } });
    form.addEventListener("submit", (e) => { e.preventDefault(); send(); });

    /* ----- header ----- */
    function paintHead() {
      const i = S.info; if (!i) return;
      const c = i.company || {}, mine = S.role === "owner";
      $(".ch-who", el).innerHTML = mine
        ? `${avatar(i.other && i.other.avatar, i.other && i.other.name)}<div class="ch-ht"><b>${esc((i.other && i.other.name) || T("সদস্য", "Member"))}</b><small>${esc(T("আপনার কোম্পানি: ", "About: "))}${esc(coName(c))}</small></div>`
        : `${c.logo && /^https:\/\//.test(c.logo) ? `<img class="ch-av sq" src="${esc(c.logo)}" alt="" referrerpolicy="no-referrer">` : `<span class="ch-av sq" aria-hidden="true">${esc(initial(coName(c)))}</span>`}<div class="ch-ht"><b>${c.slug ? `<a href="/company/${esc(c.slug)}">${esc(coName(c))}</a>` : esc(coName(c))}</b><small>${esc(T("কোম্পানির মালিকের সাথে কথা", "Chat with the company owner"))}</small></div>`;
      const items = [];
      if (S.role === "owner" && S.blocked !== "admin") items.push(`<button type="button" role="menuitem" data-a="block">${S.blocked === "owner" ? "🔓 " + esc(T("আবার চালু করুন", "Reopen this conversation")) : "🚫 " + esc(T("কথোপকথন বন্ধ করুন", "Close this conversation"))}</button>`);
      if (S.role === "visitor" && c.slug) items.push(`<a role="menuitem" href="/company/${esc(c.slug)}">🏢 ${esc(T("কোম্পানির পেজ", "Company page"))}</a>`);
      items.push(`<button type="button" role="menuitem" data-a="report">⚠️ ${esc(i.reported ? T("রিপোর্ট করা হয়েছে", "Reported") : T("রিপোর্ট করুন", "Report this conversation"))}</button>`);
      pop.innerHTML = items.join("");
      const closed = S.blocked, canWrite = !closed && (c.available !== false);
      form.hidden = !canWrite; closedEl.hidden = canWrite;
      closedEl.textContent = c.available === false ? T("এই কোম্পানি এখন পাওয়া যাচ্ছে না।", "This company is not available right now.")
        : closed === "admin" ? T("VOSB এই কথোপকথন বন্ধ করেছে।", "This conversation was closed by VOSB.")
        : closed === "owner" ? (S.role === "owner" ? T("আপনি এই কথোপকথন বন্ধ করেছেন। মেনু থেকে আবার চালু করতে পারেন।", "You closed this conversation. You can reopen it from the menu.") : T("কোম্পানি এই কথোপকথন বন্ধ করেছে।", "The company closed this conversation.")) : "";
    }

    /* ----- messages ----- */
    function paint(stick) {
      const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
      if (!S.msgs.length) {
        const c = (S.info && S.info.company) || {};
        box.innerHTML = `<div class="ch-empty"><div class="ch-empty-ic" aria-hidden="true">💬</div><p>${S.role === "owner" ? esc(T("এখনো কোনো বার্তা নেই।", "No messages yet.")) : esc(T(`${coName(c) || "কোম্পানি"}-এর মালিককে প্রথম বার্তাটি লিখুন। উত্তর এলে আপনি নোটিফিকেশন পাবেন।`, `Write your first message to the owner of ${coName(c) || "this company"}. You will get a notification when they reply.`))}</p></div>`;
        return;
      }
      let html = "", prevDay = "";
      const lastMine = (() => { for (let i = S.msgs.length - 1; i >= 0; i--) if (S.msgs[i].role === S.role) return S.msgs[i].id; return 0; })();
      S.msgs.forEach((m) => {
        const dk = dayKey(m.at); if (dk !== prevDay) { prevDay = dk; html += `<div class="ch-day"><span>${esc(dayLabel(m.at))}</span></div>`; }
        const mine = m.role === S.role;
        let inner;
        if (m.removed) inner = `<em class="ch-rm">${esc(T("এই বার্তাটি VOSB সরিয়ে দিয়েছে।", "This message was removed by VOSB."))}</em>`;
        else {
          inner = "";
          if (m.att_path && m.att_type === "image") inner += `<button type="button" class="ch-img" data-a="img" data-p="${esc(m.att_path)}" data-n="${esc(m.att_name || "photo.jpg")}" aria-label="${esc(T("ছবি দেখুন", "View photo"))}"><img data-p="${esc(m.att_path)}" alt="${esc(m.att_name || "")}" loading="lazy"></button>`;
          else if (m.att_path) inner += `<button type="button" class="ch-file" data-a="file" data-p="${esc(m.att_path)}" data-n="${esc(m.att_name || "file")}"><span class="ch-fi" aria-hidden="true">${fileIcon(m.att_name)}</span><span class="ch-fn">${esc(m.att_name || "file")}<small>${esc(sizeText(m.att_size))}</small></span><span class="ch-dl" aria-hidden="true">⬇</span></button>`;
          if (m.body) inner += `<div class="ch-tx">${fmt(m.body)}</div>`;
        }
        const tick = mine && !m.removed ? `<i class="ch-tick${m.id <= S.otherSeen ? " seen" : ""}" title="${esc(m.id <= S.otherSeen ? T("দেখেছে", "Seen") : T("পাঠানো হয়েছে", "Sent"))}">${m.id <= S.otherSeen ? "✓✓" : "✓"}</i>` : "";
        html += `<div class="ch-m ${mine ? "me" : "them"}${m.removed ? " gone" : ""}" data-id="${m.id}">${inner}<span class="ch-t">${esc(timeOf(m.at))}${tick}</span></div>`;
      });
      box.innerHTML = html;
      if (stick || near) box.scrollTop = box.scrollHeight;
      const imgs = $$("img[data-p]", box).filter((i) => !i.getAttribute("src"));
      if (imgs.length) signed(imgs.map((i) => i.dataset.p)).then((urls) => { imgs.forEach((i, k) => { if (urls[k]) i.src = urls[k]; }); if (stick || near) box.scrollTop = box.scrollHeight; }).catch(() => {});
    }

    async function load(full) {
      if (S.dead) return;
      try {
        const r = await rpc("chat_get", { p_thread: S.id, p_after: full ? 0 : S.last });
        if (S.dead) return;
        S.role = r.role; S.info = r; S.blocked = r.blocked_by || null; S.otherSeen = Number(r.other_seen) || 0;
        const fresh = r.messages || [];
        if (full) S.msgs = fresh; else if (fresh.length) { const have = new Set(S.msgs.map((m) => m.id)); fresh.forEach((m) => { if (!have.has(m.id)) S.msgs.push(m); }); }
        const was = S.last; S.last = S.msgs.length ? S.msgs[S.msgs.length - 1].id : 0;
        if (S.last !== was) S.idleSince = Date.now();
        paintHead(); paint(was === 0 || (fresh.length && fresh[fresh.length - 1].role === S.role));
        if (opts.onRead) opts.onRead();
      } catch (e) {
        if (!S.msgs.length) box.innerHTML = `<div class="ch-empty"><div class="ch-empty-ic" aria-hidden="true">⚠️</div><p>${esc(friendly(e))}</p></div>`;
      }
    }

    function schedule() {
      clearTimeout(S.timer);
      if (S.dead) return;
      const idle = Date.now() - S.idleSince, every = idle > 180000 ? 15000 : 5000;
      S.timer = setTimeout(async () => { if (document.visibilityState === "visible" && !S.busy) { S.polls++; await load(S.polls % 6 === 0); } schedule(); }, every);
    }
    const onVis = () => { if (document.visibilityState === "visible" && !S.dead) { S.idleSince = Date.now(); load(false); } };
    document.addEventListener("visibilitychange", onVis);

    /* ----- attachment ----- */
    function paintAtt() {
      if (!S.pend) { attEl.hidden = true; attEl.innerHTML = ""; return; }
      attEl.hidden = false;
      attEl.innerHTML = `<span class="ch-fi" aria-hidden="true">${S.pend.isImg ? "🖼️" : fileIcon(S.pend.name)}</span><span class="ch-fn">${esc(S.pend.name)}<small>${esc(sizeText(S.pend.blob.size))}</small></span><button type="button" data-a="unattach" aria-label="${esc(T("সরান", "Remove"))}">✕</button>`;
    }
    async function pick(file) {
      if (!file) return;
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (!EXT_MIME[ext]) { toast(T("শুধু ছবি (JPG/PNG/WebP), PDF, Word, Excel, PowerPoint, TXT বা CSV পাঠানো যায়।", "Only photos (JPG/PNG/WebP), PDF, Word, Excel, PowerPoint, TXT or CSV files can be sent."), "err"); return; }
      const isImg = /^image\//.test(EXT_MIME[ext]);
      let blob = file, mime = EXT_MIME[ext], name = file.name;
      if (isImg) { blob = await shrinkImage(file); if (blob !== file) { mime = "image/jpeg"; name = name.replace(/\.[^.]+$/, "") + ".jpg"; } }
      if (blob.size > MAX_FILE) { toast(T("ফাইলটি বড় (সর্বোচ্চ ৫ MB)।", "That file is too big (max 5 MB)."), "err"); return; }
      S.pend = { blob, mime, name: name.slice(0, 100), isImg, ext: mime === "image/jpeg" && isImg ? "jpg" : ext }; paintAtt();
    }
    fin.addEventListener("change", () => { const f = fin.files && fin.files[0]; fin.value = ""; pick(f); });
    ta.addEventListener("paste", (e) => { const f = e.clipboardData && Array.from(e.clipboardData.files || []).find((x) => /^image\//.test(x.type)); if (f) { e.preventDefault(); pick(f); } });
    el.addEventListener("dragover", (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files")) e.preventDefault(); });
    el.addEventListener("drop", (e) => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) { e.preventDefault(); pick(f); } });

    async function send() {
      if (S.busy || S.dead || form.hidden) return;
      const txt = ta.value.trim(); if (!txt && !S.pend) return;
      S.busy = true; sendBtn.disabled = true; form.classList.add("busy");
      try {
        let path = null, name = null;
        if (S.pend) {
          const c = await A().client();
          path = `${S.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}.${S.pend.ext}`;
          const up = await c.storage.from(BUCKET).upload(path, S.pend.blob, { contentType: S.pend.mime, upsert: false, cacheControl: "3600" });
          if (up.error) throw up.error; name = S.pend.name;
        }
        await rpc("chat_send", { p_thread: S.id, p_body: txt, p_att_path: path, p_att_name: name });
        ta.value = ""; grow(); S.pend = null; paintAtt(); S.idleSince = Date.now();
        await load(false); box.scrollTop = box.scrollHeight;
        try { if (window.VOSB_AUTH && window.VOSB_AUTH.refreshCtx) window.VOSB_AUTH.refreshCtx(); } catch (e) {}
        if (opts.onSent) opts.onSent();
      } catch (e) { toast(friendly(e), "err"); }
      finally { S.busy = false; sendBtn.disabled = false; form.classList.remove("busy"); try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    }

    /* ----- clicks ----- */
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-a]");
      if (!e.target.closest(".ch-menu")) pop.hidden = true;
      if (!b) return;
      const a = b.dataset.a;
      if (a === "back") opts.onBack && opts.onBack();
      else if (a === "close") opts.onClose && opts.onClose();
      else if (a === "menu") pop.hidden = !pop.hidden;
      else if (a === "attach") fin.click();
      else if (a === "unattach") { S.pend = null; paintAtt(); }
      else if (a === "img") { try { const u = (await signed([b.dataset.p]))[0]; if (u) lightbox(u, b.dataset.n); } catch (er) { toast(friendly(er), "err"); } }
      else if (a === "file") { try { await openFile(b.dataset.p, b.dataset.n); } catch (er) { toast(friendly(er), "err"); } }
      else if (a === "block") {
        pop.hidden = true; const closing = S.blocked !== "owner";
        if (closing && !confirm(T("এই কথোপকথন বন্ধ করবেন? অন্যজন আর বার্তা পাঠাতে পারবেন না (আপনি পরে আবার চালু করতে পারবেন)।", "Close this conversation? The other person will not be able to send messages (you can reopen it later)."))) return;
        try { await rpc("chat_set_blocked", { p_thread: S.id, p_blocked: closing }); await load(true); if (opts.onRead) opts.onRead(true); } catch (er) { toast(friendly(er), "err"); }
      } else if (a === "report") {
        pop.hidden = true; if (S.info && S.info.reported) { toast(T("এটি আগেই রিপোর্ট করা হয়েছে।", "This was already reported."), ""); return; }
        const why = await askText(T("কেন রিপোর্ট করছেন?", "Why are you reporting this?"), T("সংক্ষেপে লিখুন (ঐচ্ছিক)", "Briefly tell us (optional)"), T("রিপোর্ট করুন", "Report"));
        if (why === null) return;
        try { await rpc("chat_report", { p_thread: S.id, p_reason: why || null }); toast(T("ধন্যবাদ — VOSB টিম বিষয়টি দেখবে।", "Thank you — the VOSB team will look into it."), "ok"); await load(true); } catch (er) { toast(friendly(er), "err"); }
      }
    });
    document.addEventListener("click", S.docClick = (e) => { if (!el.isConnected) return; if (!e.target.closest(".ch-menu")) pop.hidden = true; });

    load(true).then(() => { schedule(); if (!opts.noFocus) { try { ta.focus({ preventScroll: true }); } catch (e) { /* ignore */ } } });
    return { destroy() { S.dead = true; clearTimeout(S.timer); document.removeEventListener("visibilitychange", onVis); document.removeEventListener("click", S.docClick); }, reload: () => load(true) };
  }

  /* =====================================================================================
     WINDOW (used on a company page)
     ===================================================================================== */
  function overlay(threadId) {
    const o = document.createElement("div"); o.className = "ch-ov";
    o.innerHTML = `<div class="ch-win" role="dialog" aria-modal="true" aria-label="${esc(T("বার্তা", "Messages"))}"></div>`;
    document.body.appendChild(o); document.body.classList.add("au-lock");
    const prev = document.activeElement;
    let conv = null;
    const close = () => { if (conv) conv.destroy(); o.remove(); document.body.classList.remove("au-lock"); document.removeEventListener("keydown", key); if (prev && prev.focus) try { prev.focus(); } catch (e) { /* ignore */ } };
    const key = (e) => { if (e.key === "Escape" && !document.querySelector(".ch-lb, .ch-ask")) close(); };
    document.addEventListener("keydown", key);
    o.addEventListener("mousedown", (e) => { if (e.target === o) close(); });
    conv = conversation($(".ch-win", o), threadId, { onClose: close });
    return { close };
  }
  async function openCompany(company) {
    const u = await A().requireLogin("বার্তা পাঠাতে লগইন করুন।", "Log in to send a message."); if (!u) return;
    const id = company && (company.id || company);
    try { const tid = await rpc("chat_open", { p_company: id }); overlay(tid); } catch (e) { toast(friendly(e), "err"); }
  }
  function openThread(threadId) { overlay(threadId); }

  /* =====================================================================================
     INBOX (account → Messages)
     ===================================================================================== */
  function inbox(el, opts) {
    opts = opts || {};
    const S = { list: null, cur: opts.thread || "", conv: null, timer: null, dead: false, err: "" };
    el.innerHTML = `<div class="ch-inbox${S.cur ? " has-conv" : ""}"><aside class="ch-list" aria-label="${esc(T("কথোপকথন", "Conversations"))}"></aside><section class="ch-pane"></section></div>`;
    const root = $(".ch-inbox", el), listEl = $(".ch-list", el), pane = $(".ch-pane", el);
    function paintList() {
      if (S.list === null) { listEl.innerHTML = `<div class="ch-load">${esc(T("লোড হচ্ছে…", "Loading…"))}</div>`; return; }
      if (S.err && !S.list.length) { listEl.innerHTML = `<div class="ch-empty"><p>${esc(S.err)}</p></div>`; return; }
      if (!S.list.length) { listEl.innerHTML = `<div class="ch-empty"><div class="ch-empty-ic" aria-hidden="true">💬</div><p>${esc(T("এখনো কোনো বার্তা নেই। যেকোনো কোম্পানির প্রোফাইলে গিয়ে “মেসেজ” চাপুন — কোম্পানির মালিকদের কাছে আপনার বার্তা এখানেই আসবে।", "No messages yet. Open any company profile and press “Message” — conversations with company owners appear here."))}</p><a class="btn btn-orange ac-sm" href="/companies">${esc(T("কোম্পানি দেখুন", "Browse companies"))}</a></div>`; return; }
      listEl.innerHTML = S.list.map((t) => {
        const mine = t.role === "owner", title = mine ? (t.other_name || T("সদস্য", "Member")) : coName({ name: t.company_name, name_bn: t.company_name_bn });
        const sub = mine ? `${esc(T("আপনার কোম্পানি: ", "About: "))}${esc(coName({ name: t.company_name, name_bn: t.company_name_bn }))}` : "";
        const you = t.last_sender === t.role ? T("আপনি: ", "You: ") : "";
        const av = mine ? avatar(t.other_avatar, t.other_name) : (t.company_logo && /^https:\/\//.test(t.company_logo) ? `<img class="ch-av sq" src="${esc(t.company_logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="ch-av sq" aria-hidden="true">${esc(initial(title))}</span>`);
        return `<button type="button" class="ch-li${t.id === S.cur ? " on" : ""}${t.unread ? " unread" : ""}" data-t="${esc(t.id)}">${av}<span class="ch-li-m"><span class="ch-li-h"><b>${esc(title)}</b><time>${esc(ago(t.last_msg_at))}</time></span>${sub ? `<small class="ch-li-s">${sub}</small>` : ""}<span class="ch-li-p">${esc(you)}${esc(t.last_preview || "")}</span></span>${t.unread ? `<i class="ch-badge">${t.unread > 9 ? "9+" : U().bnDigits(t.unread)}</i>` : ""}${t.blocked_by ? `<span class="ch-li-x" title="${esc(T("বন্ধ", "Closed"))}">🚫</span>` : ""}</button>`;
      }).join("");
    }
    async function loadList() {
      try { S.list = await rpc("chat_threads_mine"); S.err = ""; } catch (e) { S.err = friendly(e); if (S.list === null) S.list = []; }
      paintList();
      const n = (S.list || []).reduce((a, t) => a + (Number(t.unread) || 0), 0);
      if (opts.onUnread) opts.onUnread(n);
    }
    function openT(id) {
      S.cur = id; root.classList.add("has-conv"); paintList();
      if (S.conv) S.conv.destroy();
      pane.innerHTML = "";
      S.conv = conversation(pane, id, { onBack: () => closeT(), onRead: () => loadList(), onSent: () => loadList(), noFocus: window.innerWidth < 760 });
      try { history.replaceState(null, "", "#messages/" + id); } catch (e) { /* ignore */ }
    }
    function closeT() {
      S.cur = ""; root.classList.remove("has-conv"); if (S.conv) { S.conv.destroy(); S.conv = null; }
      pane.innerHTML = `<div class="ch-empty ch-pick"><div class="ch-empty-ic" aria-hidden="true">💬</div><p>${esc(T("বাম পাশ থেকে একটি কথোপকথন বেছে নিন।", "Choose a conversation from the list."))}</p></div>`;
      try { history.replaceState(null, "", "#messages"); } catch (e) { /* ignore */ }
      paintList();
    }
    listEl.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) openT(b.dataset.t); });
    function tick() {
      clearTimeout(S.timer); if (S.dead || !el.isConnected) return;
      S.timer = setTimeout(async () => { if (document.visibilityState === "visible") await loadList(); tick(); }, 12000);
    }
    paintList();
    if (S.cur) openT(S.cur); else closeT();
    loadList().then(tick);
    return { destroy() { S.dead = true; clearTimeout(S.timer); if (S.conv) S.conv.destroy(); }, open: openT, refresh: loadList };
  }

  window.VOSB_CHAT = { openCompany, openThread, inbox, conversation };
})();
