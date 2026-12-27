/* Voice of Startup Bangladesh — /pr monthly subscription plans.
   Loaded BEFORE pr.js; it talks to pr.js through window.VOSB_PR (order-form pieces, calendar, payment box) and pr.js calls window.VOSB_PRSUBS (button, section, views).
   Everything that matters is enforced by the database: get_pr_plans, get_pr_slots_sub, sub_subscribe, sub_pay, sub_renew, sub_cancel_period, sub_my, sub_book_item
   (plan prices, seats, quotas, ownership, TrxID checks, and the calendar — subscribers see the same always-booked window as normal buyers, with their own seats per day).
   This screen only collects and displays. Nothing is charged automatically: every month is paid by bKash and checked by the VOSB team. */
(function () {
  "use strict";
  if (!document.body || document.body.dataset.page !== "pr") return;
  const P = () => window.VOSB_PR;
  const S = { plans: null, on: false, cfg: {}, ccfg: {}, cust: null, cP: null, cdone: null, cask: null, my: null, myErr: "", myP: null, payFor: null, pmsg: "", pbusy: false, done: null, bdone: null, cancelAsk: null };
  const root = () => document.getElementById("app");
  const todayD = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);   // Dhaka date (UTC+6)
  const dl = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);
  const ALIVE = ["pending", "active", "paused"];
  const SKEL = `<div class="ac-skel" aria-hidden="true"></div><div class="ac-skel" aria-hidden="true"></div>`;

  /* wording for the new database error codes (pr.js shows F.ERR[code]) */
  Object.assign((window.VOSB_PRF || {}).ERR || {}, {
    pay_required: ["সাবস্ক্রাইব করতে পেমেন্টের তথ্য (নম্বর ও TrxID) দিন।", "Please enter your payment details (number and TrxID) to subscribe."],
      months_invalid: ["এই মাসের অপশনটি এখন নেই — পেজ রিফ্রেশ করে আবার বেছে নিন।", "That number of months is not available — refresh the page and choose again."],
      sub_exists: ["এই প্ল্যান আপনার আগেই আছে — “আমার সাবস্ক্রিপশন” থেকে নবায়ন বা ব্যবহার করুন।", "You already have this plan — manage or renew it in “My subscription”."],
    sold_out: ["এই প্ল্যানের সব সিট এখন নেওয়া হয়ে গেছে।", "All seats of this plan are taken right now."],
    plan_unavailable: ["এই প্ল্যান এখন পাওয়া যাচ্ছে না।", "This plan is not available right now."],
    subs_off: ["সাবস্ক্রিপশন এখন বন্ধ আছে।", "Subscriptions are switched off right now."],
    sub_not_active: ["সাবস্ক্রিপশন এখন সক্রিয় নয়।", "Your subscription is not active."],
    period_over: ["এই মাসের মেয়াদ শেষ বা এখনো শুরু হয়নি — নবায়ন করুন বা মেয়াদ দেখুন।", "This month has ended or not started yet — renew or check your dates."],
    not_in_plan: ["এই আইটেম আপনার প্ল্যানে নেই।", "This item is not part of your plan."],
    quota_left: ["এই আইটেমের জন্য এতগুলো বাকি নেই — সংখ্যা কমান।", "Not that many of this item are left — reduce the number."],
    qty_invalid: ["সংখ্যা সঠিক নয়।", "That number is not valid."],
    custom_off: ["কাস্টম প্ল্যান এখন বন্ধ আছে।", "The custom plan is not available right now."],
    request_open: ["আপনার একটি কাস্টম অনুরোধ আগেই চলছে — “আমার সাবস্ক্রিপশন” দেখুন।", "You already have an open custom plan request — see it in “My subscription”."],
    quote_expired: ["এই দামের মেয়াদ শেষ — হেল্প চ্যাটে লিখুন বা নতুন অনুরোধ পাঠান।", "This price has expired — write to us in the help chat or send a new request."],
    quote_missing: ["এই কোটেশনটি আর পাওয়া যাচ্ছে না — পেজ রিফ্রেশ করুন।", "This quote is no longer available — refresh the page."],
    items_invalid: ["তালিকাটি সঠিক নয় — প্রতিটির সংখ্যা ১ থেকে ৯৯, সর্বোচ্চ ১২টি সেবা।", "Please check your list — each number from 1 to 99, up to 12 services."],
  });

  /* ---------- data ---------- */
  function loadMy() {   // one request at a time: a second caller waits for the first (never returns early, or the view would redraw in a loop)
    if (S.myP) return S.myP;
    const p = P();
    S.myP = (async () => {
      try { S.my = await p.rpc("sub_my"); S.myErr = ""; } catch (e) { S.myErr = p.friendly(e); if (!S.my) S.my = []; }
      S.myP = null;
    })();
    return S.myP;
  }
  function loadCust() {   // the signed-in person's custom plan requests (one request at a time, like loadMy)
    if (S.cP) return S.cP;
    const p = P();
    S.cP = (async () => { try { S.cust = await p.rpc("custom_my"); } catch (e) { if (!S.cust) S.cust = []; } S.cP = null; })();
    return S.cP;
  }
  const ensureData = () => { const w = []; if (S.my == null) w.push(loadMy()); if (S.cust == null) w.push(loadCust()); return w.length ? Promise.all(w) : null; };
  async function load() {
    const p = P();
    try { const r = await p.rpc("get_pr_plans"); S.on = !!(r && r.enabled); S.cfg = (r && r.settings) || {}; S.plans = (r && r.plans) || []; S.ccfg = (r && r.custom) || {}; } catch (e) { S.on = false; S.plans = S.plans || []; }
    if (p.A().isIn()) await Promise.all([loadMy(), loadCust()]); else { S.my = null; S.cust = null; }
  }
  async function reloadSlots() {
    const p = P();
    try { p.st.subSl = await p.rpc("get_pr_slots_sub"); } catch (e) { p.st.subSl = { groups: {} }; }
    if (p.st.o && p.st.o.sub) { if (p.$("#pr-cal")) p.refreshCal(); else p.render(true); }
  }

  /* ---------- helpers ---------- */
  const unl = (i) => i.qty == null;   // no number = unlimited
  const worth = (pl) => ((pl.items || []).some(unl) ? 0 : (pl.items || []).reduce((a, i) => a + (Number(i.price) > 0 && i.svc !== "funding_listing" ? Number(i.price) * i.qty : 0), 0));
  /* "Company listing for funding" is shown as a ✓ benefit line (not as a numbered item); the plan still stores it as an item so the member can claim the free code */
  const FL = "funding_listing";
  const perkLi = (t) => `<li class="perk"><i aria-hidden="true">✓</i><span>${P().esc(t)}</span></li>`;
  const listingLine = (i) => {
    const { T, nd, money } = P(), fee = Number((S.cfg || {}).listing_fee) || 0, q = i.qty == null ? 0 : Number(i.qty), n = nd(q);
    const bn = q ? `${n}টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং` : "ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং ফ্রি", en = q ? `${q} company listing${q > 1 ? "s" : ""} for funding — free` : "Company listings for funding — free";
    return perkLi(T(bn + (fee ? ` (সাধারণ মূল্য ${money(fee)})` : ""), en + (fee ? ` (normally ${money(fee)})` : "")));
  };
  const itemsLi = (pl) => (pl.items || []).filter((i) => i.svc !== FL).map((i) => `<li><i aria-hidden="true">${P().esc(i.icon || "📣")}</i><span><b>${qtxt(i)}</b> ${P().esc(P().T(i.name_bn, i.name_en))}</span></li>`).join("")
    + (pl.items || []).filter((i) => i.svc === FL).map(listingLine).join("");
  const qtxt = (i) => (unl(i) ? P().T("আনলিমিটেড", "Unlimited") : P().nd(i.qty));
  const myFor = (key) => (S.my || []).find((x) => x.plan_key === key && ALIVE.includes(x.status));
  const svcName = (k, m) => { const p = P(), s = p.svcByKey(k) || (m && m[k]); return s ? p.T(s.name_bn, s.name_en) : k; };
  const svcIcon = (k, m) => { const s = P().svcByKey(k) || (m && m[k]); return (s && s.icon) || "📣"; };
  /* multi-month pay: pl.bulk = [{months, percent}] — the database re-checks every price (sub_quote / sub_subscribe / sub_renew) */
  const bulkOf = (pl, m) => (pl.bulk || []).find((b) => Number(b.months) === m);
  const monthsPrice = (pl, m) => { const b = m > 1 ? bulkOf(pl, m) : null, pct = b ? Number(b.percent) || 0 : 0; return Math.round((Number(pl.price) || 0) * m * (100 - pct) / 100); };
  const mTxt = (m) => { const { T, nd } = P(); return T(`${nd(m)} মাস`, `${m} month${m === 1 ? "" : "s"}`); };
  const bulkLine = (pl) => { const b = (pl.bulk || []).slice().sort((x, y) => x.months - y.months); if (!b.length || Number(pl.days) !== 30) return ""; const { T, nd } = P(), top = Math.max.apply(null, b.map((x) => Number(x.percent) || 0)); return `<p class="pr-plan-bulk">💰 ${T(`${b.map((x) => nd(x.months)).join(" / ")} মাস একসাথে নিলে ${nd(top)}% পর্যন্ত ছাড়`, `Pay ${b.map((x) => x.months).join(" / ")} months at once — up to ${top}% off`)}</p>`; };
  function monthsPicker(pl, o) {
    const { T, esc, money, nd } = P(), list = [1].concat((pl.bulk || []).map((b) => Number(b.months)).sort((x, y) => x - y));
    if (list.length < 2) return "";
    return `<fieldset class="pr-months"><legend>${T("কত মাসের জন্য?", "How many months?")}</legend><div class="pr-mrow" role="radiogroup">${list.map((m) => { const b = bulkOf(pl, m), on = (o.months || 1) === m; return `<button type="button" class="pr-mopt${on ? " on" : ""}" role="radio" aria-checked="${on}" data-sub-act="months" data-m="${m}"><b>${mTxt(m)}</b><span>${money(monthsPrice(pl, m))}</span>${b ? `<em>${T(`${nd(b.percent)}% ছাড়`, `${b.percent}% off`)}</em>` : ""}</button>`; }).join("")}</div></fieldset>`;
  }
  const perLabel = (pl) => { const T = P().T; return Number(pl.days) === 30 ? T("/ মাস", "/ month") : T(`/ ${P().nd(pl.days)} দিন`, `/ ${pl.days} days`); };

  /* ---------- hero button + plans section (below the packages) ---------- */
  function ctaHtml() {
    if (!S.on || !(S.plans || []).length) return "";
    const p = P(), { T, money, esc, A, nd } = p;
    const min = Math.min.apply(null, S.plans.map((x) => Number(x.price) || 0));
    const lbl = T(S.cfg.btn_bn || "মাসিক প্যাকেজ দেখুন", S.cfg.btn_en || "View monthly plans") + (S.cfg.btn_price !== true ? "" : " · " + T(money(min) + " থেকে", "from " + money(min)));
    const IC = window.VOSB_PRIC || {};
    const mine = (S.my || []).filter((x) => ALIVE.includes(x.status)).length + (S.cust || []).filter((c) => c.status === "requested" || c.status === "quoted").length;
    return `<a class="btn btn-outline pr-subbtn" href="#subscription">${IC.plans || "✨"}<span>${esc(lbl)}</span></a>` + (A().isIn() && mine ? `<a class="btn btn-outline" href="#subs">${IC.mysub || ""}<span>${T("আমার সাবস্ক্রিপশন", "My subscription")}</span> <span class="ac-count">${nd(mine)}</span></a>` : "");
  }
  function planCard(pl) {
    const { T, esc, money, nd } = P();
    const w = worth(pl), save = w > pl.price && w > 0 ? Math.round((1 - pl.price / w) * 100) : 0;
    const mine = myFor(pl.key), out = pl.seats != null && pl.seats_left === 0 && !mine;
    const items = itemsLi(pl);
    const perks = (pl.perks || []).map((x) => `<li class="perk"><i aria-hidden="true">✓</i><span>${esc(T(x.bn, x.en))}</span></li>`).join("");
    const badge = T(pl.badge_bn, pl.badge_en);
    const seats = pl.seats == null ? "" : out ? `<span class="pr-badge out">${T("সব সিট শেষ", "Sold out")}</span>` : `<span class="pr-badge ${pl.seats_left <= 3 ? "hot" : "cal"}">${pl.seats_left <= 3 ? "🔥 " : ""}${T(`${nd(pl.seats_left)}টি সিট বাকি`, `${pl.seats_left} seat${pl.seats_left === 1 ? "" : "s"} left`)}</span>`;
    const btn = mine ? `<a class="btn btn-outline" href="#subs">✓ ${T("চালু আছে — দেখুন", "You have this — manage")}</a>`
      : out ? `<button type="button" class="btn btn-outline" disabled>${T("সিট নেই", "No seats left")}</button>`
      : `<button type="button" class="btn btn-orange" data-sub-plan="${esc(pl.key)}">${T("সাবস্ক্রাইব করুন", "Subscribe")}</button>`;
    return `<article class="pr-card pr-plan${pl.popular ? " pop" : ""}"><div class="pr-card-top"><span class="pr-ic" aria-hidden="true">🗓️</span><span class="pr-badges">${badge ? `<span class="pr-badge">${esc(badge)}</span>` : pl.popular ? `<span class="pr-badge">${T("জনপ্রিয়", "Popular")}</span>` : ""}${seats}</span></div>
      <h3>${esc(T(pl.name_bn, pl.name_en))}</h3>${T(pl.tag_bn, pl.tag_en) ? `<p class="pr-plan-tag">${esc(T(pl.tag_bn, pl.tag_en))}</p>` : ""}
      <div class="pr-price"><b>${money(pl.price)}</b><span>${perLabel(pl)}</span></div>
      ${bulkLine(pl)}
      ${save ? `<p class="pr-plan-worth">${T("আলাদা কিনলে", "Bought one by one")} <s>${money(w)}</s> · <b>${T(`${nd(save)}% সাশ্রয়`, `Save ${save}%`)}</b></p>` : ""}
      <ul class="pr-plan-items">${items}${perks}</ul>${btn}${P().proofBtn ? P().proofBtn() : ""}</article>`;
  }
  /* the REAL number of subscribers this month (paid plan months that start this month), shown only once it reaches the owner's "show from" number */
  function seatLine(c) {
    const st = c.seats || {}, n = Number(st.booked) || 0, from = Number(st.show_from) || 0;
    if (!(from > 0) || n < from) return "";
    const { T, nd, esc } = P();
    return `<p class="pr-seats"><span aria-hidden="true">🔥</span> <b>${esc(T("এই মাসে " + nd(n) + " জন সাবস্ক্রাইবার", n + (n === 1 ? " subscriber" : " subscribers") + " this month"))}</b></p>`;
  }
  function sectionHtml() {
    if (!S.on || !(S.plans || []).length) return "";
    const { T, esc } = P(), c = S.cfg || {};
    const rules = (LG() === "bn" ? c.rules_bn : c.rules_en) || [];
    return `<section class="pr-sec" id="subscription" aria-labelledby="pr-h-sub"><div class="pr-sec-h"><h2 id="pr-h-sub">${esc(T(c.title_bn || "মাসিক সাবস্ক্রিপশন", c.title_en || "Monthly plans"))}</h2>${T(c.intro_bn, c.intro_en) ? `<p>${esc(T(c.intro_bn, c.intro_en))}</p>` : ""}${seatLine(c)}</div>
      <div class="pr-plans">${S.plans.map(planCard).join("")}</div>
      ${customBand()}
      ${rules.length ? `<ul class="pr-plan-rules">${rules.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}</section>`;
  }
  const LG = () => (P().U().lang === "bn" ? "bn" : "en");

  /* ---------- views ---------- */
  function render(r, changed) {
    const p = P();
    if (changed) { S.done = null; S.bdone = null; S.cdone = null; S.cask = null; S.pmsg = ""; S.payFor = null; S.cancelAsk = null; if (r.v === "subs") S.my = null; if (r.v === "subs" || r.v === "custom" || r.v === "custompay") S.cust = null; }
    if (r.v !== "subbook") p.st.subSl = null;
    if (S.plans == null) { root().innerHTML = SKEL; return; }
    if (r.v === "subs") return viewSubs();
    if (r.v === "custom") return viewCustom();
    if (r.v === "custompay") return viewCustomPay(r.key);
    if (r.v === "subscribe") return viewSubscribe(r.key);
    return viewBook(r.key);
  }
  const gone = (msg) => { const { T } = P(); return `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🔎</div><p>${T(msg[0], msg[1])}</p><p><a class="btn btn-orange" href="#subscription">${T("প্ল্যান দেখুন", "See the plans")}</a></p></div>`; };

  /* ----- My subscription ----- */
  function viewSubs() {
    const w = ensureData(); if (w) { root().innerHTML = SKEL; w.then(() => P().render(true)); return; }
    root().innerHTML = subsHtml();
  }
  function subState(sub) {
    const today = todayD(), per = sub.periods || [], ver = per.filter((x) => x.pay_status === "verified");
    const cur = ver.find((x) => x.start <= today && today <= x.end);
    const nxt = ver.filter((x) => x.start > today).sort((a, b) => (a.start < b.start ? -1 : 1))[0];
    const due = per.find((x) => x.pay_status !== "verified");
    const lastEnd = ver.map((x) => x.end).sort().pop();
    return { today, cur, nxt, due, lastEnd, expired: !cur && !nxt && !!lastEnd };
  }
  /* A subscriber with an active month that still has room for this service orders it for ৳0 through the subscription;
     once the limit is used up (or the service is not in the plan) the normal price and normal order form show again. */
  function offerFor(key) {
    if (!S.on || !S.my || !S.my.length || !P().A().isIn()) return null;
    let best = null;
    for (const sub of S.my) {
      if (sub.status !== "active") continue;
      const cur = subState(sub).cur; if (!cur) continue;
      const it = (cur.items || []).find((i) => i.svc === key); if (!it) continue;
      const left = it.qty == null ? null : Number(it.qty) - (Number((cur.used || {})[key]) || 0);
      if (left != null && left <= 0) continue;
      if (!best || left == null || (best.left != null && left > best.left)) best = { period: cur.id, left, plan: sub.plan_key };
      if (left == null) break;
    }
    return best;
  }
  function statePill(sub, s) {
    if (sub.status === "cancelled") return ["bad", "বাতিল", "Cancelled"];
    if (sub.status === "paused") return ["wait", "পজ করা আছে", "Paused"];
    if (!s.lastEnd) return s.due && s.due.pay_status === "pending" ? ["wait", "পেমেন্ট যাচাই চলছে", "Checking payment"] : ["draft", "পেমেন্ট বাকি", "Payment due"];
    if (s.cur) return ["ok", "সক্রিয়", "Active"];
    if (s.nxt) return ["ok", "শিগগিরই শুরু", "Starts soon"];
    return ["warn", "মেয়াদ শেষ", "Expired"];
  }
  function listingRow(sub, cur, i) {
    const { T, esc, nd } = P(), m = cur.svcs, used = (cur.used || {}).funding_listing || 0, u = unl(i), left = u ? Infinity : Math.max(i.qty - used, 0), pct = u ? 0 : Math.min(100, Math.round((used / i.qty) * 100));
    const codes = (cur.listing_codes || []).map((c) => `<div class="pr-lcode"><b>${esc(c.code)}</b> <small class="muted">${c.used ? T("ব্যবহৃত", "Used") : T("ব্যবহার করা হয়নি", "Not used yet")}</small></div>`).join("");
    const busy = S.lbusy === cur.id;
    const act = sub.status !== "active" ? "" : left > 0 ? `<button type="button" class="btn btn-orange ac-sm" data-sub-act="claim-listing" data-id="${esc(cur.id)}"${busy ? " disabled" : ""}>${busy ? T("অপেক্ষা করুন…", "Please wait…") : T("ফ্রি লিস্টিং কোড নিন", "Get my free listing code")}</button>` : "";
    const how = codes ? `<p class="muted pr-lhow">${T("কোডটি কপি করে ", "Copy the code, then ")}<a href="/list-your-company">${T("কোম্পানি লিস্ট করুন", "list your company")}</a>${T(" পেজে পেমেন্টের ধাপে কুপন বক্সে দিন — ফি ৳০ হবে।", " and paste it in the coupon box at the payment step — the fee becomes ৳0.")}</p>` : "";
    return `<div class="pr-use"><div class="pr-use-top"><span><i aria-hidden="true">${esc(svcIcon("funding_listing", m))}</i> ${esc(svcName("funding_listing", m))}</span><b>${u ? `${nd(used)} ${T("ব্যবহৃত · আনলিমিটেড", "used · Unlimited")}` : `${nd(used)} / ${nd(i.qty)}`}</b></div>${u ? "" : `<div class="pr-meter" role="img" aria-label="${nd(used)} / ${nd(i.qty)}"><span style="width:${pct}%"></span></div>`}${codes}${S.lmsg && S.lbusy == null && S.lmsgFor === cur.id ? `<div class="pr-cmsg err" role="status">${esc(S.lmsg)}</div>` : ""}${how}<div class="pr-use-act">${act}</div></div>`;
  }
  function useRows(sub, cur) {
    const { T, esc, nd } = P();
    return (cur.items || []).map((i) => {
      if (i.svc === "funding_listing") return listingRow(sub, cur, i);
      const used = (cur.used || {})[i.svc] || 0, u = unl(i), left = u ? Infinity : Math.max(i.qty - used, 0), pct = u ? 0 : Math.min(100, Math.round((used / i.qty) * 100));
      const act = sub.status !== "active" ? "" : left > 0 ? `<a class="btn btn-orange ac-sm" href="#subbook/${encodeURIComponent(cur.id)}/${encodeURIComponent(i.svc)}">${T("বুক করুন", "Book")}${u ? "" : ` · ${nd(left)} ${T("বাকি", "left")}`}</a>` : `<small class="muted">${T("সব ব্যবহার হয়েছে", "All used")}</small>`;
      return `<div class="pr-use"><div class="pr-use-top"><span><i aria-hidden="true">${esc(svcIcon(i.svc, cur.svcs))}</i> ${esc(svcName(i.svc, cur.svcs))}</span><b>${u ? `${nd(used)} ${T("ব্যবহৃত · আনলিমিটেড", "used · Unlimited")}` : `${nd(used)} / ${nd(i.qty)}`}</b></div>${u ? "" : `<div class="pr-meter" role="img" aria-label="${nd(used)} / ${nd(i.qty)}"><span style="width:${pct}%"></span></div>`}<div class="pr-use-act">${act}</div></div>`;
    }).join("");
  }
  async function claimListing(id) {
    const p = P(); if (S.lbusy) return;
    S.lbusy = id; S.lmsg = ""; p.render(true);
    try { await p.rpc("sub_claim_listing", { p_period: id }); S.my = null; await loadMy(); S.lbusy = null; }
    catch (e) { S.lbusy = null; S.lmsg = /quota_left/.test(String((e && e.message) || e)) ? p.T("এই মাসের ফ্রি লিস্টিং আপনি আগেই নিয়ে নিয়েছেন।", "You have already claimed your free listing for this plan.") : (p.prErr ? p.prErr(e) : p.friendly(e)); S.lmsgFor = id; }
    p.render(true);
  }
  function periodCouponBox(due) {
    const { T, esc, money } = P(), has = !!due.coupon;
    return `<div class="pr-coupon"><label for="sub-pcpn">${T("কুপন কোড", "Coupon code")}</label><div class="pr-coupon-row"><input id="sub-pcpn" type="text" maxlength="30" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${T("যদি থাকে", "If you have one")}" value="${esc(due.coupon || "")}"${has ? " readonly" : ""}>
      ${has ? `<button type="button" class="btn btn-outline ac-sm" data-sub-act="pcpn-off" data-id="${esc(due.id)}"${S.cbusy ? " disabled" : ""}>${T("সরান", "Remove")}</button>` : `<button type="button" class="btn btn-outline ac-sm" data-sub-act="pcpn-on" data-id="${esc(due.id)}"${S.cbusy ? " disabled" : ""}>${S.cbusy ? "…" : "Apply"}</button>`}</div>
      <div class="pr-cmsg ${has ? "ok" : S.pcmsg ? "err" : ""}" role="status">${has ? T("✓ কুপন প্রয়োগ হয়েছে", "✓ Coupon applied") + " · − " + money(due.discount) : esc(S.pcmsg || "")}</div></div>`;
  }
  function payBlock(due, sub) {
    const p = P(), { T, esc, money } = p;
    if (due.pay_status === "pending") return `<div class="ac-note"><b>${T("পেমেন্ট যাচাই চলছে", "Checking your payment")}</b> · TrxID <b>${esc(due.trx_id || "")}</b> — ${T("নিশ্চিত হলে নোটিফিকেশন পাবেন।", "you will be notified once it is confirmed.")}</div>`;
    const rej = due.pay_status === "rejected";
    const open = S.payFor === due.id;
    return `${rej ? `<div class="ac-note bad"><b>${T("পেমেন্ট গৃহীত হয়নি", "Payment not accepted")}</b>${due.admin_note ? ": " + esc(due.admin_note) : ""} ${T("সঠিক তথ্য দিয়ে আবার দিন।", "Please send the correct details again.")}</div>` : `<div class="ac-note">${sub.status === "pending" ? T("পেমেন্ট করলেই প্ল্যান চালু হবে।", "Your plan starts once you pay.") : T("এই মাসের পেমেন্ট বাকি।", "This month’s payment is due.")} <b>${money(due.price)}</b>${due.coupon ? ` <small>(${T("কুপন", "coupon")} ${esc(due.coupon)} − ${money(due.discount)})</small>` : ""}</div>`}
      ${open ? `<div class="pr-payin"><h4>${T("পেমেন্ট", "Payment")} · ${money(due.price)}</h4>${periodCouponBox(due)}${p.payBox(due.price)}<div class="ac-msg ${S.pmsg ? "err" : ""}" id="sub-pmsg" role="alert">${esc(S.pmsg)}</div><div class="ac-acts"><button type="button" class="btn btn-orange" data-sub-paysub="${esc(due.id)}"${S.pbusy ? " disabled" : ""}>${S.pbusy ? T("জমা হচ্ছে…", "Saving…") : T("পেমেন্ট নিশ্চিত করুন", "Confirm payment")}</button><button type="button" class="btn btn-outline" data-sub-act="payclose">${T("বন্ধ করুন", "Close")}</button></div></div>`
        : `<div class="ac-acts"><button type="button" class="btn btn-orange ac-sm" data-sub-payfor="${esc(due.id)}">${T("এখন পেমেন্ট করুন", "Pay now")}</button>${S.cancelAsk === due.id ? `<button type="button" class="btn btn-outline ac-sm ac-danger" data-sub-cancelp="${esc(due.id)}">${T("হ্যাঁ, বাতিল", "Yes, cancel")}</button><button type="button" class="btn btn-outline ac-sm" data-sub-act="cancelno">${T("না", "No")}</button>` : `<button type="button" class="btn btn-outline ac-sm" data-sub-askcancel="${esc(due.id)}">${T("এই অনুরোধ বাতিল", "Cancel this request")}</button>`}</div>`}`;
  }
  function subCard(sub) {
    const p = P(), { T, esc, money, nd, fmtD, pill, F } = p, s = subState(sub), br = sub.brief || {};
    const remind = Number((S.cfg || {}).remind_days) || 5;
    const left = s.cur ? dl(s.today, s.cur.end) : null;
    const mo = s.cur && s.cur.monthly && Number(s.cur.m_of) > 1 ? s.cur : null; /* monthly pack: this month's own window */
    const mleft = mo ? dl(s.today, mo.m_end) : null, mlast = mo ? Number(mo.m_idx) >= Number(mo.m_of) - 1 : false;
    const nxtTxt = mo && !mlast && Array.isArray(mo.m_next) && mo.m_next.length ? mo.m_next.map((i) => (i.qty == null ? T("আনলিমিটেড ", "Unlimited ") : `${nd(Number(i.qty))} × `) + svcName(i.svc, mo.svcs)).join(", ") : "";
    /* monthly pack: month steps, expiry banner and a whole-pack summary (all numbers come from the database) */
    const addD = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    let mpTop = "", mpPack = "";
    if (mo) {
      const mN = Number(mo.m_of), mi = Number(mo.m_idx), md = Math.max(1, Math.floor(Number(s.cur.days) / mN));
      const mon = Array.from({ length: mN }, (_, k) => { const st = addD(s.cur.start, k * md); return { k, st, en: k === mN - 1 ? s.cur.end : addD(st, md - 1) }; });
      const lab = (k) => T(`${nd(k + 1)} নং মাস`, `Month ${k + 1}`);
      const steps = mN <= 4
        ? `<ol class="pr-mp-steps" style="--n:${mN}">${mon.map((m) => `<li class="pr-mp-step ${m.k < mi ? "done" : m.k === mi ? "now" : "next"}"${m.k === mi ? ' aria-current="step"' : ""}><span class="pr-mp-tag">${m.k < mi ? "✓" : m.k === mi ? T("এখন", "Now") : m.k === mi + 1 ? T("পরে", "Next") : ""}</span><b>${lab(m.k)}</b><small>${esc(fmtD(m.st, false))} – ${esc(fmtD(m.en, false))}</small></li>`).join("")}</ol>`
        : `<div class="pr-mp-ticks" aria-hidden="true">${mon.map((m) => `<i class="${m.k < mi ? "done" : m.k === mi ? "now" : ""}"></i>`).join("")}</div><p class="pr-mp-cap"><b>${lab(mi)}</b> ${T(`/ ${nd(mN)} · ${fmtD(mo.m_start, false)} – ${fmtD(mo.m_end, false)}`, `of ${mN} · ${fmtD(mo.m_start, false)} – ${fmtD(mo.m_end, false)}`)}</p>`;
      const daysTxt = mleft === 0 ? T("আজ শেষ দিন", "Last day today") : T(`${nd(mleft)} দিন বাকি`, `${mleft} day${mleft === 1 ? "" : "s"} left`);
      const expTxt = mlast ? T(`প্যাকের শেষে (<b>${esc(fmtD(mo.m_end, false))}</b>) বাকি আইটেম বাতিল হবে।`, `Unused items expire when your pack ends on <b>${esc(fmtD(mo.m_end, false))}</b>.`) : T(`এই মাসের বাকি আইটেম <b>${esc(fmtD(mo.m_end, false))}</b> তারিখে বাতিল হবে।`, `Unused items of this month expire on <b>${esc(fmtD(mo.m_end, false))}</b>.`);
      mpTop = `<div class="pr-mp">${steps}<div class="pr-mp-note"><i aria-hidden="true">⏳</i><div><b>${daysTxt}</b> · ${expTxt}${nxtTxt ? `<span class="pr-mp-next">${T(`পরের মাস (${esc(fmtD(mo.m_next_start, false))}): ${esc(nxtTxt)}`, `Next month (${esc(fmtD(mo.m_next_start, false))}): ${esc(nxtTxt)}`)}</span>` : ""}</div></div><h4 class="pr-mp-h">${T("এই মাসের আইটেম", "This month's items")}</h4></div>`;
      if (Array.isArray(mo.m_pack) && mo.m_pack.length) {
        mpPack = `<section class="pr-mp-pack" aria-label="${T("পুরো প্যাক", "Whole pack")}"><h4>${T(`পুরো প্যাক · ${nd(mN)} মাস`, `Whole pack · ${mN} months`)}</h4><div class="pr-mp-rows">${mo.m_pack.map((i) => {
          const u = Number(i.used) || 0, x = Number(i.expired) || 0, unlim = i.qty == null, q = Number(i.qty) || 0, togo = Math.max(q - u - x, 0), pc = (n) => (q ? Math.min(100, (n / q) * 100) : 0).toFixed(1);
          return `<div class="pr-mp-row"><div class="pr-mp-top"><span><i aria-hidden="true">${esc(svcIcon(i.svc, mo.svcs))}</i> ${esc(svcName(i.svc, mo.svcs))}</span><b>${unlim ? T("আনলিমিটেড", "Unlimited") : T(`মোট ${nd(q)}টি`, `${q} in total`)}</b></div>${unlim ? "" : `<div class="pr-mp-bar" role="img" aria-label="${T(`${nd(u)}টি ব্যবহার, ${nd(x)}টি বাতিল, ${nd(togo)}টি বাকি`, `${u} used, ${x} expired, ${togo} to come`)}"><i class="u" style="width:${pc(u)}%"></i><i class="x" style="width:${pc(x)}%"></i></div>`}<div class="pr-mp-leg"><span class="u">${T(`${nd(u)}টি ব্যবহার`, `${u} used`)}</span>${x > 0 ? `<span class="x">${T(`${nd(x)}টি বাতিল`, `${x} expired`)}</span>` : ""}${unlim ? "" : `<span class="t">${T(`${nd(togo)}টি আসছে`, `${togo} to come`)}</span>`}</div></div>`;
        }).join("")}</div></section>`;
      }
    }
    const plan = (S.plans || []).find((x) => x.key === sub.plan_key) || (sub.plan_key === "custom" ? { key: "custom", price: sub.price, bulk: sub.bulk || [] } : null);
    const price = plan ? plan.price : sub.price;
    const rmList = plan ? [1].concat((plan.bulk || []).map((b) => Number(b.months)).sort((x, y) => x - y)) : [1];
    const rmSel = rmList.length > 1 ? `<label class="pr-rm"><span class="sr-only">${T("কত মাস", "Months")}</span><select id="sub-rm-${esc(sub.id)}" aria-label="${T("কত মাসের জন্য নবায়ন", "Months to renew")}">${rmList.map((m) => { const b = bulkOf(plan, m); return `<option value="${m}">${esc(mTxt(m))} · ${esc(money(monthsPrice(plan, m)))}${b ? " · " + esc(T(`${nd(b.percent)}% ছাড়`, `${b.percent}% off`)) : ""}</option>`; }).join("")}</select></label>` : "";
    const canRenew = ["active", "paused"].includes(sub.status) && !s.due && !s.nxt && (s.expired || (s.cur && left <= remind));
    const orders = sub.orders || [];
    const perks = ((s.cur || s.nxt || {}).perks || []);
    return `<article class="ac-card pr-ord pr-subcard" id="s-${esc(sub.id)}"><header><div><b class="pr-ono">${esc(sub.sub_no)}</b><h3>${esc(T(sub.plan_name_bn, sub.plan_name_en))}</h3><p class="muted">${esc(br.brand || "")}${br.brand ? " · " : ""}${esc(p.U().formatDate(sub.created_at))}</p></div><div class="ac-pills">${pill(statePill(sub, s))}</div></header>
      ${s.cur ? `${mo ? mpTop : `<p class="pr-dates">📅 ${T("চলমান মাস", "Current month")}: <b>${esc(fmtD(s.cur.start, false))}</b> → <b>${esc(fmtD(s.cur.end, false))}</b>${Number(s.cur.months) > 1 ? ` · ${esc(mTxt(Number(s.cur.months)))}` : ""} · ${left === 0 ? T("আজ শেষ", "ends today") : T(`${nd(left)} দিন বাকি`, `${left} day${left === 1 ? "" : "s"} left`)}</p>`}<div class="pr-uses">${useRows(sub, s.cur)}</div>${mpPack}` : ""}
      ${perks.length ? `<ul class="pr-plan-items pr-perks">${perks.map((x) => `<li class="perk"><i aria-hidden="true">✓</i><span>${esc(T(x.bn, x.en))}</span></li>`).join("")}</ul>` : ""}
      ${s.nxt ? `<div class="ac-note">✓ ${T("পরের মাস নবায়ন হয়েছে — শুরু", "Next month is paid — starts")} <b>${esc(fmtD(s.nxt.start, false))}</b></div>` : ""}
      ${s.expired && !s.due && sub.status !== "cancelled" ? `<div class="ac-note bad"><b>${T("মেয়াদ শেষ", "This month has ended")}</b> (${esc(fmtD(s.lastEnd, false))}) — ${T("বাকি আইটেম আর বুক করা যাবে না। নবায়ন করুন।", "unused items can no longer be booked. Renew to continue.")}</div>` : ""}
      ${s.due ? payBlock(s.due, sub) : ""}
      ${canRenew ? `<div class="ac-note">${s.cur ? T(`মেয়াদ ${nd(left)} দিনে শেষ হবে।`, `Your month ends in ${left} day${left === 1 ? "" : "s"}.`) : ""} ${T("নবায়ন করতে", "To renew")}: ${rmSel || `<b>${money(price)}</b>`} <button type="button" class="btn btn-orange ac-sm" data-sub-renew="${esc(sub.id)}">${T("নবায়ন করুন", "Renew")}</button></div>` : ""}
      ${sub.admin_note ? `<div class="ac-note"><b>${T("VOSB-এর নোট", "Note from VOSB")}:</b> ${esc(sub.admin_note)}</div>` : ""}
      ${orders.length ? `<details class="pr-sub-orders"><summary>${T("আপনার বুক করা আইটেম", "Your booked items")} (${nd(orders.length)})</summary>${orders.map((o) => `<div class="pr-sub-o"><div><b class="pr-ono">${esc(o.order_no)}</b> · ${esc(T(o.name_bn, o.name_en))}${o.qty > 1 ? ` × ${nd(o.qty)}` : ""}</div>${(o.dates || []).length ? `<div class="pr-dates">📅 ${o.dates.map((d) => `<b>${esc(fmtD(d, true))}</b>`).join(" · ")}</div>` : ""}<div class="ac-pills">${pill(F.ORDER[o.status] || F.ORDER.new)}${/^https?:\/\//i.test(o.delivered_url || "") ? `<a class="btn btn-outline ac-sm" href="${esc(o.delivered_url)}" target="_blank" rel="noopener noreferrer">${T("প্রকাশিত কাজ ↗", "View published work ↗")}</a>` : ""}</div></div>`).join("")}<p class="pr-fine">${T("কোনো বুকিং বাতিল করতে “আমার অর্ডার” দেখুন — বাতিল করলে আইটেমটি ফেরত পাবেন।", "To cancel a booking use “My orders” — a cancelled booking gives the item back.")} <a href="#orders">${T("আমার অর্ডার", "My orders")}</a></p></details>` : ""}</article>`;
  }
  function subsHtml() {
    const { T, esc, nd } = P(), list = S.my || [], cl = S.cust || [];
    const head = `<div class="ac-head"><h2>${T("আমার সাবস্ক্রিপশন", "My subscription")} <span class="ac-count">${nd(list.length + cl.filter((c) => c.status === "requested" || c.status === "quoted").length)}</span></h2><div class="ac-acts"><button type="button" class="btn btn-outline ac-sm" data-sub-act="refresh">↻ ${T("রিফ্রেশ", "Refresh")}</button><a class="btn btn-orange ac-sm" href="#subscription">${T("প্ল্যান দেখুন", "See plans")}</a></div></div>`;
    if (S.myErr) return head + `<div class="ac-note bad">${esc(S.myErr)}</div>`;
    if (!list.length && !cl.length) return head + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🗓️</div><h3>${T("এখনো কোনো সাবস্ক্রিপশন নেই", "No subscription yet")}</h3><p class="muted">${T("ছোট বাজেটে নিয়মিত প্রচার — একটি মাসিক প্ল্যান বেছে নিন।", "Regular promotion on a small budget — pick a monthly plan.")}</p><p><a class="btn btn-orange" href="#subscription">${T("প্ল্যান দেখুন", "See plans")}</a></p></div>`;
    return head + `<div class="pr-ords">${cl.map(custCard).join("")}${list.map(subCard).join("")}</div>`;
  }

  /* ----- subscribe form ----- */
  /* coupon box (subscribe form) — price and rules are checked by the database (sub_quote / sub_subscribe) */
  function couponBox(o) {
    const { T, esc } = P();
    return `<div class="pr-coupon"><label for="pr-cpn">${T("কুপন কোড", "Coupon code")}</label><div class="pr-coupon-row"><input id="pr-cpn" type="text" maxlength="30" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${T("যদি থাকে", "If you have one")}" value="${esc(o.coupon || "")}"${o.applied ? " readonly" : ""}>
      ${o.applied ? `<button type="button" class="btn btn-outline ac-sm" data-sub-act="cpn-off">${T("সরান", "Remove")}</button>` : `<button type="button" class="btn btn-outline ac-sm" data-sub-act="cpn-on"${o.cbusy ? " disabled" : ""}>${o.cbusy ? "…" : "Apply"}</button>`}</div>
      <div class="pr-cmsg ${o.applied ? "ok" : o.cmsg ? "err" : ""}" id="pr-cmsg" role="status">${o.applied ? T("✓ কুপন প্রয়োগ হয়েছে", "✓ Coupon applied") : esc(o.cmsg || "")}</div></div>`;
  }
  const cpnErr = (code) => { const p = P(), { T } = p, e = p.F.ERR[code]; return e ? T(e[0], e[1]) : T("কুপন প্রয়োগ করা যায়নি।", "Could not apply the coupon."); };
  async function cpnApply() {
    const p = P(), { st, T } = p, o = st.o; if (!o || !o.sub || o.cbusy) return;
    const i = p.$("#pr-cpn"), code = (i ? i.value : o.coupon || "").trim().toUpperCase(); o.coupon = code;
    if (!code) { o.cmsg = T("কুপন কোড লিখুন।", "Enter a coupon code."); return p.render(true); }
    o.cbusy = true; o.cmsg = ""; p.render(true);
    try {
      const r = o.mode === "custom" ? await p.rpc("sub_custom_quote", { p: { req: o.reqId, code, months: o.months || 1 } }) : await p.rpc("sub_quote", { p: { plan: o.subKey.slice(5), code, months: o.months || 1 } });
      if (r.coupon_error) { o.applied = ""; o.quote = null; o.cmsg = cpnErr(r.coupon_error); }
      else if (!r.coupon) { o.applied = ""; o.quote = null; o.cmsg = cpnErr("coupon_invalid"); }
      else { o.quote = r; o.applied = r.coupon; o.coupon = r.coupon; o.cmsg = ""; }
    } catch (e) { o.applied = ""; o.quote = null; o.cmsg = p.prErr(e); }
    o.cbusy = false; p.render(true);
  }
  /* coupon on a month that is still unpaid (renewal / pay-now) */
  async function periodCoupon(id, remove) {
    const p = P(), { T } = p; if (S.cbusy) return;
    const i = p.$("#sub-pcpn"), code = remove ? "" : (i ? i.value : "").trim().toUpperCase();
    if (!remove && !code) { S.pcmsg = T("কুপন কোড লিখুন।", "Enter a coupon code."); return p.render(true); }
    S.cbusy = true; S.pcmsg = ""; p.render(true);
    try {
      const r = await p.rpc("sub_apply_coupon", { p_period: id, p_code: code });
      if (r.coupon_error) S.pcmsg = cpnErr(r.coupon_error);
      else if (r.free) { S.payFor = null; p.toast(T("কুপনে এই মাস চালু হয়েছে ✓", "This month started with your coupon ✓"), "ok"); }
      await loadMy();
    } catch (e) { S.pcmsg = p.prErr(e); }
    S.cbusy = false; p.render(true);
  }
  function newSubForm(pl) {
    const p = P(), u = p.A().user() || {}, pr = p.st.prof || {};
    return { sub: true, mode: "subscribe", subKey: "plan:" + pl.key, key: "plan", qty: 1, months: 1, dates: {}, cal: "", extra: {}, agree: false, busy: false, msg: "", coupon: "", applied: "", quote: null, cmsg: "", cbusy: false, vals: { name: pr.full_name || "", phone: pr.phone || "", email: u.email || "", brand: "", website: "" } };
  }
  function viewSubscribe(key) {
    const p = P(), { st, T, esc } = p, pl = (S.plans || []).find((x) => x.key === key);
    if (!S.on || !pl) { root().innerHTML = gone(["এই প্ল্যানটি পাওয়া যায়নি।", "That plan was not found."]); return; }
    if (S.done) { root().innerHTML = subDoneHtml(); return; }
    if (S.my == null) { root().innerHTML = SKEL; loadMy().then(() => p.render(true)); return; }
    const have = myFor(key);
    if (have) { root().innerHTML = `<div class="pr-back"><a href="#subscription">← ${T("মাসিক প্ল্যান", "Monthly plans")}</a></div><div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">✓</div><h3>${T("এই প্ল্যান আপনার আগেই আছে", "You already have this plan")}</h3><p class="muted">${T("আইটেম বুক করতে বা নবায়ন করতে আমার সাবস্ক্রিপশন দেখুন।", "Open My subscription to book items or renew.")}</p><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`; return; }
    if (pl.seats != null && pl.seats_left === 0) { root().innerHTML = gone(["এই প্ল্যানের সব সিট এখন নেওয়া হয়ে গেছে।", "All seats of this plan are taken right now."]); return; }
    if (!st.o || !st.o.sub || st.o.subKey !== "plan:" + key) st.o = newSubForm(pl);
    const o = st.o, mo = o.months || 1, list = (Number(pl.price) || 0) * mo, price = monthsPrice(pl, mo), bdisc = Math.max(0, list - price), disc = o.applied && o.quote ? Number(o.quote.discount) || 0 : 0, net = Math.max(0, price - disc);
    const items = itemsLi(pl) + (pl.perks || []).map((x) => `<li class="perk"><i aria-hidden="true">✓</i><span>${esc(T(x.bn, x.en))}</span></li>`).join("");
    root().innerHTML = `<div class="pr-back"><a href="#subscription">← ${T("মাসিক প্ল্যান", "Monthly plans")}</a></div>
      <div class="pr-order">
        <form class="pr-form ac-card ac-form" id="pr-form" novalidate autocomplete="on">
          <div class="pr-svc"><span class="pr-ic" aria-hidden="true">🗓️</span><div><h2>${esc(T(pl.name_bn, pl.name_en))} — ${T("মাসিক প্ল্যান", "monthly plan")}</h2><p>${esc(T(pl.tag_bn, pl.tag_en) || "")}</p></div></div>
          <div class="ac-note pr-notice">ℹ️ ${T("এই প্ল্যানে প্রতি মাসে যা পাবেন:", "What you get every month:")}<ul class="pr-plan-items">${items}</ul></div>
          ${monthsPicker(pl, o)}
          <fieldset><legend>${T("১. আপনার তথ্য", "1. About you")}</legend><div class="ac-grid2">${p.F.CORE.map((k) => p.fieldHtml(k, "plan")).join("")}</div></fieldset>
          <label class="pr-agree"><input type="checkbox" id="pr-agree" ${o.agree ? "checked" : ""}><span>${T(`আমি জানি প্রতি মাসে নিজে নবায়ন করতে হবে এবং প্রতি মাসের শেষে বাকি আইটেম বাতিল হয় (একসাথে কয়েক মাস নিলেও প্রতি মাসের আইটেম আলাদা)। <a href="/refund-policy" target="_blank" rel="noopener">রিফান্ড নীতি</a>`, `I understand that I renew myself each month, and that unused items expire when each month ends (with a multi-month pack every month has its own items). <a href="/refund-policy" target="_blank" rel="noopener">Refund policy</a>`)}</span></label>
        </form>
        <aside class="pr-sum ac-card" aria-label="${T("প্ল্যান সারাংশ", "Plan summary")}">
          <h3>${T("প্ল্যান সারাংশ", "Plan summary")}</h3>
          <div class="pr-rows"><div><span>${esc(T(pl.name_bn, pl.name_en))} ${mo > 1 ? "× " + mTxt(mo) : perLabel(pl)}</span><b>${p.money(list)}</b></div>${bdisc ? `<div class="disc"><span>${T(`${p.nd(mo)} মাস একসাথে ছাড়`, `${mo}-month discount`)}</span><b>− ${p.money(bdisc)}</b></div>` : ""}${disc ? `<div class="disc"><span>${T("কুপন", "Coupon")} ${esc(o.applied)}</span><b>− ${p.money(disc)}</b></div>` : ""}</div>
          <div class="pr-total ${net === 0 ? "free" : ""}"><span>${T("এখন দিতে হবে", "Pay now")}</span><b>${net === 0 ? T("বিনামূল্যে", "Free") : p.money(net)}</b></div>
          ${price > 0 ? couponBox(o) : ""}
          ${net > 0 ? `<h4 class="pr-payh">${T("পেমেন্ট", "Payment")}</h4>${p.payBox(net)}` : ""}
          <div class="ac-msg ${o.msg ? "err" : ""}" id="pr-msg" role="alert">${esc(o.msg)}</div>
          ${net > 0 ? `<button type="button" class="btn btn-orange pr-go" data-sub-act="go-pay"${o.busy ? " disabled" : ""}>${o.busy ? T("জমা হচ্ছে…", "Saving…") : T("সাবস্ক্রাইব ও পেমেন্ট নিশ্চিত করুন", "Subscribe & confirm payment")}</button>`
            : `<button type="button" class="btn btn-orange pr-go" data-sub-act="go-free"${o.busy ? " disabled" : ""}>${o.busy ? T("জমা হচ্ছে…", "Saving…") : T("সাবস্ক্রাইব করুন", "Subscribe")}</button>`}
          <p class="pr-fine">${T("কিছু অটো কাটা হয় না — প্রতি মাসে আপনি নিজে নবায়ন করবেন। পেমেন্টের তথ্য শুধু আমাদের টিম দেখতে পায়।", "Nothing is charged automatically — you renew each month yourself. Only our team sees your payment details.")}</p>
        </aside></div>`;
    p.grow();
  }
  async function doSubscribe(payNow) {
    const p = P(), { st, T } = p, o = st.o, pl = (S.plans || []).find((x) => "plan:" + x.key === (o || {}).subKey); if (!o || !pl || o.busy) return;
    const v = o.vals, en = p.en, bad = (k, bn, e) => { const el = p.$(`[data-err="${k}"]`); if (el) el.textContent = T(bn, e); const f = p.$("#bf-" + k); if (f) f.focus(); return T(bn, e); };
    p.$$(".ac-err").forEach((e) => (e.textContent = ""));
    let m = "";
    if ((v.name || "").trim().length < 2) m = bad("name", "আপনার নাম লিখুন।", "Please enter your name.");
    else if (!window.VOSB_PRF.phoneOk(en(v.phone || ""))) m = bad("phone", window.VOSB_PRF.PHONE_MSG[0], window.VOSB_PRF.PHONE_MSG[1]);
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((v.email || "").trim())) m = bad("email", "সঠিক ইমেইল দিন।", "Enter a valid email.");
    else if ((v.brand || "").trim().length < 2) m = bad("brand", "ব্র্যান্ড বা কোম্পানির নাম লিখুন।", "Enter your brand or company name.");
    else if (!o.agree) m = T("এগোতে নিচের শর্তে টিক দিন।", "Please tick the agreement to continue.");
    const P2 = st.pay, price = monthsPrice(pl, o.months || 1), net = Math.max(0, price - (o.applied && o.quote ? Number(o.quote.discount) || 0 : 0));
    if (!m && payNow && net > 0) {
      P2.sender = en(P2.sender).replace(/[\s-]/g, ""); P2.trx = en(P2.trx).replace(/\s/g, "").toUpperCase();
      if (!/^(\+?88)?01[3-9]\d{8}$/.test(P2.sender)) m = T("যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (01XXXXXXXXX)।", "Enter the number you sent money from (01XXXXXXXXX).");
      else if (!/^[A-Z0-9]{8,14}$/.test(P2.trx)) m = T("পেমেন্টের SMS-এ যেমন আছে হুবহু TrxID লিখুন (৮–১৪ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)।", "Enter the TrxID exactly as in your payment SMS (8–14 letters/numbers).");
    }
    const msgEl = () => p.$("#pr-msg");
    if (m) { o.msg = m; const e = msgEl(); if (e) { e.className = "ac-msg err"; e.textContent = m; } return; }
    o.msg = ""; o.busy = true; p.render(true);
    const brief = {}; p.F.CORE.forEach((k) => { const x = String(v[k] || "").trim(); if (x) brief[k] = x; });
    if (brief.phone) brief.phone = window.VOSB_PRF.phoneFix(en(brief.phone));
    const arg = { plan: pl.key, brief, months: o.months || 1 };
    if (o.applied) arg.coupon = o.applied;
    if (payNow && net > 0) { arg.method = P2.method; arg.sender = P2.sender; arg.trx = P2.trx; }
    try {
      const r = await p.rpc("sub_subscribe", { p: arg });
      S.done = { r, pl }; st.o = null; P2.trx = ""; S.my = null; await load(); p.render(true);
    } catch (e) { o.busy = false; o.msg = p.prErr(e); p.render(true); }
  }
  function subDoneHtml() {
    const { T, esc, money } = P(), { r, pl } = S.done, due = Number(r.amount) > 0 && r.pay_status === "none";
    const ttl = Number(r.amount) === 0 ? T("সাবস্ক্রিপশন চালু হয়েছে", "Subscription started") : due ? T("সাবস্ক্রিপশন নেওয়া হয়েছে — পেমেন্ট বাকি", "Subscribed — payment due") : T("সাবস্ক্রিপশন ও পেমেন্টের তথ্য পেয়েছি", "Subscription and payment details received");
    const txt = Number(r.amount) === 0 ? T("এখনই “আমার সাবস্ক্রিপশন” থেকে আইটেম বুক করতে পারবেন।", "You can book your items right now from “My subscription”.")
      : due ? T("পেমেন্ট করলেই প্ল্যান চালু হবে। “আমার সাবস্ক্রিপশন” থেকে যেকোনো সময় পেমেন্ট করুন।", "Your plan starts once you pay. You can pay any time from “My subscription”.")
      : T("আমাদের টিম আপনার TrxID মিলিয়ে নিচ্ছে। নিশ্চিত হলে নোটিফিকেশন পাবেন এবং প্ল্যান চালু হবে।", "Our team is matching your TrxID. You will be notified and the plan will start once it is confirmed.");
    return `<div class="ac-card pay-state pr-done"><div class="pay-tick" aria-hidden="true">✓</div><h2>${ttl}</h2><p>${txt}</p><p class="pay-inv">${esc(r.sub_no)} · ${esc(T(pl.name_bn, pl.name_en))} · ${money(r.amount)}</p>
      <div class="ac-acts"><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a><a class="btn btn-outline" href="#subscription">${T("প্ল্যান দেখুন", "See the plans")}</a></div></div>`;
  }

  /* ----- book an item (same always-booked window as normal buyers; subscriber seats per day) ----- */
  function newBook(sub, per, s, item, left) {
    const p = P(), br = sub.brief || {}, u = p.A().user() || {}, pr = p.st.prof || {};
    return { sub: true, mode: "book", subKey: "book:" + per.id + "/" + s.key, key: s.key, periodId: per.id, qty: 1, maxq: Math.max(1, Math.min(left, s.max_qty || 1)), left, dates: {}, cal: "", extra: {}, agree: false, busy: false, msg: "",
      vals: { name: br.name || pr.full_name || "", phone: br.phone || pr.phone || "", email: br.email || u.email || "", brand: br.brand || "", website: br.website || "" } };
  }
  function viewBook(key) {
    const p = P(), { st, T, esc, F } = p, i = key.indexOf("/"), pid = key.slice(0, i), svc = key.slice(i + 1);
    if (S.bdone) { root().innerHTML = bookDoneHtml(); return; }
    if (S.my == null) { root().innerHTML = SKEL; loadMy().then(() => p.render(true)); return; }
    const sub = (S.my || []).find((x) => (x.periods || []).some((q) => q.id === pid)), per = sub && sub.periods.find((q) => q.id === pid), s = p.svcByKey(svc);
    const today = todayD(), item = per && (per.items || []).find((x) => x.svc === svc);
    const ok = sub && per && s && item && sub.status === "active" && per.pay_status === "verified" && per.start <= today && today <= per.end;
    const back = `<div class="pr-back"><a href="#subs">← ${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></div>`;
    if (!ok) { root().innerHTML = back + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">⏳</div><p>${T("এই আইটেমটি এখন বুক করা যাচ্ছে না — মাসের মেয়াদ বা প্ল্যান দেখুন।", "This item cannot be booked right now — check your month and plan.")}</p><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`; return; }
    const left = item.qty == null ? 50 : Math.max(item.qty - ((per.used || {})[svc] || 0), 0);
    if (left <= 0) { root().innerHTML = back + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">✓</div><p>${T("এই মাসের এই আইটেম সব ব্যবহার হয়ে গেছে।", "You have used all of this item this month.")}</p><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`; return; }
    if (!st.o || !st.o.sub || st.o.subKey !== "book:" + key) { st.o = newBook(sub, per, s, item, left); st.subSl = null; }
    if (s.slot_group && !st.subSl) { root().innerHTML = SKEL; reloadSlots(); return; }
    const o = st.o, sched = !!s.slot_group, xf = Array.isArray(s.extra_fields) ? s.extra_fields : [], note = T(s.notice_bn, s.notice_en);
    const set = (F.SETS[F.SET_OF[s.key] || "other"] || F.SETS.other).filter((k) => !(sched && k === "date"));
    let sn = 2; const num = () => p.nd(++sn) + ". ";
    const qtyOk = o.maxq > 1;
    root().innerHTML = back + `<div class="pr-order">
        <form class="pr-form ac-card ac-form" id="pr-form" novalidate autocomplete="on">
          <div class="pr-svc"><span class="pr-ic" aria-hidden="true">${esc(s.icon || "📣")}</span><div><h2>${esc(T(s.name_bn, s.name_en))}</h2><p>${esc(T(s.desc_bn, s.desc_en))}</p></div></div>
          <div class="ac-note pr-notice">🗓️ ${T("আপনার প্ল্যান", "Your plan")}: <b>${esc(T(sub.plan_name_bn, sub.plan_name_en))}</b> — ${item.qty == null ? `<b>${T("আনলিমিটেড", "Unlimited")}</b> ${T("— ক্যালেন্ডারের ফাঁকা দিন অনুযায়ী", "— as many as free calendar days allow")}` : `${T("এই মাসে বাকি", "left this month")}: <b>${p.nd(left)}</b> / ${p.nd(item.qty)}`}</div>
          ${note ? `<div class="ac-note pr-notice">ℹ️ ${esc(note)}</div>` : ""}
          <fieldset><legend>${T("১. আপনার তথ্য", "1. About you")}</legend><div class="ac-grid2">${F.CORE.map((k) => p.fieldHtml(k, s.key)).join("")}</div></fieldset>
          <fieldset><legend>${T("২. কী প্রচার করবেন", "2. What to promote")}</legend><div class="ac-grid2">${p.fieldHtml("what", s.key)}${set.map((k) => p.fieldHtml(k, s.key)).join("")}${p.fieldHtml("notes", s.key)}</div></fieldset>
          ${xf.length ? `<fieldset><legend>${num()}${T("এই সেবার জন্য আরও তথ্য", "More details for this service")}</legend><div class="ac-grid2">${xf.map(p.xfHtml).join("")}</div></fieldset>` : ""}
          ${sched ? `<fieldset class="pr-datefs" id="pr-datefs"><legend>${num()}${T("প্রকাশের তারিখ বেছে নিন", "Choose your publish date")}</legend><div class="pr-cal" id="pr-cal">${p.calBlock(s)}</div><span class="ac-err" data-err="dates" role="alert"></span></fieldset>` : ""}
          <label class="pr-agree"><input type="checkbox" id="pr-agree" ${o.agree ? "checked" : ""}><span>${T(`আমি জানি বিভ্রান্তিকর বা বেআইনি কনটেন্ট VOSB প্রকাশ নাও করতে পারে। <a href="/refund-policy" target="_blank" rel="noopener">রিফান্ড নীতি</a>`, `I understand that VOSB may decline misleading or unlawful content. <a href="/refund-policy" target="_blank" rel="noopener">Refund policy</a>`)}</span></label>
        </form>
        <aside class="pr-sum ac-card" aria-label="${T("বুকিং সারাংশ", "Booking summary")}">
          <h3>${T("বুকিং সারাংশ", "Booking summary")}</h3>
          ${qtyOk ? `<div class="pr-qty"><label for="pr-qty">${T("কয়টি বুক করবেন", "How many to book")}</label><div class="pr-qty-c"><button type="button" class="pr-qb" data-qty="-1" aria-label="${T("কমান", "Decrease")}">−</button><input id="pr-qty" type="text" inputmode="numeric" value="${o.qty}" aria-live="polite"><button type="button" class="pr-qb" data-qty="1" aria-label="${T("বাড়ান", "Increase")}">+</button></div></div>` : ""}
          <div class="pr-total free"><span>${T("দাম", "Price")}</span><b>${T("প্ল্যানের অন্তর্ভুক্ত", "Included")}</b></div>
          <p class="pr-fine">${T(`মেয়াদ: ${p.fmtD(per.end, false)} পর্যন্ত। কিছু দিন আগেভাগেই বুকড থাকে; ফাঁকা দিনগুলো থেকে তারিখ বেছে নিন।`, `Valid until ${p.fmtD(per.end, false)}. The next few days are usually already taken — pick one of the free days.`)}</p>
          <div class="ac-msg ${o.msg ? "err" : ""}" id="pr-msg" role="alert">${esc(o.msg)}</div>
          <button type="button" class="btn btn-orange pr-go" data-sub-act="book"${o.busy ? " disabled" : ""}>${o.busy ? T("জমা হচ্ছে…", "Saving…") : T("বুকিং নিশ্চিত করুন", "Confirm booking")}</button>
        </aside></div>`;
    p.grow();
  }
  async function doBook() {
    const p = P(), { st, T, F } = p, o = st.o; if (!o || !o.sub || o.mode !== "book" || o.busy) return;
    const s = p.svcByKey(o.key); if (!s) return;
    const m = p.validate(s);
    if (m) { o.msg = m; const e = p.$("#pr-msg"); if (e) { e.className = "ac-msg err"; e.textContent = m; } return; }
    o.msg = ""; o.busy = true;
    const b = p.$('[data-sub-act="book"]'); if (b) { b.disabled = true; b.textContent = T("জমা হচ্ছে…", "Saving…"); }
    const brief = {}, keys = F.CORE.concat(["what"], (F.SETS[F.SET_OF[s.key] || "other"] || []).filter((k) => !(s.slot_group && k === "date")), ["notes"]);
    keys.forEach((k) => { const x = String(o.vals[k] || "").trim(); if (x) brief[k] = x; });
    const ex = {}; (Array.isArray(s.extra_fields) ? s.extra_fields : []).forEach((f) => { const x = String(o.extra[f.id] || "").trim(); if (x) ex[f.id] = x; });
    if (Object.keys(ex).length) brief.extra = ex;
    if (brief.phone) brief.phone = window.VOSB_PRF.phoneFix(p.en(brief.phone));
    const arg = { period: o.periodId, service: s.key, qty: o.qty, brief }; if (s.slot_group) arg.dates = p.datesList();
    try {
      const r = await p.rpc("sub_book_item", { p: arg });
      S.bdone = { r, s }; st.o = null; st.subSl = null; S.my = null; await loadMy();
      if (p.loadSlots) p.loadSlots().then(() => { if (p.heroCard) p.heroCard(); });   // the normal calendar now shows the booked day
      p.render(true);
    } catch (e) {
      o.busy = false; o.msg = p.prErr(e);
      if (/PR:\s*date_(full|invalid)/i.test(String((e && e.message) || e))) { try { st.subSl = await p.rpc("get_pr_slots_sub"); } catch (x) { /* keep the old list */ } const g = p.grp(s); if (g) Object.keys(o.dates).forEach((k) => { if (p.leftOf(g, k) < (o.dates[k] || 0)) delete o.dates[k]; }); }
      p.render(true);
    }
  }
  function bookDoneHtml() {
    const { T, esc, fmtD } = P(), { r, s } = S.bdone;
    return `<div class="ac-card pay-state pr-done"><div class="pay-tick" aria-hidden="true">✓</div><h2>${T("বুকিং নিশ্চিত", "Booking confirmed")}</h2><p>${T("আমাদের টিম শীঘ্রই কাজ শুরু করবে এবং আপনাকে জানাবে।", "Our team will start soon and keep you posted.")}</p>
      <p class="pay-inv">${esc(r.order_no)} · ${esc(T(s.name_bn, s.name_en))}</p>
      ${(r.dates || []).length ? `<p class="pr-dates">📅 ${T("প্রকাশের তারিখ", "Publish dates")}: ${r.dates.map((d) => `<b>${esc(fmtD(d, true))}</b>`).join(" · ")}</p>` : ""}
      ${r.left == null ? "" : `<p class="pr-fine">${T("এই মাসে এই আইটেম বাকি", "Left of this item this month")}: <b>${P().nd(r.left)}</b></p>`}
      <div class="ac-acts">${r.left == null || r.left > 0 ? `<button type="button" class="btn btn-orange" data-sub-act="bookmore">${T("আরও বুক করুন", "Book another")}</button>` : ""}<a class="btn ${r.left == null || r.left > 0 ? "btn-outline" : "btn-orange"}" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a><a class="btn btn-outline" href="#orders">${T("আমার অর্ডার", "My orders")}</a></div></div>`;
  }

  /* ---------- pay / renew / cancel ---------- */
  async function paySubmit(id) {
    const p = P(), { st, T, en } = p, P2 = st.pay; if (S.pbusy) return;
    P2.sender = en(P2.sender).replace(/[\s-]/g, ""); P2.trx = en(P2.trx).replace(/\s/g, "").toUpperCase();
    if (!/^(\+?88)?01[3-9]\d{8}$/.test(P2.sender)) { S.pmsg = T("যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (01XXXXXXXXX)।", "Enter the number you sent money from (01XXXXXXXXX)."); return p.render(true); }
    if (!/^[A-Z0-9]{8,14}$/.test(P2.trx)) { S.pmsg = T("পেমেন্টের SMS-এ যেমন আছে হুবহু TrxID লিখুন (৮–১৪ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)।", "Enter the TrxID exactly as in your payment SMS (8–14 letters/numbers)."); return p.render(true); }
    S.pbusy = true; S.pmsg = ""; p.render(true);
    try { await p.rpc("sub_pay", { p_period: id, p_method: P2.method, p_sender: P2.sender, p_trx: P2.trx }); S.pbusy = false; P2.trx = ""; S.payFor = null; await loadMy(); p.toast(T("পেমেন্টের তথ্য জমা হয়েছে ✓", "Payment details saved ✓"), "ok"); }
    catch (e) { S.pbusy = false; S.pmsg = p.prErr(e); }
    p.render(true);
  }
  async function renew(id) {
    const p = P(), { T } = p;
    try { const sel = document.getElementById("sub-rm-" + id), m = sel ? Number(sel.value) || 1 : 1;
      const r = await p.rpc("sub_renew", { p_sub: id, p_months: m }); S.payFor = r.period_id; S.pmsg = ""; await loadMy(); }
    catch (e) { p.toast(p.prErr(e), "err"); }
    p.render(true);
  }
  async function cancelPeriod(id) {
    const p = P(), { T } = p;
    try { await p.rpc("sub_cancel_period", { p_period: id }); S.cancelAsk = null; S.payFor = null; await loadMy(); p.toast(T("অনুরোধ বাতিল হয়েছে", "Request cancelled"), "ok"); }
    catch (e) { p.toast(p.prErr(e), "err"); S.cancelAsk = null; }
    p.render(true);
  }

  /* ================= Custom plan: choose services -> we send a monthly price -> choose 1 / 3 / 6 / 12 months and pay =================
     Everything that matters is checked by the database (custom_request, custom_my, custom_cancel, sub_custom_quote, sub_custom_subscribe). */
  const vplan = (c) => ({ key: "custom", name_bn: "কাস্টম প্ল্যান", name_en: "Custom plan", tag_bn: "", tag_en: "", price: Number(c.monthly_price) || 0, days: 30, bulk: c.bulk || [], items: c.items || [], perks: [] });
  const custOpen = () => (S.cust || []).find((c) => c.status === "requested" || c.status === "quoted");
  const custAlive = () => (S.my || []).find((x) => x.plan_key === "custom" && ALIVE.includes(x.status));
  const custSvcs = () => { const ex = (S.ccfg && S.ccfg.exclude) || ["combo"]; return P().svcs().filter((s) => s.active !== false && ex.indexOf(s.key) < 0); };

  /* the wide "Build your own plan" card under the three plans */
  function customBand() {
    if (!S.ccfg || !S.ccfg.enabled) return "";
    const { T, esc } = P(), open = custOpen(), alive = custAlive();
    const btn = alive ? `<a class="pr-cbtn ghost" href="#subs">✓ ${T("প্ল্যানটি চালু আছে — দেখুন", "You have this plan — manage")}</a>`
      : open ? `<a class="pr-cbtn ghost" href="#subs">${T("আমার অনুরোধ দেখুন", "View my request")}</a>`
      : `<button type="button" class="pr-cbtn" data-sub-act="cust-go">${T("আমার প্ল্যান বানাব", "Build my plan")} <span aria-hidden="true">→</span></button>`;
    const step = (n, bt, et, bd, ed) => `<li class="pr-cstep"><span class="pr-cstep-n" aria-hidden="true">${P().nd(n)}</span><div><b>${esc(T(bt, et))}</b><p>${esc(T(bd, ed))}</p></div></li>`;
    const good = (bt, et, bd, ed) => `<li><i aria-hidden="true">✓</i><div><b>${esc(T(bt, et))}</b><span>${esc(T(bd, ed))}</span></div></li>`;
    /* only the plan name stays English in both languages (like Pro, Premium); everything else follows the site language */
    return `<article class="pr-custom" id="custom-plan">
      <div class="pr-custom-l"><span class="pr-ic" aria-hidden="true">🧩</span><span class="pr-ckick">${T("আপনার মতো করে", "Made for you")}</span><h3>Custom plan</h3>
        <p>${T("উপরের প্যাকেজগুলো পছন্দ না হলে নিজের মাসিক প্ল্যান নিজেই সাজিয়ে নিন। আমাদের যেকোনো সেবা বেছে নিন, প্রতি মাসে কয়টি লাগবে ঠিক করুন — বাকিটা আমরা দেখব।", "Not the right fit? Design your own monthly plan. Choose any of our services, set how many you need each month, and we will price it for you.")}</p>
        <div class="pr-custom-a">${btn}<small>${T("শুরুতে কোনো পেমেন্ট নেই", "No payment to start")}</small></div></div>
      <div class="pr-custom-r"><h4>${T("কীভাবে কাজ করে", "How it works")}</h4>
        <ol class="pr-csteps">${step(1, "সেবা বেছে নিন", "Choose your services", "আমাদের সব সেবা থেকে, প্রতি মাসে যতটি দরকার বেছে নিয়ে আপনার তথ্যসহ অনুরোধ পাঠান।", "Pick from everything we offer, set how many you need each month, and send your request with your details.")}${step(2, "আমরা দাম জানাব", "We send your price", "আপনার বাছাইয়ের জন্য মাসিক দাম ঠিক করে আমাদের টিম অনুমোদন দেয় — তারপরই আপনি জানতে পারেন।", "Our team prices exactly what you chose and approves it — only then do you get to see the price.")}${step(3, "পেমেন্ট করে শুরু করুন", "Pay and start", "১, ৩, ৬ বা ১২ মাস বেছে নিয়ে পেমেন্ট করুন; আমরা যাচাই করলেই প্ল্যান চালু।", "Choose 1, 3, 6 or 12 months and pay — your plan starts as soon as we verify it.")}</ol>
        <h4>${T("জেনে রাখুন", "Good to know")}</h4>
        <ul class="pr-cgood">${good("শুধু যা দরকার", "Only what you need", "সব সেবা থেকে বেছে প্রতিটির সংখ্যা নিজে ঠিক করুন — বাড়তি কিছু নিতে হবে না।", "Choose from every service and set each quantity yourself — nothing extra to buy.")}${good("শুরুতে কোনো পেমেন্ট নেই", "Nothing to pay to start", "অনুরোধ পাঠানো বিনামূল্যে। আমাদের অনুমোদনের আগে কোনো দাম দেখানো বা টাকা চাওয়া হয় না।", "Sending a request is free. No price is shown and nothing is charged until our team approves it.")}${good("দাম প্রস্তুত হলেই জানানো হয়", "Told the moment it is ready", "ই-মেইল ও অ্যাপ নোটিফিকেশনে, পেমেন্টের সরাসরি লিংকসহ। কিছু বদলাতে চাইলে হেল্প চ্যাটে বলুন।", "By e-mail and in the app, with a direct link to pay. Want a change? Tell us in the help chat.")}${good("দামটি আপনার জন্য রাখা থাকে", "Your price is held for you", "কোটেশনের তারিখ পর্যন্ত দাম অপরিবর্তিত থাকে। পেমেন্টের আগে যেকোনো সময় অনুরোধ বাতিল করা যায়।", "The price stays fixed until the date on your quote, and you can cancel the request any time before you pay.")}${good("১, ৩, ৬ বা ১২ মাস — ছাড়সহ", "1, 3, 6 or 12 months, with a discount", "একসাথে বেশি মাসে পেমেন্ট করলে ছাড় মেলে; নবায়নেও একই মাসিক দাম ও ছাড় থাকে।", "Pay more months at once and save; renewals keep the same monthly price and discounts.")}${good("অন্য প্ল্যানের মতোই সব সুবিধা", "Every benefit of our plans", "আসল ক্যালেন্ডারে প্রকাশের তারিখ বেছে নিন, ব্যবহারের হিসাব দেখুন, সহজে নবায়ন করুন — অটো কাটা হয় না।", "Pick publish dates on the real calendar, track your usage and renew easily — nothing is charged automatically.")}</ul></div></article>`;
  }

  /* ----- a request / quote card inside My subscription ----- */
  const custPill = (c) => ({ requested: ["wait", "দামের অপেক্ষায়", "Waiting for our price"], quoted: ["ok", "দাম প্রস্তুত", "Price ready"], declined: ["bad", "পরিবর্তন দরকার", "Needs a change"], expired: ["warn", "দামের মেয়াদ শেষ", "Price expired"] }[c.status] || ["new", c.status, c.status]);
  function custCard(c) {
    const p = P(), { T, esc, money, nd, fmtD, pill } = p, vp = vplan(c);
    const cancel = S.cask === c.id ? `<button type="button" class="btn btn-outline ac-sm ac-danger" data-sub-act="cust-cancel" data-id="${esc(c.id)}">${T("হ্যাঁ, বাতিল", "Yes, cancel")}</button><button type="button" class="btn btn-outline ac-sm" data-sub-act="cust-no">${T("না", "No")}</button>`
      : `<button type="button" class="btn btn-outline ac-sm" data-sub-act="cust-askcancel" data-id="${esc(c.id)}">${T("এই অনুরোধ বাতিল", "Cancel this request")}</button>`;
    let body = "";
    if (c.status === "requested") body = `<div class="ac-note">${T("আমাদের টিম আপনার বাছাই দেখছে — শিগগিরই মাসিক দাম জানাবে। এখন কিছু দিতে হবে না।", "Our team is looking at your selection and will send a monthly price soon. Nothing to pay now.")}</div><div class="ac-acts">${cancel}</div>`;
    else if (c.status === "quoted") {
      const ms = [1].concat((c.bulk || []).map((b) => Number(b.months)).sort((a, b) => a - b));
      body = `<div class="pr-price"><b>${money(c.monthly_price)}</b><span>${T("/ মাস", "/ month")}</span></div>
        <div class="pr-qchips">${ms.map((m) => { const b = bulkOf(vp, m); return `<span class="pr-qchip"><b>${esc(mTxt(m))}</b> ${money(monthsPrice(vp, m))}${b ? ` <em>${T(`${nd(b.percent)}% ছাড়`, `${b.percent}% off`)}</em>` : ""}</span>`; }).join("")}</div>
        <p class="pr-fine">${T(`এই দাম আপনার জন্য <b>${esc(p.U().formatDate(c.valid_until))}</b> পর্যন্ত রাখা আছে।`, `We are keeping this price for you until <b>${esc(p.U().formatDate(c.valid_until))}</b>.`)}</p>
        ${c.quote_note ? `<div class="ac-note"><b>${T("VOSB-এর নোট", "Note from VOSB")}:</b> ${esc(c.quote_note)}</div>` : ""}
        <div class="ac-acts"><a class="btn btn-orange" href="#custompay/${esc(c.id)}">${T("মাস বেছে পেমেন্ট করুন", "Choose months & pay")}</a>${cancel}</div>`;
    } else if (c.status === "declined") body = `<div class="ac-note bad"><b>${T("এবার দাম জানানো যায়নি", "We could not price this one")}</b>${c.quote_note ? ": " + esc(c.quote_note) : ""}</div><div class="ac-acts"><a class="btn btn-orange ac-sm" href="#custom">${T("নতুন প্ল্যান বানান", "Build a new plan")}</a></div>`;
    else body = `<div class="ac-note bad"><b>${T("এই দামের মেয়াদ শেষ", "This price has expired")}</b> — ${T("হেল্প চ্যাটে লিখুন বা নতুন অনুরোধ পাঠান।", "write to us in the help chat or send a new request.")}</div><div class="ac-acts"><a class="btn btn-orange ac-sm" href="#custom">${T("নতুন প্ল্যান বানান", "Build a new plan")}</a></div>`;
    return `<article class="ac-card pr-ord pr-subcard pr-custcard"><header><div><b class="pr-ono">${esc(c.req_no)}</b><h3>${T("কাস্টম প্ল্যান", "Custom plan")}</h3><p class="muted">${esc(p.U().formatDate(c.created_at))}</p></div><div class="ac-pills">${pill(custPill(c))}</div></header>
      <ul class="pr-plan-items">${itemsLi(vp)}</ul>${body}</article>`;
  }
  async function custCancel(id) {
    const p = P(), { T } = p;
    try { await p.rpc("custom_cancel", { p_id: id }); S.cask = null; S.cust = null; await loadCust(); p.toast(T("অনুরোধ বাতিল হয়েছে", "Request cancelled"), "ok"); }
    catch (e) { S.cask = null; p.toast(p.prErr(e), "err"); }
    p.render(true);
  }

  /* ----- the builder (#custom) ----- */
  function newCust() {
    const p = P(), u = p.A().user() || {}, pr = p.st.prof || {};
    return { sub: true, mode: "custom-new", subKey: "custom:new", cq: {}, agree: false, busy: false, msg: "", vals: { name: pr.full_name || "", phone: pr.phone || "", email: u.email || "", brand: "", website: "", notes: "" } };
  }
  const cPicked = (o) => custSvcs().filter((s) => (o.cq[s.key] || 0) > 0);
  function cSumHtml(o) {
    const { T, esc, nd } = P(), sel = cPicked(o);
    return sel.length ? `<ul class="pr-cs-sum">${sel.map((s) => `<li><i aria-hidden="true">${esc(s.icon || "📣")}</i><span>${esc(T(s.name_bn, s.name_en))}</span><b>× ${nd(o.cq[s.key])}</b></li>`).join("")}</ul><p class="pr-fine">${T("প্রতি মাসে মোট", "Every month, in total")}: <b>${nd(sel.reduce((a, s) => a + o.cq[s.key], 0))}</b> ${T("টি আইটেম", "items")}</p>` : `<p class="muted">${T("সেবা বেছে নিন — যতগুলো দরকার প্রতি মাসে।", "Pick your services — as many as you need each month.")}</p>`;
  }
  function csRow(s, o) {
    const { T, esc } = P(), q = o.cq[s.key] || 0, nm = esc(T(s.name_bn, s.name_en)), ds = T(s.desc_bn, s.desc_en);
    return `<div class="pr-cs${q ? " on" : ""}" data-csrow="${esc(s.key)}"><span class="pr-cs-i" aria-hidden="true">${esc(s.icon || "📣")}</span><div class="pr-cs-t"><b>${nm}</b>${ds ? `<small>${esc(ds)}</small>` : ""}</div>
      <div class="pr-qty-c" role="group" aria-label="${nm}"><button type="button" class="pr-qb" data-sub-act="cq-step" data-svc="${esc(s.key)}" data-d="-1" aria-label="${T("কমান", "Decrease")}">−</button><input type="text" inputmode="numeric" data-cq="${esc(s.key)}" value="${q}" maxlength="2" aria-label="${T("প্রতি মাসে কয়টি — ", "How many per month — ")}${nm}"><button type="button" class="pr-qb" data-sub-act="cq-step" data-svc="${esc(s.key)}" data-d="1" aria-label="${T("বাড়ান", "Increase")}">+</button></div></div>`;
  }
  function viewCustom() {
    const p = P(), { st, T, esc, F } = p, back = `<div class="pr-back"><a href="#subscription">← ${T("মাসিক প্ল্যান", "Monthly plans")}</a></div>`;
    if (S.cdone) { root().innerHTML = back + custDoneHtml(); return; }
    const w = ensureData(); if (w) { root().innerHTML = SKEL; w.then(() => p.render(true)); return; }
    if (!S.on || !S.ccfg.enabled) { root().innerHTML = gone(["কাস্টম প্ল্যান এখন চালু নেই।", "The custom plan is not available right now."]); return; }
    const alive = custAlive(), open = custOpen();
    if (alive || open) {
      root().innerHTML = back + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🧩</div><h3>${alive ? T("আপনার কাস্টম প্ল্যান আগেই আছে", "You already have a custom plan") : T("আপনার অনুরোধ চলছে", "Your request is in progress")}</h3><p class="muted">${alive ? T("নবায়ন বা বুকিংয়ের জন্য আমার সাবস্ক্রিপশন দেখুন। কিছু বদলাতে চাইলে হেল্প চ্যাটে লিখুন।", "Open My subscription to renew or book items. To change it, write to us in the help chat.") : T("আপনার অনুরোধ ও দাম “আমার সাবস্ক্রিপশন”-এ দেখুন।", "See your request and price in “My subscription”.")}</p><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`;
      return;
    }
    if (!st.o || st.o.mode !== "custom-new") st.o = newCust();
    const o = st.o, list = custSvcs();
    root().innerHTML = back + `<div class="pr-order">
        <form class="pr-form ac-card ac-form" id="pr-form" novalidate autocomplete="on">
          <div class="pr-svc"><span class="pr-ic" aria-hidden="true">🧩</span><div><h2>${T("নিজের মাসিক প্ল্যান বানান", "Build your own monthly plan")}</h2><p>${T("প্রতি মাসে কোন সেবা কয়টি লাগবে বেছে নিন। আমাদের টিম আপনার বাছাই দেখে মাসিক দাম জানাবে — এখন কিছু দিতে হবে না।", "Choose what you need and how many each month. Our team will look at it and send you a monthly price — nothing to pay now.")}</p></div></div>
          <fieldset><legend>${T("১. প্রতি মাসে যা লাগবে", "1. What you need every month")}</legend><div class="pr-cservices">${list.map((s) => csRow(s, o)).join("")}</div></fieldset>
          <fieldset><legend>${T("২. আপনার তথ্য", "2. About you")}</legend><div class="ac-grid2">${F.CORE.map((k) => p.fieldHtml(k, "plan")).join("")}</div></fieldset>
          <fieldset><legend>${T("৩. আর কিছু জানানোর থাকলে", "3. Anything else")}</legend><div class="ac-grid2">${p.fieldHtml("notes", "plan")}</div></fieldset>
          <label class="pr-agree"><input type="checkbox" id="pr-agree" ${o.agree ? "checked" : ""}><span>${T(`আমি জানি এটি শুধু দামের অনুরোধ — দাম নিশ্চিত করে পেমেন্ট না করা পর্যন্ত কিছু কাটা হবে না, আর মাস শেষে বাকি আইটেম বাতিল হয়। <a href="/refund-policy" target="_blank" rel="noopener">রিফান্ড নীতি</a>`, `I understand this is only a price request — nothing is charged until I accept the price and pay, and unused items expire when each month ends. <a href="/refund-policy" target="_blank" rel="noopener">Refund policy</a>`)}</span></label>
        </form>
        <aside class="pr-sum ac-card" aria-label="${T("আপনার প্ল্যান", "Your plan")}">
          <h3>${T("আপনার প্ল্যান", "Your plan")}</h3>
          <div id="cq-sum">${cSumHtml(o)}</div>
          <div class="ac-msg ${o.msg ? "err" : ""}" id="pr-msg" role="alert">${esc(o.msg)}</div>
          <button type="button" class="btn btn-orange pr-go" data-sub-act="cust-send"${o.busy ? " disabled" : ""}>${o.busy ? T("পাঠানো হচ্ছে…", "Sending…") : T("দামের জন্য অনুরোধ পাঠান", "Send for a price quote")}</button>
          <p class="pr-fine">${T("দাম পাওয়ার পর ১, ৩, ৬ বা ১২ মাস বেছে পেমেন্ট করতে পারবেন। আপনার তথ্য শুধু আমাদের টিম দেখতে পায়।", "Once you have the price you can pay for 1, 3, 6 or 12 months. Only our team sees your details.")}</p>
        </aside></div>`;
    p.grow();
  }
  function custSetQty(svc, n, fromInput) {
    const p = P(), { T, nd } = p, o = p.st.o; if (!o || o.mode !== "custom-new" || o.busy) return;
    n = Math.max(0, Math.min(99, Math.floor(Number(n)) || 0));
    if (n > 0 && !(o.cq[svc] > 0) && Object.keys(o.cq).filter((k) => o.cq[k] > 0).length >= 12) {
      o.msg = T("একসাথে সর্বোচ্চ ১২টি সেবা বেছে নেওয়া যায়।", "You can pick up to 12 services at a time.");
      const m = p.$("#pr-msg"); if (m) { m.className = "ac-msg err"; m.textContent = o.msg; }
      const i = p.$(`[data-cq="${svc}"]`); if (i && fromInput) i.value = "0";
      return;
    }
    if (n > 0) o.cq[svc] = n; else delete o.cq[svc];
    o.msg = ""; const m = p.$("#pr-msg"); if (m) { m.className = "ac-msg"; m.textContent = ""; }
    const row = p.$(`[data-csrow="${svc}"]`); if (row) row.classList.toggle("on", n > 0);
    const i = p.$(`[data-cq="${svc}"]`); if (i && (!fromInput || String(i.value) !== String(n) && i.value !== "")) i.value = String(n);
    const sum = p.$("#cq-sum"); if (sum) sum.innerHTML = cSumHtml(o);
  }
  const custStep = (svc, d) => { const o = P().st.o; if (o && o.mode === "custom-new") custSetQty(svc, (o.cq[svc] || 0) + d, false); };
  function custDoneHtml() {
    const { T, esc } = P(), r = S.cdone || {};
    return `<div class="ac-card pay-state pr-done"><div class="pay-tick" aria-hidden="true">✓</div><h2>${T("অনুরোধ পেয়েছি", "Request received")}</h2><p>${T("আমাদের টিম আপনার বাছাই দেখে মাসিক দাম জানাবে। দাম প্রস্তুত হলে নোটিফিকেশন ও ই-মেইল পাবেন — এখন কিছু দিতে হবে না।", "Our team will look at your selection and send you a monthly price. You will get a notification and an e-mail when it is ready — nothing to pay now.")}</p><p class="pay-inv">${esc(r.req_no || "")}</p>
      <div class="ac-acts"><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a><a class="btn btn-outline" href="#subscription">${T("প্ল্যান দেখুন", "See the plans")}</a></div></div>`;
  }
  async function doCustomRequest() {
    const p = P(), { st, T, en } = p, o = st.o; if (!o || o.mode !== "custom-new" || o.busy) return;
    const v = o.vals, bad = (k, bn, e) => { const el = p.$(`[data-err="${k}"]`); if (el) el.textContent = T(bn, e); const f = p.$("#bf-" + k); if (f) f.focus(); return T(bn, e); };
    p.$$(".ac-err").forEach((e) => (e.textContent = ""));
    const items = Object.keys(o.cq).filter((k) => o.cq[k] > 0).map((k) => ({ svc: k, qty: o.cq[k] }));
    let m = "";
    if (!items.length) m = T("কমপক্ষে একটি সেবা বেছে নিন।", "Please pick at least one service.");
    else if ((v.name || "").trim().length < 2) m = bad("name", "আপনার নাম লিখুন।", "Please enter your name.");
    else if (!window.VOSB_PRF.phoneOk(en(v.phone || ""))) m = bad("phone", window.VOSB_PRF.PHONE_MSG[0], window.VOSB_PRF.PHONE_MSG[1]);
    else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test((v.email || "").trim())) m = bad("email", "সঠিক ইমেইল দিন।", "Enter a valid email.");
    else if ((v.brand || "").trim().length < 2) m = bad("brand", "ব্র্যান্ড বা কোম্পানির নাম লিখুন।", "Enter your brand or company name.");
    else if (!o.agree) m = T("এগোতে নিচের শর্তে টিক দিন।", "Please tick the agreement to continue.");
    if (m) { o.msg = m; const e = p.$("#pr-msg"); if (e) { e.className = "ac-msg err"; e.textContent = m; } return; }
    o.msg = ""; o.busy = true; p.render(true);
    const brief = {}; p.F.CORE.forEach((k) => { const x = String(v[k] || "").trim(); if (x) brief[k] = x; });
    if (brief.phone) brief.phone = window.VOSB_PRF.phoneFix(en(brief.phone));
    try {
      const r = await p.rpc("custom_request", { p: { items, brief, note: String(v.notes || "").trim() } });
      S.cdone = r; st.o = null; S.cust = null; await loadCust(); p.render(true);
    } catch (e) { o.busy = false; o.msg = p.prErr(e); p.render(true); }
  }

  /* ----- choose months and pay a quoted custom plan (#custompay/<request id>) ----- */
  function newCustPay(c) { return { sub: true, mode: "custom", subKey: "custom:" + c.id, reqId: c.id, key: "plan", qty: 1, months: 1, dates: {}, cal: "", extra: {}, agree: false, busy: false, msg: "", coupon: "", applied: "", quote: null, cmsg: "", cbusy: false, vals: {} }; }
  function viewCustomPay(id) {
    const p = P(), { st, T, esc } = p, back = `<div class="pr-back"><a href="#subs">← ${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></div>`;
    if (S.done) { root().innerHTML = subDoneHtml(); return; }
    const w = ensureData(); if (w) { root().innerHTML = SKEL; w.then(() => p.render(true)); return; }
    const c = (S.cust || []).find((x) => x.id === id);
    if (custAlive()) { root().innerHTML = back + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">✓</div><h3>${T("আপনার কাস্টম প্ল্যান আগেই আছে", "You already have a custom plan")}</h3><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`; return; }
    if (!c || c.status !== "quoted") { root().innerHTML = back + `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🔎</div><p>${T("এই কোটেশনটি এখন পাওয়া যাচ্ছে না — মেয়াদ শেষ হতে পারে।", "This quote is not available right now — it may have expired.")}</p><p><a class="btn btn-orange" href="#subs">${T("আমার সাবস্ক্রিপশন", "My subscription")}</a></p></div>`; return; }
    if (!st.o || st.o.mode !== "custom" || st.o.reqId !== c.id) st.o = newCustPay(c);
    const o = st.o, vp = vplan(c), mo = o.months || 1, list = vp.price * mo, price = monthsPrice(vp, mo), bdisc = Math.max(0, list - price), disc = o.applied && o.quote ? Number(o.quote.discount) || 0 : 0, net = Math.max(0, price - disc);
    root().innerHTML = back + `<div class="pr-order">
        <form class="pr-form ac-card ac-form" id="pr-form" novalidate autocomplete="on">
          <div class="pr-svc"><span class="pr-ic" aria-hidden="true">🧩</span><div><h2>${T("কাস্টম প্ল্যান — আপনার মাসিক প্ল্যান", "Custom plan — your monthly plan")}</h2><p>${esc(c.req_no)} · ${T("দাম রাখা আছে", "price kept until")} ${esc(p.U().formatDate(c.valid_until))}</p></div></div>
          <div class="ac-note pr-notice">ℹ️ ${T("প্রতি মাসে যা পাবেন:", "What you get every month:")}<ul class="pr-plan-items">${itemsLi(vp)}</ul></div>
          ${c.quote_note ? `<div class="ac-note"><b>${T("VOSB-এর নোট", "Note from VOSB")}:</b> ${esc(c.quote_note)}</div>` : ""}
          ${monthsPicker(vp, o)}
          <label class="pr-agree"><input type="checkbox" id="pr-agree" ${o.agree ? "checked" : ""}><span>${T(`আমি জানি প্রতি মেয়াদ শেষে নিজে নবায়ন করতে হবে এবং প্রতি মাসের শেষে বাকি আইটেম বাতিল হয় (একসাথে কয়েক মাস নিলেও প্রতি মাসের আইটেম আলাদা)। <a href="/refund-policy" target="_blank" rel="noopener">রিফান্ড নীতি</a>`, `I understand that I renew myself when each period ends, and that unused items expire when each month ends (with a multi-month pack every month has its own items). <a href="/refund-policy" target="_blank" rel="noopener">Refund policy</a>`)}</span></label>
        </form>
        <aside class="pr-sum ac-card" aria-label="${T("প্ল্যান সারাংশ", "Plan summary")}">
          <h3>${T("প্ল্যান সারাংশ", "Plan summary")}</h3>
          <div class="pr-rows"><div><span>${T("কাস্টম প্ল্যান", "Custom plan")} ${mo > 1 ? "× " + mTxt(mo) : perLabel(vp)}</span><b>${p.money(list)}</b></div>${bdisc ? `<div class="disc"><span>${T(`${p.nd(mo)} মাস একসাথে ছাড়`, `${mo}-month discount`)}</span><b>− ${p.money(bdisc)}</b></div>` : ""}${disc ? `<div class="disc"><span>${T("কুপন", "Coupon")} ${esc(o.applied)}</span><b>− ${p.money(disc)}</b></div>` : ""}</div>
          <div class="pr-total ${net === 0 ? "free" : ""}"><span>${T("এখন দিতে হবে", "Pay now")}</span><b>${net === 0 ? T("বিনামূল্যে", "Free") : p.money(net)}</b></div>
          ${price > 0 ? couponBox(o) : ""}
          ${net > 0 ? `<h4 class="pr-payh">${T("পেমেন্ট", "Payment")}</h4>${p.payBox(net)}` : ""}
          <div class="ac-msg ${o.msg ? "err" : ""}" id="pr-msg" role="alert">${esc(o.msg)}</div>
          ${net > 0 ? `<button type="button" class="btn btn-orange pr-go" data-sub-act="go-pay"${o.busy ? " disabled" : ""}>${o.busy ? T("জমা হচ্ছে…", "Saving…") : T("নিশ্চিত করুন ও পেমেন্টের তথ্য পাঠান", "Confirm & send payment details")}</button>`
            : `<button type="button" class="btn btn-orange pr-go" data-sub-act="go-free"${o.busy ? " disabled" : ""}>${o.busy ? T("জমা হচ্ছে…", "Saving…") : T("নিশ্চিত করুন", "Confirm")}</button>`}
          <p class="pr-fine">${T("কিছু অটো কাটা হয় না। পেমেন্টের তথ্য শুধু আমাদের টিম দেখতে পায়।", "Nothing is charged automatically. Only our team sees your payment details.")}</p>
        </aside></div>`;
  }
  async function doCustomSubscribe(payNow) {
    const p = P(), { st, T, en } = p, o = st.o, c = o && (S.cust || []).find((x) => x.id === o.reqId); if (!o || !c || o.busy) return;
    const vp = vplan(c), P2 = st.pay, price = monthsPrice(vp, o.months || 1), net = Math.max(0, price - (o.applied && o.quote ? Number(o.quote.discount) || 0 : 0));
    let m = "";
    if (!o.agree) m = T("এগোতে নিচের শর্তে টিক দিন।", "Please tick the agreement to continue.");
    if (!m && payNow && net > 0) {
      P2.sender = en(P2.sender).replace(/[\s-]/g, ""); P2.trx = en(P2.trx).replace(/\s/g, "").toUpperCase();
      if (!/^(\+?88)?01[3-9]\d{8}$/.test(P2.sender)) m = T("যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (01XXXXXXXXX)।", "Enter the number you sent money from (01XXXXXXXXX).");
      else if (!/^[A-Z0-9]{8,14}$/.test(P2.trx)) m = T("পেমেন্টের SMS-এ যেমন আছে হুবহু TrxID লিখুন (৮–১৪ অক্ষর, ইংরেজি অক্ষর ও সংখ্যা)।", "Enter the TrxID exactly as in your payment SMS (8–14 letters/numbers).");
    }
    if (m) { o.msg = m; const e = p.$("#pr-msg"); if (e) { e.className = "ac-msg err"; e.textContent = m; } return; }
    o.msg = ""; o.busy = true; p.render(true);
    const arg = { req: c.id, months: o.months || 1 };
    if (o.applied) arg.coupon = o.applied;
    if (payNow && net > 0) { arg.method = P2.method; arg.sender = P2.sender; arg.trx = P2.trx; }
    try {
      const r = await p.rpc("sub_custom_subscribe", { p: arg });
      S.done = { r, pl: vp }; st.o = null; P2.trx = ""; S.my = null; S.cust = null; await load(); p.render(true);
    } catch (e) { o.busy = false; o.msg = p.prErr(e); p.render(true); }
  }

  /* ---------- events ---------- */
  window.addEventListener("hashchange", () => { S.done = null; S.bdone = null; S.cdone = null; });
  document.addEventListener("click", (e) => {
    const p = P(); if (!p) return;
    const t = e.target.closest("[data-sub-plan],[data-sub-act],[data-sub-payfor],[data-sub-paysub],[data-sub-renew],[data-sub-askcancel],[data-sub-cancelp]");
    const r = root(); if (!t || !r || !r.contains(t)) return;
    const d = t.dataset;
    if (d.subPlan) { const k = d.subPlan; p.A().isIn() ? p.go("#subscribe/" + encodeURIComponent(k)) : p.A().requireLogin("সাবস্ক্রাইব করতে লগইন করুন", "Log in to subscribe").then(() => p.go("#subscribe/" + encodeURIComponent(k))); return; }
    if (d.subPayfor) { S.payFor = d.subPayfor; S.pmsg = ""; S.pcmsg = ""; p.render(true); return; }
    if (d.subPaysub) { paySubmit(d.subPaysub); return; }
    if (d.subRenew) { renew(d.subRenew); return; }
    if (d.subAskcancel) { S.cancelAsk = d.subAskcancel; p.render(true); return; }
    if (d.subCancelp) { cancelPeriod(d.subCancelp); return; }
    switch (d.subAct) {
      case "go-pay": (p.st.o && p.st.o.mode === "custom") ? doCustomSubscribe(true) : doSubscribe(true); break;
      case "go-free": (p.st.o && p.st.o.mode === "custom") ? doCustomSubscribe(false) : doSubscribe(false); break;
      case "cust-go": p.A().isIn() ? p.go("#custom") : p.A().requireLogin("কাস্টম প্ল্যান বানাতে লগইন করুন", "Log in to build your plan").then(() => p.go("#custom")); break;
      case "cq-step": custStep(d.svc, Number(d.d) || 0); break;
      case "cust-send": doCustomRequest(); break;
      case "cust-askcancel": S.cask = d.id; p.render(true); break;
      case "cust-no": S.cask = null; p.render(true); break;
      case "cust-cancel": custCancel(d.id); break;
      case "months": { const o = p.st.o, m = Number(d.m) || 1; if (o && o.sub && !o.busy) { o.months = m; o.msg = ""; if (o.applied) { o.coupon = o.applied; o.applied = ""; o.quote = null; cpnApply(); } else p.render(true); } break; }
      case "cpn-on": cpnApply(); break;
      case "cpn-off": { const o = p.st.o; if (o) { o.applied = ""; o.quote = null; o.coupon = ""; o.cmsg = ""; p.render(true); } break; }
      case "pcpn-on": periodCoupon(d.id); break;
      case "pcpn-off": periodCoupon(d.id, true); break;
      case "claim-listing": claimListing(d.id); break;
      case "book": doBook(); break;
      case "bookmore": S.bdone = null; p.st.o = null; p.st.subSl = null; S.my = null; p.render(true); break;
      case "refresh": S.my = null; p.render(true); break;
      case "payclose": S.payFor = null; S.pmsg = ""; p.render(true); break;
      case "cancelno": S.cancelAsk = null; p.render(true); break;
    }
  });
  document.addEventListener("input", (e) => {   // typed number in the custom plan builder
    const t = e.target, p = P(); if (!p || !t || !t.dataset || t.dataset.cq == null) return;
    const raw = p.en(t.value).replace(/[^0-9]/g, "");
    custSetQty(t.dataset.cq, raw === "" ? 0 : Number(raw), true);
  });
  document.addEventListener("visibilitychange", () => { const p = P(); if (document.visibilityState === "visible" && p && p.A().isIn() && /^#subs$/.test(location.hash) && !S.payFor) loadMy().then(() => p.render(true)); });

  window.VOSB_PRSUBS = { load, ctaHtml, sectionHtml, render, reloadSlots, offerFor };
})();
