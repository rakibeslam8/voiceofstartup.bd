/* Voice of Startup Bangladesh — help chat (pop-up bubble, bottom-right).
   Loaded ONLY by competition.html, list-your-company.html and pr.html (each page names itself with data-page on the script tag).
   Visitors (signed in or not) tap a common question or write their own, in Bangla or English. The database answers from the FAQ; anything it cannot
   answer goes to the admin's Help desk, and the admin's reply appears here. Everything the browser can call is a rate-limited database function;
   all text is escaped before it is shown. The visitor is recognised by a random code kept in this browser only (the database stores only its hash). */
(function () {
  "use strict";
  var me = document.currentScript, PAGE = me && me.getAttribute("data-page");
  if (!/^(competition|list-your-company|pr|contact)$/.test(PAGE || "") || document.getElementById("vh-root")) return;
  var CFG = (window.VOSB && window.VOSB.supabase) || {};
  if (!CFG.url || !CFG.anonKey) return;
  var KEY = "vosb-help-v1", AUTHKEY = "vosb-user-auth";

  /* ---------- small helpers ---------- */
  var UI = function () { return window.VOSB_UI || {}; };
  var lang = function () { var l = UI().lang; return l === "en" ? "en" : "bn"; };
  var T = function (bn, en) { return lang() === "bn" ? bn : en; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var $ = function (s, r) { return (r || root).querySelector(s); };
  var store = {
    get: function () { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { return {}; } },
    set: function (o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode: the chat still works for this visit */ } }
  };
  var S = store.get();
  var mem = {};
  function save() { S.t = S.t || mem.t; store.set(S); }
  function token() {
    if (S.t && /^[A-Za-z0-9]{24,64}$/.test(S.t)) return S.t;
    var a = new Uint8Array(24), s = "";
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 24; i++) a[i] = Math.floor(Math.random() * 256); }
    for (var j = 0; j < a.length; j++) s += (a[j] % 36).toString(36);
    S.t = mem.t = s; save(); return s;
  }
  function accessToken() {
    try {
      var j = JSON.parse(localStorage.getItem(AUTHKEY) || "null");
      if (j && j.access_token && (!j.expires_at || j.expires_at * 1000 > Date.now() + 30000)) return j.access_token;
    } catch (e) { /* not signed in */ }
    return "";
  }
  function signedUser() { try { var j = JSON.parse(localStorage.getItem(AUTHKEY) || "null"); return j && j.user ? j.user : null; } catch (e) { return null; } }
  function rpc(name, args) {
    var h = { "Content-Type": "application/json", apikey: CFG.anonKey }, at = accessToken();
    if (at) h.Authorization = "Bearer " + at;
    return fetch(CFG.url + "/rest/v1/rpc/" + name, { method: "POST", headers: h, body: JSON.stringify(args || {}) }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) { var m = (j && (j.message || j.hint || j.error_description)) || ("HTTP " + r.status); var er = new Error(m); er.status = r.status; throw er; }
        return j;
      });
    });
  }
  function niceErr(e) {
    var m = String((e && e.message) || e || "");
    if (/Too many/i.test(m)) return T("অনেকবার চেষ্টা হয়েছে — কয়েক মিনিট পরে আবার লিখুন।", "Too many tries — please wait a few minutes and write again.");
    if (/valid email or (mobile|phone)/i.test(m)) return T("সঠিক ইমেইল বা ফোন নম্বর লিখুন (ফোনের ক্ষেত্রে +দেশের কোড দিয়ে শুরু করুন, বাংলাদেশের জন্য 01XXXXXXXXX)।", "Please enter a valid email or phone number (for a phone, start with +country code; Bangladesh: 01XXXXXXXXX).");
    if (/Please write/i.test(m)) return T("আগে আপনার বার্তা লিখুন।", "Please write your message first.");
    if (/no longer available/i.test(m)) return T("এই প্রশ্নটি আর নেই — নিজের কথা লিখুন।", "That question is no longer there — please write your own.");
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return T("ইন্টারনেট সংযোগ দেখুন, তারপর আবার চেষ্টা করুন।", "Please check your internet and try again.");
    return T("দুঃখিত, এখন পাঠানো যায়নি। একটু পরে আবার চেষ্টা করুন।", "Sorry, it could not be sent right now. Please try again in a moment.");
  }
  /* escape first, then turn "line breaks", site paths (/refund-policy) and e-mail addresses into links */
  function fmt(s) {
    var h = esc(s).replace(/\n/g, "<br>");
    h = h.replace(/(^|[\s(>])(\/[a-z][a-z0-9\-\/]{2,40})(?=[\s).,;:!?<]|$)/g, '$1<a href="$2">$2</a>');
    h = h.replace(/\b([A-Za-z0-9._%+\-]{1,40}@[A-Za-z0-9\-]{1,40}(?:\.[A-Za-z0-9\-]{1,20}){1,3})\b/g, '<a href="mailto:$1">$1</a>');
    return h;
  }
  var timeOf = function (iso) { try { return new Date(iso).toLocaleTimeString(lang() === "bn" ? "bn-BD" : "en-GB", { hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; } };

  /* ---------- state ---------- */
  var st = { open: false, last: 0, maxAdmin: 0, ids: {}, status: null, busy: false, unread: 0, chips: null, showChips: false, started: false, contactAsked: false, pollT: null, loaded: false, cfg: {} };
  var root, body, input, sendBtn, chipsEl, ctEl, fab;

  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 8.800 8.800 0 0 1-3.600-.8L3 21l1.900-5.100A8.400 8.400 0 1 1 21 11.500z"/><path d="M8.500 10.500h7M8.500 14h4.500"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>';

  function build() {
    root = document.createElement("div");
    root.id = "vh-root"; root.className = "vh-root"; root.setAttribute("data-open", "0");
    root.innerHTML = '<button type="button" class="vh-fab" id="vh-fab" aria-haspopup="dialog" aria-expanded="false"></button>' +
      '<section class="vh-panel" id="vh-panel" role="dialog" aria-modal="false" hidden>' +
      '<header class="vh-head"><span class="vh-av" aria-hidden="true">💬</span><div class="vh-ht"><b id="vh-title"></b><small id="vh-sub"></small></div><button type="button" class="vh-x" id="vh-x"></button></header>' +
      '<div class="vh-body" id="vh-body" role="log" aria-live="polite"></div>' +
      '<div class="vh-chips" id="vh-chips" hidden></div>' +
      '<div class="vh-ct" id="vh-ct" hidden></div>' +
      '<form class="vh-form" id="vh-form" autocomplete="off"><textarea id="vh-in" rows="1" maxlength="1500" enterkeyhint="send"></textarea><button type="submit" class="vh-send" id="vh-send">' + ICON_SEND + '</button></form>' +
      '<div class="vh-foot"><button type="button" class="vh-qs" id="vh-qs" aria-expanded="false"></button><button type="button" class="vh-human" id="vh-human"></button><span id="vh-note"></span></div></section>';
    document.body.appendChild(root);
    body = $("#vh-body"); input = $("#vh-in"); sendBtn = $("#vh-send"); chipsEl = $("#vh-chips"); ctEl = $("#vh-ct"); fab = $("#vh-fab");
    fab.addEventListener("click", openPanel);
    $("#vh-x").addEventListener("click", closePanel);
    $("#vh-form").addEventListener("submit", function (e) { e.preventDefault(); sendText(); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendText(); } });
    input.addEventListener("input", grow);
    $("#vh-human").addEventListener("click", function () { ask({ human: true }); });
    $("#vh-qs").addEventListener("click", function () { st.showChips = !st.showChips; repaintChips(); if (st.showChips) { try { chipsEl.scrollIntoView({ block: "nearest" }); } catch (e) { } } });
    root.addEventListener("click", function (e) {
      var c = e.target.closest("[data-faq]"); if (c) { ask({ faq: c.getAttribute("data-faq"), label: c.textContent }); return; }
      var a = e.target.closest("[data-act]"); if (!a) return;
      var k = a.getAttribute("data-act");
      if (k === "yes") { feedback(true); } else if (k === "no") { feedback(false); }
      else if (k === "ctsave") { saveContact(); } else if (k === "ctskip") { ctEl.hidden = true; st.contactAsked = true; }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && st.open) closePanel(); });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") poll(); });
    paintStatic();
    if (UI().onRender) UI().onRender(function () { paintStatic(); repaintChips(); });
  }
  function paintStatic() {
    var sup = st.cfg && (lang() === "bn" ? st.cfg.hours_bn : st.cfg.hours_en);
    fab.innerHTML = ICON_CHAT + '<span class="vh-fab-t">' + esc(T("সাহায্য", "Help")) + '</span><i class="vh-badge" id="vh-badge" hidden></i>';
    fab.setAttribute("aria-label", T("সাহায্য চ্যাট খুলুন", "Open help chat"));
    $("#vh-title").textContent = T("সাহায্য · Help", "Help · সাহায্য");
    $("#vh-sub").textContent = sup || T("VOSB সহায়ক — বাংলা ও English-এ উত্তর", "VOSB helper — answers in Bangla & English");
    $("#vh-x").setAttribute("aria-label", T("বন্ধ করুন", "Close")); $("#vh-x").innerHTML = "&times;";
    input.placeholder = T("আপনার প্রশ্ন লিখুন…", "Type your question…");
    sendBtn.setAttribute("aria-label", T("পাঠান", "Send"));
    $("#vh-human").textContent = "👤 " + T("টিমের সাথে কথা বলুন", "Talk to the team");
    $("#vh-qs").textContent = "❓ " + T("প্রশ্নগুলো", "Questions");
    $("#vh-note").textContent = T("স্বয়ংক্রিয় উত্তর + টিম", "Auto-replies + our team");
    $("#vh-panel").setAttribute("aria-label", T("সাহায্য চ্যাট", "Help chat"));
    badge();
  }
  function grow() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 110) + "px"; }
  function badge() {
    var b = $("#vh-badge"); if (!b) return;
    b.hidden = !(st.unread > 0) || st.open; b.textContent = st.unread > 9 ? "9+" : String(st.unread);
    fab.classList.toggle("vh-pulse", st.unread > 0 && !st.open);
  }

  /* ---------- messages ---------- */
  function scrollDown() { body.scrollTop = body.scrollHeight; }
  function bubble(kind, html, extra) {
    var d = document.createElement("div"); d.className = "vh-m " + kind + (extra ? " " + extra : ""); d.innerHTML = html; body.appendChild(d); return d;
  }
  function add(m) {
    if (m.id && st.ids[m.id]) return null;
    if (m.id) { st.ids[m.id] = 1; if (m.id > st.last) st.last = m.id; if (m.sender === "admin" && m.id > st.maxAdmin) st.maxAdmin = m.id; }
    clearActions();
    if (m.sender === "admin") { var w = document.createElement("div"); w.className = "vh-who"; w.textContent = T("VOSB টিম", "VOSB team"); body.appendChild(w); }
    var el = bubble(m.sender === "user" ? "user" : m.sender === "admin" ? "admin" : "bot", fmt(m.body) + (m.sender === "admin" && m.at ? "<small>" + esc(timeOf(m.at)) + "</small>" : ""));
    if (m.sender === "user") st.started = true;
    return el;
  }
  function clearActions() { var a = body.querySelector(".vh-act"); if (a) a.remove(); var s = body.querySelector(".vh-sug"); if (s) s.remove(); }
  function showSuggest(list) {
    var s = body.querySelector(".vh-sug"); if (s) s.remove();
    if (!Array.isArray(list) || !list.length) return;
    var d = document.createElement("div"); d.className = "vh-sug";
    d.innerHTML = list.slice(0, 3).map(function (x) { return '<button type="button" class="vh-chip" data-faq="' + esc(x.id) + '">' + esc(x.q) + "</button>"; }).join("");
    body.appendChild(d);
  }
  function addActions() {
    clearActions();
    var d = document.createElement("div"); d.className = "vh-act";
    d.innerHTML = '<button type="button" data-act="yes">👍 ' + esc(T("সমাধান হয়েছে", "That solved it")) + '</button><button type="button" data-act="no">👎 ' + esc(T("এখনো না", "Not yet")) + '</button>';
    body.appendChild(d);
  }
  function typing(on) {
    var t = body.querySelector(".vh-typing");
    if (on && !t) { t = document.createElement("div"); t.className = "vh-typing"; t.setAttribute("aria-label", T("লিখছে…", "Typing…")); t.innerHTML = "<i></i><i></i><i></i>"; body.appendChild(t); }
    if (!on && t) t.remove();
  }
  function sys(text, err) { bubble("sys" + (err ? " err" : ""), esc(text)); }
  function greet() {
    var g = bubble("bot", fmt(T("আসসালামু আলাইকুম! 👋 আমি VOSB সহায়ক।\nনিচের প্রশ্ন থেকে বেছে নিন, অথবা নিজের কথা লিখুন — বাংলা বা English, দুটোই চলবে। উত্তর না পেলে আমাদের টিমের কাছে পৌঁছে দেব।", "Hello! 👋 I am the VOSB helper.\nPick a question below or write your own — in Bangla or English. If I cannot answer, I will pass it to our team.")));
    g.setAttribute("data-greet", "1"); body.insertBefore(g, body.firstChild);
  }

  /* ---------- quick questions ---------- */
  function loadChips() {
    return rpc("help_faq_list", { p_page: PAGE }).then(function (r) { st.chips = Array.isArray(r) ? r : []; repaintChips(); }).catch(function () { st.chips = []; });
  }
  function repaintChips() {
    if (!chipsEl) return;
    var show = st.chips && st.chips.length && (!st.started || st.showChips);
    chipsEl.hidden = !show;
    var qb = $("#vh-qs"); if (qb) { qb.hidden = !(st.chips && st.chips.length); qb.setAttribute("aria-expanded", show && st.started ? "true" : "false"); }
    chipsEl.innerHTML = show ? st.chips.map(function (c) { return '<button type="button" class="vh-chip" data-faq="' + esc(c.id) + '">' + esc(lang() === "bn" ? c.q_bn : c.q_en) + "</button>"; }).join("") : "";
  }

  /* ---------- talking to the server ---------- */
  function sendText() {
    var v = input.value.trim(); if (!v || st.busy) return;
    input.value = ""; grow(); ask({ text: v });
  }
  function ask(o) {
    if (st.busy) return; st.busy = true; sendBtn.disabled = true;
    if (o.text) bubble("user", fmt(o.text), "tmp"); else if (o.faq) bubble("user", fmt(o.label || ""), "tmp"); else if (o.human) bubble("user", fmt(T("আমি টিমের সাথে কথা বলতে চাই।", "I would like to talk to the team.")), "tmp");
    st.started = true; st.showChips = false; repaintChips(); clearActions(); typing(true); scrollDown();
    var u = signedUser(), meta = u && u.user_metadata || {};
    var t0 = Date.now();
    rpc("help_ask", { p_token: token(), p_page: PAGE, p_lang: lang(), p_text: o.text || null, p_faq: o.faq || null, p_human: !!o.human, p_name: S.name || meta.full_name || null, p_contact: S.contact || null })
      .then(function (r) {
        var msgs = (r && r.messages) || [], last = null;
        typing(false); Array.prototype.forEach.call(body.querySelectorAll(".tmp"), function (n) { n.remove(); });
        st.status = r && r.status; S.had = 1; save();
        /* the visitor's own message shows at once; the helper "types" for a moment first, like a person would */
        function finish() {
          typing(false);
          if (last && last.sender === "bot" && st.status === "bot") addActions();
          showSuggest(r && r.suggest);
          if (r && r.contact_needed && !st.contactAsked) showContact();
          startPoll(); scrollDown();
        }
        function step(i) {
          if (i >= msgs.length) { finish(); return Promise.resolve(); }
          var m = msgs[i];
          if (m.sender !== "bot") { add(m); return step(i + 1); }
          typing(true); scrollDown();
          var want = 650 + Math.min(String(m.body || "").length * 14, 1500) + Math.random() * 600;
          var wait = Math.max(350, want - (i === firstBot(msgs) ? Date.now() - t0 : 0));
          return new Promise(function (res) { setTimeout(res, wait); }).then(function () { typing(false); if (add(m)) last = m; scrollDown(); return step(i + 1); });
        }
        return step(0);
      })
      .catch(function (e) {
        typing(false); Array.prototype.forEach.call(body.querySelectorAll(".tmp"), function (n) { n.remove(); });
        if (o.text) input.value = o.text;
        sys(niceErr(e), true); scrollDown();
      })
      .then(function () { st.busy = false; sendBtn.disabled = false; });
  }
  function firstBot(ms) { for (var i = 0; i < ms.length; i++) if (ms[i].sender === "bot") return i; return -1; }
  function showContact() {
    st.contactAsked = true;
    ctEl.hidden = false;
    ctEl.innerHTML = '<p>' + esc(T("পেজ ছেড়ে গেলেও যেন উত্তর পান — আপনার ইমেইল দিন, টিমের উত্তর ইমেইলেও পৌঁছে যাবে। মোবাইল নম্বরও দিতে পারেন (ঐচ্ছিক)।", "So you do not miss the reply — add your e-mail and the team's answer will be sent there too. A mobile number works as well (optional).")) + '</p>' +
      '<input id="vh-cn" type="text" maxlength="80" autocomplete="name" placeholder="' + esc(T("আপনার নাম", "Your name")) + '">' +
      '<input id="vh-cc" type="text" maxlength="60" inputmode="email" autocomplete="email" placeholder="' + esc(T("ইমেইল বা ফোন (01XXXXXXXXX / +দেশের কোড)", "Email or phone (01XXXXXXXXX / +country code)")) + '">' +
      '<div class="row"><button type="button" class="pri" data-act="ctsave">' + esc(T("সংরক্ষণ", "Save")) + '</button><button type="button" data-act="ctskip">' + esc(T("এখন না", "Not now")) + '</button></div>';
  }
  function saveContact() {
    var n = $("#vh-cn").value.trim(), c = $("#vh-cc").value.trim();
    if (!n && !c) { ctEl.hidden = true; return; }
    rpc("help_contact", { p_token: token(), p_page: PAGE, p_name: n || null, p_contact: c || null }).then(function () {
      if (n) S.name = n; if (c) S.contact = c; save(); ctEl.hidden = true; sys(T("ধন্যবাদ! আপনার তথ্য সংরক্ষিত হয়েছে। ✓", "Thank you! Your details are saved. ✓")); scrollDown();
    }).catch(function (e) { sys(niceErr(e), true); });
  }
  function feedback(good) {
    clearActions();
    rpc("help_feedback", { p_token: token(), p_good: !!good }).catch(function () { /* not important */ });
    if (good) { st.status = "resolved"; sys(T("খুশি হলাম! 😊 আর কিছু লাগলে লিখুন।", "Glad it helped! 😊 Write again if you need anything else.")); }
    else { ask({ human: true }); }
    scrollDown();
  }

  /* ---------- replies from the team (polling) ---------- */
  function poll() {
    if ((!S.had && !st.last) || st.busy) return;
    rpc("help_poll", { p_token: token(), p_since: st.last }).then(function (r) {
      if (!r) return;
      st.status = r.status;
      var fresh = 0, seen0 = S.seen;   /* S.seen = newest team reply the person has already looked at (kept in the browser, so a new page load does not count old replies again) */
      (r.messages || []).forEach(function (m) { var e = add(m); if (e && m.sender === "admin" && seen0 != null && m.id > seen0) fresh++; });
      if (seen0 == null) { S.seen = st.maxAdmin; save(); }   /* first run after this fix: replies that already exist count as seen */
      if (fresh) { if (!st.open) { st.unread += fresh; badge(); } else { scrollDown(); } }
      if (st.open) markSeen();
      if ((r.messages || []).length) st.started = true;
    }).catch(function () { /* network blip: try again next time */ });
  }
  function markSeen() { if (st.maxAdmin > (S.seen || 0)) { S.seen = st.maxAdmin; save(); } st.unread = 0; badge(); }
  function startPoll() {
    stopPoll();
    var every = st.open ? 7000 : 45000;
    st.pollT = setInterval(function () { if (document.visibilityState === "visible") poll(); }, every);
  }
  function stopPoll() { if (st.pollT) { clearInterval(st.pollT); st.pollT = null; } }

  /* ---------- open / close ---------- */
  function openPanel() {
    st.open = true; root.setAttribute("data-open", "1"); $("#vh-panel").hidden = false; fab.setAttribute("aria-expanded", "true"); st.unread = 0; badge();
    if (!st.loaded) {
      st.loaded = true; greet();
      var firstLoad = S.had ? rpc("help_poll", { p_token: token(), p_since: 0 }).then(function (r) {
        if (r && r.messages && r.messages.length) { r.messages.forEach(add); st.started = true; st.status = r.status; if (r.status === "bot") { var l = r.messages[r.messages.length - 1]; if (l && l.sender === "bot") addActions(); } }
      }).catch(function () { }) : Promise.resolve();
      firstLoad.then(function () { markSeen(); }).then(loadChips).then(function () { scrollDown(); });
    } else { poll(); }
    startPoll();
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { } scrollDown(); }, 60);
  }
  function closePanel() {
    st.open = false; root.setAttribute("data-open", "0"); $("#vh-panel").hidden = true; fab.setAttribute("aria-expanded", "false"); startPoll(); badge();
    try { fab.focus({ preventScroll: true }); } catch (e) { }
  }

  /* ---------- start: only show if the admin has not switched this page off ---------- */
  function init() {
    rpc("help_config", {}).then(function (c) {
      st.cfg = c || {};
      if (c && (c.enabled === false || (c.pages && c.pages[PAGE] === false))) return;
      build(); if (S.had) { startPoll(); setTimeout(poll, 1500); }
    }).catch(function () { build(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
