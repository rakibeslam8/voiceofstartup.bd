/* Voice of Startup Bangladesh — phone number box with a country picker (all countries, Bangladesh first).
   Any <input data-phone> is upgraded automatically: the original input stays in the page (same id, name, form, FormData) but becomes
   hidden and always holds the finished number; a country button + number box are shown instead.
     Bangladesh  -> 01XXXXXXXXX                (same as before, so old data and the bKash flows keep working)
     other       -> +<country code><number>    (international format, no spaces)
   window.VOSB_PHONE.norm(text)  -> the saved form, or null if it is not a valid number   (the database repeats this check: _phone_norm)
   window.VOSB_PHONE.ok(text) / .MSG = [bangla, english] / .scan() / .countries
   Loaded on demand by js/auth.js when a phone box appears (and directly by admin.html). No third-party code, no network calls. */
(function () {
  "use strict";
  if (window.VOSB_PHONE) return;

  /* ISO code : calling code. 193 UN members + Vatican + Palestine + common territories. The first country with a code is the one shown for it (US before CA, RU before KZ). */
  const RAW = "BD:880,AF:93,AL:355,DZ:213,AD:376,AO:244,AG:1268,AR:54,AM:374,AU:61,AT:43,AZ:994,BS:1242,BH:973,BB:1246,BY:375,BE:32,BZ:501,BJ:229,BT:975,BO:591,BA:387,BW:267,BR:55,BN:673,BG:359,BF:226,BI:257,CV:238,KH:855,CM:237,CA:1,CF:236,TD:235,CL:56,CN:86,CO:57,KM:269,CG:242,CD:243,CR:506,CI:225,HR:385,CU:53,CY:357,CZ:420,DK:45,DJ:253,DM:1767,DO:1809,EC:593,EG:20,SV:503,GQ:240,ER:291,EE:372,SZ:268,ET:251,FJ:679,FI:358,FR:33,GA:241,GM:220,GE:995,DE:49,GH:233,GR:30,GD:1473,GT:502,GN:224,GW:245,GY:592,HT:509,HN:504,HU:36,IS:354,IN:91,ID:62,IR:98,IQ:964,IE:353,IL:972,IT:39,JM:1876,JP:81,JO:962,KZ:7,KE:254,KI:686,KP:850,KR:82,KW:965,KG:996,LA:856,LV:371,LB:961,LS:266,LR:231,LY:218,LI:423,LT:370,LU:352,MG:261,MW:265,MY:60,MV:960,ML:223,MT:356,MH:692,MR:222,MU:230,MX:52,FM:691,MD:373,MC:377,MN:976,ME:382,MA:212,MZ:258,MM:95,NA:264,NR:674,NP:977,NL:31,NZ:64,NI:505,NE:227,NG:234,MK:389,NO:47,OM:968,PK:92,PW:680,PA:507,PG:675,PY:595,PE:51,PH:63,PL:48,PT:351,QA:974,RO:40,RU:7,RW:250,KN:1869,LC:1758,VC:1784,WS:685,SM:378,ST:239,SA:966,SN:221,RS:381,SC:248,SL:232,SG:65,SK:421,SI:386,SB:677,SO:252,ZA:27,SS:211,ES:34,LK:94,SD:249,SR:597,SE:46,CH:41,SY:963,TJ:992,TZ:255,TH:66,TL:670,TG:228,TO:676,TT:1868,TN:216,TR:90,TM:993,TV:688,UG:256,UA:380,AE:971,GB:44,US:1,UY:598,UZ:998,VU:678,VE:58,VN:84,YE:967,ZM:260,ZW:263,VA:379,PS:970,TW:886,HK:852,MO:853,XK:383,PR:1787,GL:299,FO:298,GI:350,AW:297,CW:599,BM:1441,KY:1345,NC:687,PF:689,RE:262,GP:590,MQ:596,GF:594,GU:1671,VI:1340,FK:500";
  const C = RAW.split(",").map((x) => { const p = x.split(":"); return { iso: p[0], dial: p[1] }; });
  const BY = {}, DIAL = {};
  C.forEach((c) => { BY[c.iso] = c; if (!(c.dial in DIAL)) DIAL[c.dial] = c; });
  /* national-number length (digits after the country code) for countries where it is fixed or tight; others use the general 6–14 digit rule */
  const LEN = { PK: [10, 10], SG: [8, 8], AE: [8, 9], SA: [8, 9], QA: [8, 8], KW: [8, 8], OM: [8, 8], BH: [8, 8], MY: [8, 10], GB: [9, 10], AU: [9, 9], FR: [9, 9], LK: [9, 9], NP: [8, 10], CN: [10, 12], JP: [9, 10], KR: [8, 10] };
  const KEEP0 = { IT: 1, SM: 1, VA: 1 };      // countries where a leading 0 is part of the number
  const MSG = ["সঠিক ফোন নম্বর দিন — আগে দেশ বেছে নিন, তারপর নম্বর লিখুন।", "Enter a valid phone number — choose the country first, then type the number."];

  const d = (s) => String(s == null ? "" : s).replace(/[০-৯]/g, (c) => String(c.charCodeAt(0) - 2534));
  const clean = (s) => d(s).replace(/[\s().-]/g, "");
  const byDial = (digits) => { for (let n = 4; n >= 1; n--) { const c = DIAL[digits.slice(0, n)]; if (c) return c; } return null; };

  /* saved form of a number, or null. Same rules as the database function _phone_norm. */
  function norm(v) {
    let s = clean(v);
    if (!s) return null;
    if (/^(\+?88)?01[3-9]\d{8}$/.test(s)) return s.replace(/^\+?88/, "");
    if (/^(\+?90|0090)?0?5\d{9}$/.test(s)) return "+90" + s.slice(-10);
    if (/^00[1-9]/.test(s)) s = "+" + s.slice(2);
    if (!/^\+[1-9]\d{6,14}$/.test(s)) return null;
    if (/^\+(880|90)/.test(s)) return null;                       // Bangladesh and Turkey only in their own strict forms (above)
    if (/^\+1/.test(s) && !/^\+1\d{10}$/.test(s)) return null;     // USA, Canada, Caribbean: 10 digits
    if (/^\+91/.test(s) && !/^\+91\d{10}$/.test(s)) return null;   // India: 10 digits
    const c = byDial(s.slice(1)), r = c && LEN[c.iso];
    if (r) { const n = s.length - 1 - c.dial.length; if (n < r[0] || n > r[1]) return null; }
    return s;
  }
  const ok = (v) => norm(v) !== null;

  /* an existing value -> the country and the number part to show */
  function split(v) {
    let s = clean(v);
    if (!s) return { iso: "BD", nat: "" };
    if (/^(\+?88)?01[3-9]\d{8}$/.test(s)) return { iso: "BD", nat: s.replace(/^\+?88/, "") };
    if (/^00[1-9]/.test(s)) s = "+" + s.slice(2);
    if (s[0] === "+") { const c = byDial(s.slice(1)); if (c) return { iso: c.iso, nat: s.slice(1 + c.dial.length) }; }
    return { iso: "BD", nat: s };
  }
  /* country + typed number -> the value to save */
  function compose(iso, nat) {
    nat = d(nat).replace(/[^\d+]/g, "");
    if (!nat) return "";
    if (nat[0] === "+" || /^00/.test(nat)) return nat.replace(/^00/, "+");     // a full number was typed or pasted
    if (iso === "BD") return /^1[3-9]\d{8}$/.test(nat) ? "0" + nat : nat;
    if (!KEEP0[iso]) nat = nat.replace(/^0/, "");
    return "+" + BY[iso].dial + nat;
  }

  const lang = () => { try { return (window.VOSB_UI && window.VOSB_UI.lang) || document.documentElement.lang || "en"; } catch (e) { return "en"; } };
  const L = (bn, en) => (lang() === "bn" ? bn : en);
  const flag = (iso) => String.fromCodePoint.apply(null, iso.split("").map((ch) => 127397 + ch.charCodeAt(0)));
  let dn = null, dnLang = "", list = null;
  const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  /* extra search words (old or everyday names) so "turkey", "uk", "uae", "ivory coast" … are found */
  const ALIAS = { TR: "turkey turkiye", GB: "uk england britain scotland wales united kingdom", US: "usa america united states", AE: "uae emirates dubai abu dhabi", KR: "south korea", KP: "north korea", CI: "ivory coast", CZ: "czech republic czechia", MM: "burma", SZ: "swaziland eswatini", MK: "macedonia", CV: "cape verde", TL: "east timor", CD: "congo drc", CG: "congo brazzaville", PS: "palestine gaza", RU: "russia", VN: "vietnam", BD: "bangladesh বাংলাদেশ", HK: "hong kong", NL: "holland netherlands", MO: "macau", FM: "micronesia", VA: "vatican holy see", LA: "laos", SY: "syria", IR: "iran", BO: "bolivia", VE: "venezuela", TZ: "tanzania", MD: "moldova", BN: "brunei" };
  function names() {
    const lg = lang() === "bn" ? "bn" : "en";
    if (list && dnLang === lg) return list;
    dnLang = lg; let en = null; try { dn = new Intl.DisplayNames([lg], { type: "region" }); en = new Intl.DisplayNames(["en"], { type: "region" }); } catch (e) { dn = null; }
    list = C.map((c) => { let n = c.iso, e = ""; try { n = (dn && dn.of(c.iso)) || c.iso; e = (en && en.of(c.iso)) || ""; } catch (x) {} return { iso: c.iso, dial: c.dial, name: n, key: fold(n + " " + e + " " + (ALIAS[c.iso] || "") + " " + c.iso + " +" + c.dial) }; });
    list.sort((a, b) => (a.iso === "BD" ? -1 : b.iso === "BD" ? 1 : a.name.localeCompare(b.name, lg)));
    return list;
  }

  /* ---------- the country list (one shared panel) ---------- */
  let pop = null, bd = null, popFor = null;
  function closePop() { if (pop) pop.hidden = true; if (bd) bd.hidden = true; if (popFor) popFor.btn.setAttribute("aria-expanded", "false"); popFor = null; }
  function openPop(w) {
    if (popFor === w) return closePop();
    closePop();
    const mk = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
    if (!pop) {
      bd = mk("div", "ph-bd"); bd.hidden = true; bd.addEventListener("click", closePop);
      pop = mk("div", "ph-pop"); pop.hidden = true; pop.setAttribute("role", "dialog");
      const q = mk("input", "ph-q"); q.type = "search"; q.autocomplete = "off"; q.setAttribute("autocapitalize", "off"); q.setAttribute("spellcheck", "false");
      const ul = mk("ul", "ph-l"); ul.setAttribute("role", "listbox");
      pop.append(q, ul); document.body.append(bd, pop);
      q.addEventListener("input", () => paintList(q.value));
      ul.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b && popFor) { const f = popFor; f.pick(b.dataset.i); closePop(); f.nat.focus(); } });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && popFor) { const f = popFor; closePop(); f.btn.focus(); } });
      document.addEventListener("click", (e) => { if (popFor && !pop.contains(e.target) && !popFor.btn.contains(e.target)) closePop(); });
      window.addEventListener("resize", () => { if (popFor) place(); });
    }
    popFor = w; w.btn.setAttribute("aria-expanded", "true");
    pop.querySelector(".ph-q").placeholder = L("দেশ বা কোড খুঁজুন\u2026", "Search country or code\u2026");
    pop.querySelector(".ph-q").value = ""; paintList(""); pop.hidden = false; bd.hidden = false; place();
    if (!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches)) pop.querySelector(".ph-q").focus();
    const cur = pop.querySelector("button[aria-selected=true]"); if (cur) cur.scrollIntoView({ block: "nearest" });
  }
  function place() {
    const r = popFor.btn.getBoundingClientRect(), small = window.innerWidth <= 600;
    pop.classList.toggle("ph-sheet", small); bd.classList.toggle("ph-sheet", small);
    if (small) { pop.style.top = pop.style.left = pop.style.width = pop.style.maxHeight = ""; return; }
    const w = Math.max(300, r.width), left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    pop.style.width = w + "px"; pop.style.left = left + window.scrollX + "px";
    const below = window.innerHeight - r.bottom, up = below < 320 && r.top > below;
    pop.style.top = (up ? r.top - Math.min(340, r.top - 8) - 4 : r.bottom + 4) + window.scrollY + "px";
    pop.style.maxHeight = Math.max(220, up ? r.top - 16 : below - 16) + "px";
  }
  function paintList(q) {
    q = fold(String(q || "").trim()).replace(/^\+/, "");
    const ul = pop.querySelector(".ph-l"), cur = popFor && popFor.iso, a = names().map((c, i) => [c, i]).filter((x) => !q || x[0].key.includes(q) || x[0].dial.startsWith(q));
    ul.innerHTML = a.length ? a.map((x) => `<li><button type="button" data-i="${x[0].iso}" role="option" aria-selected="${x[0].iso === cur}"><span class="ph-f" aria-hidden="true">${flag(x[0].iso)}</span><span class="ph-nm"></span><span class="ph-dc">+${x[0].dial}</span></button></li>`).join("") : `<li class="ph-none"></li>`;
    const nm = ul.querySelectorAll(".ph-nm"); a.forEach((x, i) => { nm[i].textContent = x[0].name; });
    const none = ul.querySelector(".ph-none"); if (none) none.textContent = L("কিছু পাওয়া যায়নি", "No match");
  }

  /* ---------- upgrade one input ---------- */
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  function upgrade(orig) {
    if (orig.dataset.phoneReady) return;
    orig.dataset.phoneReady = "1";
    const wrap = document.createElement("div"); wrap.className = "ph-w";
    const btn = document.createElement("div"); btn.className = "ph-c"; btn.tabIndex = 0; btn.setAttribute("role", "button"); btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");   /* a div, not a button: inside a <label> a button would grab the label's clicks */
    const nat = document.createElement("input"); nat.type = "tel"; nat.className = (orig.className ? orig.className + " " : "") + "ph-n"; nat.inputMode = "tel"; nat.autocomplete = "tel-national"; nat.maxLength = 18;
    nat.id = orig.id ? orig.id + "-n" : ""; if (!nat.id) nat.removeAttribute("id");
    const lab = orig.id && document.querySelector('label[for="' + orig.id + '"]'); if (lab) nat.setAttribute("aria-label", lab.textContent.replace(/[*]/g, "").trim()); else if (orig.getAttribute("aria-label")) nat.setAttribute("aria-label", orig.getAttribute("aria-label"));
    wrap.append(btn, nat);
    const w = { iso: "BD", btn, nat, pick: null };
    const paintBtn = () => {
      const nmv = (names().find((x) => x.iso === w.iso) || {}).name || w.iso;
      btn.innerHTML = `<span class="ph-f" aria-hidden="true">${flag(w.iso)}</span><span class="ph-dc">+${BY[w.iso].dial}</span><i aria-hidden="true">\u25BE</i>`;
      btn.setAttribute("aria-label", L("দেশ: ", "Country: ") + nmv + " +" + BY[w.iso].dial);
      nat.placeholder = w.iso === "BD" ? "01XXXXXXXXX" : w.iso === "TR" ? "5XX XXX XX XX" : L("ফোন নম্বর", "Phone number");
    };
    const push = (fire) => {
      const v = compose(w.iso, nat.value);
      desc.set.call(orig, v);
      wrap.classList.toggle("ph-bad", !!v && !ok(v) && nat.dataset.t === "1");
      if (fire) { orig.dispatchEvent(new Event("input", { bubbles: true })); }
    };
    const show = (v) => { const s = split(v); w.iso = s.iso; nat.value = s.nat; paintBtn(); };
    w.pick = (iso) => { if (!BY[iso]) return; w.iso = iso; paintBtn(); nat.dataset.t = "1"; push(true); orig.dispatchEvent(new Event("change", { bubbles: true })); };
    btn.addEventListener("click", (e) => { e.preventDefault(); openPop(w); });   // preventDefault: a surrounding <label> must not forward this click to the number box (it would close the list)
    btn.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") { e.preventDefault(); openPop(w); } });
    nat.addEventListener("input", () => {
      const raw = nat.value.trim();
      if (/^(\+|00)/.test(raw.replace(/\s/g, ""))) { const s = split(raw.replace(/\s/g, "")); w.iso = s.iso; if (s.nat !== raw) nat.value = s.nat; paintBtn(); }   // a full number was typed or pasted: switch the country
      push(true);
    });
    nat.addEventListener("blur", () => { nat.dataset.t = "1"; push(false); orig.dispatchEvent(new Event("change", { bubbles: true })); });
    /* the page still talks to the original input */
    orig.focus = () => nat.focus();
    Object.defineProperty(orig, "value", { configurable: true, get() { return desc.get.call(orig); }, set(v) { desc.set.call(orig, v); show(v); } });
    const f = orig.form; if (f) f.addEventListener("reset", () => setTimeout(() => show(desc.get.call(orig)), 0));
    orig.insertAdjacentElement("afterend", wrap);
    orig.type = "hidden";
    show(desc.get.call(orig));
  }

  function css() {
    if (document.querySelector('link[data-phone-css]')) return;
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/css/phone.css?v=20261216p"; l.setAttribute("data-phone-css", "1"); document.head.appendChild(l);
  }
  let busy = false;
  function scan() {
    if (busy) return; busy = true;
    try { const a = document.querySelectorAll("input[data-phone]:not([data-phone-ready])"); if (a.length) { css(); a.forEach(upgrade); } } finally { busy = false; }
  }
  window.VOSB_PHONE = { norm, ok, split, compose, scan, MSG, countries: C };
  scan();
  new MutationObserver(() => scan()).observe(document.documentElement, { childList: true, subtree: true });
})();
