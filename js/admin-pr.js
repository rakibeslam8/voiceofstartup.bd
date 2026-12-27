/* Voice of Startup Bangladesh — admin: Paid promotion (PR) control centre.
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_PR(context) once and delegates these routes:
     pr (orders) · pr/revenue · pr/schedule · pr/services · pr/coupons (all services + company listing) · pr/campaigns · pr/settings
   Security: this file is only a UI. Every read/write is checked by the database (RLS + admin-only functions such as admin_pr_set_order).
   Nothing is ever hard-deleted: services, coupons and campaigns are removed with deleted_at and can be restored; orders are cancelled / rejected. */
window.VOSB_ADMIN_PR = function (X) {
  "use strict";
  const { sb, esc, toast, modal, copyText, fmtDT, fmtN, $, $$, fetchAll } = X;
  const F = window.VOSB_PRF || { F: {}, SETS: {}, SET_OF: {}, OVR: {}, CORE: [] };

  const TLS = () => (X.tools ? X.tools() : null);
  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const bdt = (n) => (n === null || n === undefined || n === "" ? "—" : "৳" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  const num = (v) => { v = String(v == null ? "" : v).replace(/[,\s]/g, ""); if (v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const safeHref = (u) => { u = String(u == null ? "" : u).trim(); return /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : "#"; };
  const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() + 6 * 3600e3).toISOString().slice(0, 16) : "");        // Bangladesh time (UTC+6) for <input type=datetime-local>
  const fromLocal = (s) => (s ? new Date(s + ":00+06:00").toISOString() : null);
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const copyBtn = (text, label) => (text ? `<button type="button" class="b b-ghost b-sm co-copy" data-a="copy" data-v="${esc(text)}" title="Copy ${esc(label || "")}" aria-label="Copy ${esc(label || "")}">⧉</button>` : "");
  const ORD_ST = ["new", "confirmed", "in_progress", "delivered", "cancelled", "rejected"];
  const PAY_ST = ["none", "pending", "verified", "rejected"];
  const ORD_L = { new: "New", confirmed: "Confirmed", in_progress: "In progress", delivered: "Delivered", cancelled: "Cancelled", rejected: "Rejected" };
  const PAY_L = { none: "Unpaid", pending: "Payment waiting", verified: "Paid", rejected: "Payment rejected" };
  const pill = (cls, t) => `<span class="pill pr-${esc(cls)}">${esc(t)}</span>`;
  const CATS = [["content", "Content"], ["video", "Video"], ["campaign", "Campaign"], ["partner", "Partnership"], ["other", "More"]];

  async function busy(b, fn) {
    if (b) b.disabled = true;
    try { await fn(); } catch (e) { toast(errMsg(e), "err"); }
    finally { if (b && b.isConnected) b.disabled = false; }
  }
  function bind(view) {
    view._h = {};
    if (view._bound) return;
    view._bound = true;
    view.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]");
      if (!b || !view._h[b.dataset.a]) return;
      e.preventDefault();
      view._h[b.dataset.a](b, e);
    });
  }
  /* a generic dialog: body html + a function that reads the fields and saves; resolves true when saved */
  function dialog({ title, html, ok = "Save", wide = false, cls = "", onSave, onOpen }) {
    return new Promise((resolve) => {
      const bg = document.createElement("div");
      bg.className = "modal-bg";
      bg.innerHTML = `<form class="modal pr-modal${wide ? " wide" : ""}${cls ? " " + cls : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate><div class="pr-mh"><h2>${esc(title)}</h2><button type="button" class="pr-mx" data-x="0" aria-label="Close">✕</button></div><div class="pr-mbody">${html}</div>
        <div class="msg err" hidden></div>
        <div class="acts"><button type="button" class="b b-line" data-x="0">Cancel</button><button type="submit" class="b b-orange">${esc(ok)}</button></div></form>`;
      const done = (v) => { bg.remove(); document.removeEventListener("keydown", key); resolve(v); };
      const key = (e) => { if (e.key === "Escape") done(false); };
      bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-x='0']")) done(false); const c = e.target.closest("[data-copyv]"); if (c) copyText(c.dataset.copyv).then(() => toast("Copied", "ok")); });
      bg.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const m = bg.querySelector(".msg"), sbtn = bg.querySelector("[type=submit]");
        m.hidden = true; sbtn.disabled = true;
        try { await onSave(bg); done(true); } catch (er) { m.hidden = false; m.textContent = errMsg(er); sbtn.disabled = false; }
      });
      document.addEventListener("keydown", key);
      document.body.appendChild(bg);
      if (onOpen) onOpen(bg);
      const first = cls === "mo" ? null : bg.querySelector("input:not([type=hidden]):not([disabled]),select,textarea"); if (first) first.focus();
    });
  }
  const val = (bg, id) => { const el = bg.querySelector("#" + id); return el ? (el.type === "checkbox" ? el.checked : el.value.trim()) : ""; };
  const fld = (id, label, inner, hint) => `<div class="fld"><label for="${id}">${esc(label)}${hint ? ` <span class="hint">${hint}</span>` : ""}</label>${inner}</div>`;
  const inp = (id, v, extra) => `<input class="inp" id="${id}" value="${esc(v == null ? "" : v)}" ${extra || ""}>`;
  const txt = (id, v, rows, max) => `<textarea class="txt" id="${id}" rows="${rows || 3}" maxlength="${max || 1000}">${esc(v == null ? "" : v)}</textarea>`;
  const sel = (id, opts, cur) => `<select class="sel" id="${id}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const chk = (id, label, on) => `<label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="${id}"${on ? " checked" : ""}> ${esc(label)}</label>`;

  /* ---------------- tabs + badge ---------------- */
  let attn = null, attnAt = 0;
  async function attention(force) {
    if (!force && attn !== null && Date.now() - attnAt < 8000) return attn;
    try {
      const rows = must(await sb.from("pr_orders").select("pay_status,kind,amount,status").is("deleted_at", null).in("status", ["new", "confirmed", "in_progress"])) || [];
      attn = { pay: rows.filter((o) => o.pay_status === "pending").length, quote: rows.filter((o) => o.kind === "quote" && o.amount == null && o.status === "new").length, fresh: rows.filter((o) => o.status === "new" && o.kind === "free").length };
      let sp = 0; try { const r = await sb.from("pr_sub_periods").select("id", { count: "exact", head: true }).eq("pay_status", "pending").eq("status", "open"); sp = (r && r.count) || 0; } catch (e) { /* optional */ }
      attn.sub = sp; attn.total = attn.pay + attn.quote + attn.fresh + sp; attnAt = Date.now();
    } catch (e) { /* keep the last numbers */ }
    return attn;
  }
  async function refreshBadges(force) {
    const a = await attention(force), n = a ? a.total : 0;
    $$("[data-badge='ads']").forEach((b) => { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); });
  }
  const TABS = [["ads", "Ads", "#/ads"], ["orders", "PR orders", "#/pr"], ["subs", "Subscriptions", "#/pr/subs"], ["customers", "Customers", "#/pr/customers"], ["revenue", "Revenue & charges", "#/pr/revenue"], ["schedule", "Schedule", "#/pr/schedule"], ["services", "Services", "#/pr/services"], ["coupons", "Coupons", "#/pr/coupons"], ["campaigns", "Free campaigns", "#/pr/campaigns"], ["work", "Our work", "#/pr/work"], ["settings", "Page & stats", "#/pr/settings"]];
  const tabs = (active) => `<div class="co-tabs" role="tablist" aria-label="Ads and PR">${TABS.map(([k, t, h]) => `<a href="${h}" role="tab" class="${k === active ? "on" : ""}" ${k === active ? 'aria-selected="true"' : ""}>${esc(t)}${k === "orders" && attn && attn.total ? `<i>${attn.total > 99 ? "99+" : attn.total}</i>` : ""}${k === "subs" && attn && attn.sub ? `<i>${attn.sub}</i>` : ""}</a>`).join("")}</div>`;

  const handles = (h) => h === "pr" || h === "subs" || h.indexOf("pr/") === 0 || h === "company-coupons" || h === "company-customers" || h === "people-customers";
  function render(h, view) {
    if (h === "pr") return viewOrders(view);
    if (h === "pr/subs" || h === "subs") return viewSubs(view);
    if (h === "pr/customers") return viewCustomers(view);
    if (h === "company-customers") return viewCustomers(view, "co");      // same list, shown inside the Companies tabs
    if (h === "people-customers") return viewCustomers(view, "users");   // same list, shown inside the People tabs
    if (h === "pr/revenue") return viewRevenue(view);
    if (h === "pr/schedule") return viewSchedule(view);
    if (h === "pr/services") return viewServices(view);
    if (h === "pr/coupons") return viewCoupons(view, "pr");
    if (h === "company-coupons") return viewCoupons(view, "listing");
    if (h === "pr/campaigns") return viewCampaigns(view);
    if (h === "pr/work") return viewWork(view);
    if (h === "pr/settings") return viewSettings(view);
    location.hash = "#/pr";
  }
  const head = (title, extra) => `<div class="page-h"><h1>${esc(title)}</h1>${extra || ""}</div>`;

  const dhakaToday = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
  const shiftDay = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const fmtDay = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const fmtDayS = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const liveOrder = (o) => o && !o.deleted_at && !["cancelled", "rejected"].includes(o.status);
  /* move one booked item to another day (the database checks the seats; “override” lets you go over the limit on purpose) */
  function moveDialog(b, label) {
    return new Promise((resolve) => {
      let moved = false;
      dialog({ title: "Change publish date", ok: "Move", html: `<p><b>${esc(label || "")}</b><br><span class="muted">Now: ${esc(fmtDay(b.day))}. The buyer is notified.</span></p>${fld("mv-d", "New date", inp("mv-d", b.day, 'type="date"'))}${chk("mv-f", "Allow even if that day is already full (override)", false)}`,
        onSave: async (bg) => { const d = val(bg, "mv-d"); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Pick a date."); must(await sb.rpc("admin_pr_move_booking", { p_id: b.id, p_day: d, p_force: val(bg, "mv-f") })); moved = d; } }).then((ok) => resolve(ok ? moved : false));
    });
  }

  /* ---------------- ORDERS ---------------- */
  async function viewOrders(view) {
    bind(view);
    view.innerHTML = head("PR orders") + tabs("orders") + loadingCard();
    let rows, svcs, bkAll, drafts;
    try {
      [rows, svcs, bkAll, drafts] = await Promise.all([fetchAll(() => sb.from("pr_orders").select("*").is("deleted_at", null).order("created_at", { ascending: false }).order("id")), sb.from("pr_services").select("id,icon,key"), fetchAll(() => sb.from("pr_bookings").select("id,order_id,day,slot_group").order("day").order("id")), fetchAll(() => sb.from("pr_order_drafts").select("*").is("submitted_at", null).is("deleted_at", null).order("updated_at", { ascending: false }).order("id"))]);
      rows = must(rows) || []; svcs = must(svcs) || []; bkAll = must(bkAll) || []; drafts = must(drafts) || [];
    } catch (e) { view.innerHTML = head("PR orders") + tabs("orders") + errorCard(e); return; }
    if (!view.isConnected) return;
    await attention(true); refreshBadges();
    const TL = TLS(); if (TL) { try { await TL.crmLoad(); TL.bindCrm(view); } catch (e) { /* notes are optional */ } }
    const ico = {}; svcs.forEach((s) => (ico[s.id] = s.icon));
    const bks = {}; bkAll.forEach((b) => (bks[b.order_id] = bks[b.order_id] || []).push(b));
    const live = rows.filter((o) => !["cancelled", "rejected"].includes(o.status));
    const paidSum = rows.filter((o) => o.pay_status === "verified" && o.kind !== "free").reduce((n, o) => n + Number(o.amount || 0), 0);
    const waiting = rows.filter((o) => o.pay_status === "pending").length, quotes = rows.filter((o) => o.kind === "quote" && o.amount == null && o.status === "new").length;
    const pre = window.VOSB_PR_OPEN || {}; window.VOSB_PR_OPEN = null;
    const st = { q: pre.q || "", s: "all", p: "all", v: "all", m: "orders", d: "all" }, keepMode = pre.mode || view._prm || "orders";
    const svcNames = [...new Map(rows.concat(drafts).map((o) => [o.service_key, o.service_name_en])).entries()];
    const dT = dhakaToday(), dN = new Date(Date.now() + 6 * 3600e3 + 86400e3).toISOString().slice(0, 10);
    const dueOn = (o, day) => !["delivered", "cancelled", "rejected"].includes(o.status) && (bks[o.id] || []).some((b) => b.day === day);
    const cT = rows.filter((o) => dueOn(o, dT)).length, cN = rows.filter((o) => dueOn(o, dN)).length;
    view.innerHTML = head("PR orders", `<span class="exp-row"><button type="button" class="b b-line b-sm" data-exp="pr_clients" data-act="1" title="Clients with an order that is not cancelled or rejected">⬇ Active clients (CSV)</button><button type="button" class="b b-line b-sm" data-exp="pr_clients" data-act="0">⬇ All clients (CSV)</button><button type="button" class="b b-line b-sm" data-exp="pr_drafts" data-act="0" title="People who started an order but did not submit it (name, e-mail, phone)">⬇ Not submitted (CSV)</button></span>`) + tabs("orders") + `
      <div class="tiles">
        <div class="tile r"><small>Payments to verify</small><b>${fmtN(waiting)}</b></div>
        <div class="tile"><small>Quotes to price</small><b>${fmtN(quotes)}</b></div>
        <div class="tile g"><small>Revenue (verified)</small><b>${esc(bdt(paidSum))}</b></div>
        <div class="tile k"><small>Active orders</small><b>${fmtN(live.length)}</b></div>
        <div class="tile"><small>Not submitted</small><b>${fmtN(drafts.length)}</b></div>
      </div>
      <div class="exp-row pr-mode" role="tablist" aria-label="Orders or unsubmitted forms"><button type="button" class="b b-sm b-orange" data-m="orders" role="tab" aria-selected="true">Orders <span class="muted-w">${fmtN(rows.length)}</span></button><button type="button" class="b b-sm b-line" data-m="drafts" role="tab" aria-selected="false">Not submitted <span class="muted-w">${fmtN(drafts.length)}</span></button></div>
      <div class="exp-row pr-mode" id="pubrow" style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0" role="group" aria-label="Posts to publish soon"><span class="muted-w" style="align-self:center">📅 To publish:</span>
        <button type="button" class="b b-sm b-orange" data-d="all">All dates</button>
        <button type="button" class="b b-sm b-line" data-d="today" title="Orders not yet delivered with a publish date of today (Dhaka)">Today <span class="muted-w">${fmtN(cT)}</span></button>
        <button type="button" class="b b-sm b-line" data-d="tomorrow" title="Orders not yet delivered with a publish date of tomorrow (Dhaka)">Tomorrow <span class="muted-w">${fmtN(cN)}</span></button>
</div>
      <div class="msg info">bKash “Send Money” cannot be confirmed automatically: open your bKash app/SMS, find the TrxID shown below with the same amount, then press <b>Verify</b>. For quote orders, press <b>Manage</b> and type the price — the buyer is notified and can pay from their “My orders” page.</div>
      <div class="co-filters pr-filters"><input class="inp" id="q" type="search" placeholder="Search order no., brand, name, phone, e-mail, TrxID…" aria-label="Search" autocomplete="off" value="${esc(st.q)}">
        <select class="sel" id="fs" aria-label="Order status"><option value="all">All statuses</option>${ORD_ST.map((s) => `<option value="${s}">${ORD_L[s]}</option>`).join("")}</select>
        <select class="sel" id="fp" aria-label="Payment"><option value="all">All payments</option>${PAY_ST.map((s) => `<option value="${s}">${PAY_L[s]}</option>`).join("")}</select>
        <select class="sel" id="fv" aria-label="Service"><option value="all">All services</option>${svcNames.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join("")}</select></div>
      <p class="muted co-count" id="cnt" aria-live="polite"></p><div class="rows" id="list"></div>`;
    const rank = (o) => (o.pay_status === "pending" ? 0 : o.kind === "quote" && o.amount == null && o.status === "new" ? 1 : o.status === "new" ? 2 : ["confirmed", "in_progress"].includes(o.status) ? 3 : 4);
    const paintDrafts = () => {
      const q = st.q.toLowerCase();
      const l = drafts.filter((d) => (st.v === "all" || d.service_key === st.v) && (!q || [d.user_email, d.brief && d.brief.brand, d.brief && d.brief.name, d.brief && d.brief.phone, d.brief && d.brief.email].some((x) => (x || "").toLowerCase().includes(q))));
      $("#cnt", view).textContent = `${l.length} unsubmitted form${l.length === 1 ? "" : "s"} — the person started the order form but did not press submit`;
      $("#list", view).innerHTML = l.length ? l.map((d) => {
        const br = d.brief || {}, nx = Object.keys(d.extra || {}).length, dts = Array.isArray(d.dates) ? d.dates : [];
        return `<div class="row pr-row"><div class="th co-logo">${esc(ico[d.service_id] || "📣")}</div><div class="ti"><h3>${esc(d.service_name_en)}${d.qty > 1 ? " × " + d.qty : ""} ${pill("draft", "Not submitted")}</h3>
          <div class="meta"><span>${esc(br.brand || "—")}</span><span>${esc(br.name || "")}</span><span>${br.phone ? `<a href="tel:${esc(br.phone)}">${esc(br.phone)}</a>` : ""}</span><span>${br.email ? `<a href="mailto:${esc(br.email)}">${esc(br.email)}</a>` : d.user_email ? `<a href="mailto:${esc(d.user_email)}">${esc(d.user_email)}</a>` : ""}</span><span>Last edited ${esc(fmtDT(d.updated_at))}</span></div>
          ${br.what ? `<div class="meta"><span>${esc(String(br.what).slice(0, 240))}${String(br.what).length > 240 ? "…" : ""}</span></div>` : ""}
          <div class="meta">${dts.length ? `<span>📅 ${dts.map((x) => esc(fmtDayS(x))).join(" · ")}</span>` : ""}${d.coupon ? `<span>Coupon <b>${esc(d.coupon)}</b></span>` : ""}${nx ? `<span>${nx} extra answer${nx === 1 ? "" : "s"}</span>` : ""}</div>
          ${TL ? `<details class="crm-d"><summary>Follow-up &amp; notes ${TL.crmBadge(d.user_id)}</summary>${TL.crmPanel(d.user_id, br.name || br.brand || d.user_email, br.phone, br.email || d.user_email, { kind: "draft", service: d.service_name_en, brand: br.brand, svcKey: d.service_key })}</details>` : ""}</div>
          <div class="acts"><button type="button" class="b b-line b-sm" data-a="dismiss" data-id="${esc(d.id)}" title="Hide this from the list (kept in the database)">Dismiss</button></div></div>`;
      }).join("") : `<div class="empty"><b>No unsubmitted forms</b>When someone fills in the order form but does not submit it, it shows up here with their contact details.</div>`;
    };
    const paint = () => {
      if (st.m === "drafts") return paintDrafts();
      const q = st.q.toLowerCase();
      const l = rows.filter((o) => (st.s === "all" || o.status === st.s) && (st.p === "all" || o.pay_status === st.p) && (st.v === "all" || o.service_key === st.v) && (st.d === "all" || dueOn(o, st.d === "today" ? dT : dN))
        && (!q || [o.order_no, o.user_email, o.trx_id, o.sender_msisdn, o.brief && o.brief.brand, o.brief && o.brief.name, o.brief && o.brief.phone, o.brief && o.brief.email].some((x) => (x || "").toLowerCase().includes(q))))
        .sort((a, b) => rank(a) - rank(b) || (b.created_at || "").localeCompare(a.created_at || ""));
      $("#cnt", view).textContent = `${l.length} order${l.length === 1 ? "" : "s"}${st.d === "all" ? "" : " to publish " + st.d + " (not yet delivered)"}`;
      $("#list", view).innerHTML = l.length ? l.map((o) => {
        const br = o.brief || {}, quote = o.kind === "quote" && o.amount == null;
        const amt = quote ? `<span class="pill pr-pending">Needs price</span>` : o.kind === "free" ? pill("verified", "Free campaign") : o.kind === "subscription" ? pill("verified", "In subscription") : `${esc(bdt(o.amount))}`;
        return `<div class="row pr-row"><div class="th co-logo">${esc(ico[o.service_id] || "📣")}</div><div class="ti"><h3>${esc(o.service_name_en)}${o.qty > 1 ? " × " + o.qty : ""} <small>· ${amt}</small> ${pill(o.status, ORD_L[o.status])}${o.kind !== "free" && !quote ? " " + pill(o.pay_status, PAY_L[o.pay_status]) : ""}</h3>
          <div class="meta"><span><b>${esc(o.order_no)}</b></span><span>${esc(br.brand || "—")}</span><span>${esc(br.name || "")}</span><span>${br.phone ? `<a href="tel:${esc(br.phone)}">${esc(br.phone)}</a>` : ""}</span><span>${br.email ? `<a href="mailto:${esc(br.email)}">${esc(br.email)}</a>` : ""}</span><span>${esc(fmtDT(o.created_at))}</span></div>
          ${(bks[o.id] || []).length ? `<div class="meta"><span>📅 <b>Publish:</b> ${bks[o.id].map((b) => esc(fmtDayS(b.day))).join(" · ")}</span></div>` : ""}
          <div class="meta">${o.trx_id ? `<span>TrxID <code class="co-trx">${esc(o.trx_id)}</code> ${copyBtn(o.trx_id, "TrxID")}</span><span>${esc(String(o.pay_method || "").toUpperCase())} from ${esc(o.sender_msisdn || "")}</span>` : ""}${o.coupon_code ? `<span>Coupon <b>${esc(o.coupon_code)}</b> −${esc(bdt(o.discount))}</span>` : ""}${o.admin_note ? `<span>Note: ${esc(o.admin_note)}</span>` : ""}</div></div>
          <div class="acts">${o.pay_status === "pending" ? `<button type="button" class="b b-green b-sm" data-a="verify" data-id="${esc(o.id)}">Verify</button><button type="button" class="b b-red b-sm" data-a="reject" data-id="${esc(o.id)}">Reject</button>` : ""}<button type="button" class="b b-line b-sm" data-a="manage" data-id="${esc(o.id)}">Manage</button></div></div>`;
      }).join("") : `<div class="empty"><b>No orders</b>Nothing matches these filters.</div>`;
    };
    paint();
    $("#q", view).addEventListener("input", (e) => { st.q = e.target.value.trim(); paint(); });
    $$("[data-m]", view).forEach((b) => b.addEventListener("click", () => {
      st.m = view._prm = b.dataset.m;
      $$("[data-m]", view).forEach((x) => { const on = x === b; x.classList.toggle("b-orange", on); x.classList.toggle("b-line", !on); x.setAttribute("aria-selected", on ? "true" : "false"); });
      $("#fs", view).style.display = $("#fp", view).style.display = $("#pubrow", view).style.display = st.m === "drafts" ? "none" : "";
      paint();
    }));
    $$("[data-d]", view).forEach((b) => b.addEventListener("click", () => {
      st.d = b.dataset.d === st.d && st.d !== "all" ? "all" : b.dataset.d;
      $$("[data-d]", view).forEach((x) => { const on = x.dataset.d === st.d; x.classList.toggle("b-orange", on); x.classList.toggle("b-line", !on); x.setAttribute("aria-pressed", on ? "true" : "false"); });
      paint();
    }));
    $("#fs", view).addEventListener("change", (e) => { st.s = e.target.value; paint(); });
    $("#fp", view).addEventListener("change", (e) => { st.p = e.target.value; paint(); });
    $("#fv", view).addEventListener("change", (e) => { st.v = e.target.value; paint(); });
    if (keepMode === "drafts") { const mb = $('[data-m="drafts"]', view); if (mb) mb.click(); }
    const reload = async () => { const y = window.scrollY; await viewOrders(view); window.scrollTo(0, y); refreshBadges(true); };
    const byId = (id) => rows.find((o) => o.id === id);
    view._h.copy = (b) => copyText(b.dataset.v).then(() => toast("Copied", "ok"));
    view._h.dismiss = (b) => busy(b, async () => {
      if (!(await modal({ title: "Hide this unsubmitted form?", body: "It disappears from this list. It stays in the database and comes back if the person edits the form again.", ok: "Hide" }))) return;
      must(await sb.rpc("admin_pr_dismiss_draft", { p_id: b.dataset.id })); toast("Hidden", "ok"); await reload();
    });
    view._h.verify = (b) => busy(b, async () => {
      if (!(await modal({ title: "Confirm payment received?", body: "Only verify after you see this exact TrxID and amount in the bKash account.", ok: "Yes, verified" }))) return;
      must(await sb.rpc("admin_pr_set_order", { p_id: b.dataset.id, p: { pay_status: "verified" } }));
      toast("Payment verified — buyer notified", "ok"); await reload();
    });
    view._h.reject = (b) => busy(b, async () => {
      const ok = await dialog({ title: "Reject this payment", ok: "Reject payment", html: `<p>The buyer sees this note (e.g. “TrxID not found in our bKash account”).</p>${fld("rj", "Reason *", txt("rj", "", 3, 600))}`,
        onSave: async (bg) => { const r = val(bg, "rj"); if (!r) throw new Error("Please write the reason first."); must(await sb.rpc("admin_pr_set_order", { p_id: b.dataset.id, p: { pay_status: "rejected", admin_note: r } })); } });
      if (ok) { toast("Payment rejected — buyer notified", "ok"); await reload(); }
    });
    view._h.manage = (b) => busy(b, async () => { const o = byId(b.dataset.id); if (!o) return; const r = await manage(Object.assign({ service_icon: ico[o.service_id] }, o), bks[o.id] || []); if (r) { toast(r === "moved" ? "Date changed" : "Order saved", "ok"); await reload(); } });
  }

  async function manage(o, bookings) {
    let moved = false;
    let priv = ""; try { const r = must(await sb.from("pr_order_private").select("internal_note").eq("order_id", o.id).maybeSingle()); priv = (r && r.internal_note) || ""; } catch (e) { /* none yet */ }
    const br = o.brief || {}, setKey = F.SET_OF[o.service_key] || "other", order = F.CORE.concat(["what"], F.SETS[setKey] || [], ["notes"]);
    const lab = (k) => { const ov = (F.OVR[o.service_key] || {})[k], d = F.F[k]; return ov ? ov[1] : d ? d[1] : k; };
    const shown = order.filter((k) => br[k]).concat(Object.keys(br).filter((k) => !order.includes(k) && k !== "extra"));
    const opt = (k, v) => { const d = F.F[k]; const m = d && d[5] ? d[5].find((x) => x[0] === v) : null; return m ? m[2] : v; };
    const val2 = (k) => { const v = String(br[k]); if (/^https?:\/\//i.test(v)) return `<a href="${esc(safeHref(v))}" target="_blank" rel="noopener noreferrer">${esc(v)}</a>`; if (k === "phone") return `<a href="tel:${esc(v.replace(/[^\d+]/g, ""))}">${esc(v)}</a>`; if (k === "email") return `<a href="mailto:${esc(v)}">${esc(v)}</a>`; return esc(opt(k, v)); };
    const kv = (k) => `<div class="mo-kv${String(br[k]).length > 60 ? " long" : ""}"><span>${esc(lab(k))}</span><div>${val2(k)}</div></div>`;
    const contactKeys = shown.filter((k) => F.CORE.includes(k)), briefKeys = shown.filter((k) => !F.CORE.includes(k));
    const extras = (Array.isArray(br.extra) ? br.extra : []).map((x) => `<div class="mo-kv${String(x.v || "").length > 60 ? " long" : ""}"><span>${esc(x.en || x.id)}</span><div>${/^https?:\/\//i.test(x.v) ? `<a href="${esc(safeHref(x.v))}" target="_blank" rel="noopener noreferrer">${esc(x.v)}</a>` : esc(x.v)}</div></div>`).join("");
    const verified = o.pay_status === "verified";
    const dates = (bookings || []).length ? `<section class="mo-card"><h3>📅 Publish dates</h3><p class="muted mo-sub">The buyer is notified when you change a date.</p><div class="pr-bks">${bookings.map((b) => `<span class="pr-bk" data-bk="${esc(b.id)}"><b>${esc(fmtDay(b.day))}</b> <button type="button" class="b b-line b-sm" data-mv="${esc(b.id)}">Change</button></span>`).join("")}</div></section>` : "";
    const quote = o.kind === "quote" && o.amount == null;
    const fl = (id, label, inner, hint) => `<div class="mo-f"><label for="${id}">${esc(label)}</label>${inner}${hint ? `<small class="mo-hint">${hint}</small>` : ""}</div>`;
    const stat = (k, v) => `<div class="mo-st"><small>${k}</small><b>${v}</b></div>`;
    const html = `<header class="mo-head"><div class="mo-ic">${esc((o.service_icon) || "📣")}</div><div class="mo-ht"><b>${esc(o.service_name_en)}${o.qty > 1 ? " × " + o.qty : ""}</b><span>${esc(o.order_no)} · ${esc(fmtDT(o.created_at))}</span></div>
        <div class="mo-pills">${pill(o.status, ORD_L[o.status] || o.status)}${pill(o.pay_status, o.pay_status === "verified" && o.kind !== "quote" && o.amount != null && Number(o.amount) === 0 ? "No charge" : (PAY_L[o.pay_status] || o.pay_status))}</div></header>
      <div class="mo-strip">${stat(quote ? "Price" : "Amount", quote ? "Not set" : esc(bdt(o.amount)))}${stat("Buyer", `<span class="mo-em">${esc(o.user_email || "—")}</span>`)}${o.coupon_code ? stat("Coupon", `${esc(o.coupon_code)} <span class="muted">−${esc(bdt(o.discount))}</span>`) : ""}${o.trx_id ? stat("bKash TrxID", `<span class="co-trx">${esc(o.trx_id)}</span> <button type="button" class="b b-ghost b-sm" data-copyv="${esc(o.trx_id)}" aria-label="Copy TrxID">⧉</button><span class="mo-sm">from ${esc(o.sender_msisdn || "")}</span>`) : ""}</div>
      <div class="mo-grid">
        <div class="mo-col">
          <section class="mo-card"><h3>Contact</h3>${contactKeys.map(kv).join("") || '<p class="muted">No details.</p>'}</section>
          <section class="mo-card"><h3>Brief</h3>${briefKeys.map(kv).join("") + extras || '<p class="muted">No details.</p>'}</section>
          ${dates}
        </div>
        <aside class="mo-side"><section class="mo-card mo-form"><h3>Update this order</h3>
            <div class="mo-row2">${fl("m-st", "Order status", sel("m-st", ORD_ST.map((s) => [s, ORD_L[s]]), o.status))}${fl("m-pay", "Payment status", sel("m-pay", PAY_ST.map((s) => [s, PAY_L[s]]), o.pay_status))}</div>
            <p class="mo-hint mo-warn">Changing the payment status notifies the buyer.</p>
            ${fl("m-amt", quote ? "Price (৳) — set the quote" : "Amount (৳)", inp("m-amt", o.amount == null ? "" : o.amount, `inputmode="decimal" ${verified ? "disabled" : ""}`), verified ? "🔒 Locked — payment is verified." : "")}
            ${fl("m-note", "Message to the buyer", txt("m-note", o.admin_note || "", 3, 600), "Shown on their “My orders” page.")}
            ${fl("m-url", "Published link", inp("m-url", o.delivered_url || "", 'placeholder="https://…" inputmode="url"'), "Shown to the buyer once delivered.")}
            ${fl("m-int", "Internal note", txt("m-int", priv, 3, 1000), "Only admins can see this.")}</section>
        </aside>
      </div>`;
    const res = await dialog({ title: "Manage order", html, wide: true, cls: "mo", ok: "Save changes",
      onOpen: (bg) => bg.addEventListener("click", async (e) => {
        const m = e.target.closest("[data-mv]"); if (!m) return; e.preventDefault();
        const b = (bookings || []).find((x) => x.id === m.dataset.mv); if (!b) return;
        const d = await moveDialog(b, o.order_no + " · " + o.service_name_en);
        if (d) { b.day = d; moved = true; const t = bg.querySelector(`[data-bk="${b.id}"] b`); if (t) t.textContent = fmtDay(d); toast("Date changed — buyer notified", "ok"); }
      }),
      onSave: async (bg) => {
      const p = {}, st = val(bg, "m-st"), ps = val(bg, "m-pay"), amtRaw = val(bg, "m-amt");
      if (st !== o.status) p.status = st;
      if (ps !== o.pay_status) p.pay_status = ps;
      if (!verified) { const a = num(amtRaw); if (Number.isNaN(a)) throw new Error("Amount must be a number."); if ((a == null ? null : a) !== (o.amount == null ? null : Number(o.amount))) p.amount = a == null ? "" : String(a); }
      p.admin_note = val(bg, "m-note"); p.delivered_url = val(bg, "m-url"); p.internal_note = val(bg, "m-int");
      must(await sb.rpc("admin_pr_set_order", { p_id: o.id, p }));
    } });
    return res ? true : moved ? "moved" : false;
  }

  /* ---------------- SERVICES ---------------- */
  async function viewServices(view) {
    bind(view);
    view.innerHTML = head("Services & prices") + tabs("services") + loadingCard();
    let rows, groups;
    try { [rows, groups] = await Promise.all([sb.from("pr_services").select("*").order("sort").order("name_en"), sb.from("pr_slot_groups").select("*").order("sort")]); rows = must(rows) || []; groups = must(groups) || []; } catch (e) { view.innerHTML = head("Services & prices") + tabs("services") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const gname = {}; groups.forEach((g) => (gname[g.key] = g.name_en));
    const st = { removed: false, all: false };
    view.innerHTML = head("Services & prices", `<button type="button" class="b b-orange" data-a="add">➕ New service</button>`) + tabs("services") + `
      <div class="msg info"><b>Change a price fast:</b> type the new amount in the box and press <b>Save price</b> (empty = “Get a quote”). Use <b>Edit</b> for everything else — description, notice for buyers, <b>extra questions</b> to collect, and the <b>booking calendar group</b>. Prices are in Bangladeshi Taka (৳). Services that are switched off are hidden from the page.</div>
      <label class="chk" style="margin:0 2px 12px"><input type="checkbox" id="rm"> Show removed services</label><div class="rows" id="list"></div>`;
    const paint = () => {
      const l = rows.filter((s) => (st.removed ? !!s.deleted_at : !s.deleted_at));
      $("#list", view).innerHTML = l.length ? l.map((s) => { const xf = Array.isArray(s.extra_fields) ? s.extra_fields.length : 0; return `<div class="row pr-row"><div class="th co-logo">${esc(s.icon)}</div><div class="ti"><h3>${esc(s.name_en)} <small>· ${s.price == null ? "Quote" : esc(bdt(s.price)) + " " + esc(s.unit_en)}</small> ${s.active ? pill("verified", "On") : pill("none", "Off")}${s.popular ? " " + pill("new", "Popular") : ""}</h3>
        <div class="meta"><span>${esc(s.name_bn)}</span><span>key: <code>${esc(s.key)}</code></span><span>${esc((CATS.find((c) => c[0] === s.category) || [0, s.category])[1])}</span><span>qty ${s.min_qty}–${s.max_qty}</span><span>order ${s.sort}</span><span>${s.slot_group ? "📅 " + esc(gname[s.slot_group] || s.slot_group) : "no calendar"}</span>${xf ? `<span>${xf} extra question${xf > 1 ? "s" : ""}</span>` : ""}${s.notice_en || s.notice_bn ? `<span>ℹ️ notice</span>` : ""}</div>
        ${s.deleted_at ? "" : `<div class="pr-qp"><b>৳</b><input class="inp" data-qp="${esc(s.id)}" value="${s.price == null ? "" : esc(s.price)}" inputmode="decimal" placeholder="quote" aria-label="Price of ${esc(s.name_en)}"><button type="button" class="b b-line b-sm" data-a="qp" data-id="${esc(s.id)}">Save price</button></div>`}</div>
        <div class="acts">${s.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(s.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="toggle" data-id="${esc(s.id)}">${s.active ? "Turn off" : "Turn on"}</button><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(s.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="remove" data-id="${esc(s.id)}">Remove</button>`}</div></div>`; }).join("")
        : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No services yet"}</b></div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    if (!view._qpk) { view._qpk = true; view.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.qp) { e.preventDefault(); const b = view.querySelector(`[data-a="qp"][data-id="${e.target.dataset.qp}"]`); if (b) b.click(); } }); }
    const reload = async () => { const y = window.scrollY; await viewServices(view); window.scrollTo(0, y); };
    const byId = (id) => rows.find((s) => s.id === id);
    const upd = async (id, patch) => { must(await sb.from("pr_services").update(Object.assign({ updated_at: new Date().toISOString() }, patch)).eq("id", id)); };
    view._h.qp = (b) => busy(b, async () => {
      const s = byId(b.dataset.id), i = view.querySelector(`[data-qp="${b.dataset.id}"]`), v = num(i.value);
      if (Number.isNaN(v) || (v != null && (v < 0 || v > 1e8))) throw new Error("Price must be a number (or empty for a quote).");
      if ((v == null ? null : v) === (s.price == null ? null : Number(s.price))) { toast("Price unchanged", ""); return; }
      await upd(s.id, { price: v }); toast(`${s.name_en}: ${v == null ? "now “Get a quote”" : "price set to " + bdt(v)} — live on /pr`, "ok"); await reload();
    });
    view._h.toggle = (b) => busy(b, async () => { const s = byId(b.dataset.id); await upd(s.id, { active: !s.active }); await reload(); });
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this service?", body: "It disappears from the page. Old orders keep their details and you can restore it any time.", ok: "Remove", danger: true }))) return; await upd(b.dataset.id, { deleted_at: new Date().toISOString(), active: false }); await reload(); });
    view._h.restore = (b) => busy(b, async () => { await upd(b.dataset.id, { deleted_at: null }); await reload(); });
    view._h.add = () => svcForm(null, groups).then((ok) => ok && reload());
    view._h.edit = (b) => svcForm(byId(b.dataset.id), groups).then((ok) => ok && reload());
  }
  const XF_TYPES = [["text", "Short text"], ["textarea", "Long text"], ["select", "Choice list"], ["number", "Number"], ["url", "Link (URL)"], ["date", "Date"]];
  const xfRow = (f) => `<div class="pr-xf" data-xf data-id="${esc(f.id || "")}"><div class="pr-xf-r1"><input class="inp" data-k="en" maxlength="80" placeholder="Question (English) *" aria-label="Question in English" value="${esc(f.en || "")}"><input class="inp" data-k="bn" maxlength="80" placeholder="প্রশ্ন (Bangla)" aria-label="Question in Bangla" value="${esc(f.bn || "")}"></div>
    <div class="pr-xf-r2"><select class="sel" data-k="type" aria-label="Field type">${XF_TYPES.map(([v, t]) => `<option value="${v}"${(f.type || "text") === v ? " selected" : ""}>${t}</option>`).join("")}</select>
      <label class="chk"><input type="checkbox" data-k="req"${f.required ? " checked" : ""}> Required</label><button type="button" class="b b-ghost b-sm" data-xr>✕ Remove</button></div>
    <textarea class="txt" data-k="opts" rows="3" maxlength="600" placeholder="One choice per line — English | বাংলা&#10;Image | ছবি&#10;Video | ভিডিও"${(f.type || "text") === "select" ? "" : " hidden"}>${esc((f.options || []).map((o) => o.en + (o.bn && o.bn !== o.en ? " | " + o.bn : "")).join("\n"))}</textarea></div>`;
  function readXf(bg) {
    const out = [], seen = new Set();
    bg.querySelectorAll("[data-xf]").forEach((r, i) => {
      const g = (k) => r.querySelector(`[data-k="${k}"]`), en = g("en").value.trim(), bn = g("bn").value.trim(), type = g("type").value;
      if (!en && !bn && !g("opts").value.trim()) return;
      if (en.length < 2) throw new Error(`Question ${i + 1}: please write the English question.`);
      let id = r.dataset.id; if (!/^[a-z0-9_]{1,24}$/.test(id || "")) { id = "f" + Date.now().toString(36) + i; }
      while (seen.has(id)) id += "x"; seen.add(id);
      const f = { id, type, en, bn: bn || en, required: g("req").checked };
      if (type === "select") {
        f.options = g("opts").value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split("|").map((x) => x.trim()); return { en: p[0], bn: p[1] || p[0] }; }).filter((o) => o.en);
        if (f.options.length < 2) throw new Error(`“${en}”: add at least two choices (one per line).`);
        if (new Set(f.options.map((o) => o.en)).size !== f.options.length) throw new Error(`“${en}”: choices must be different.`);
      }
      out.push(f);
    });
    if (out.length > 12) throw new Error("At most 12 extra questions per service.");
    return out;
  }
  function svcForm(s, groups) {
    const n = !s; s = s || { key: "", category: "content", icon: "📣", name_bn: "", name_en: "", desc_bn: "", desc_en: "", unit_bn: "প্রতি আইটেম", unit_en: "per item", price: null, min_qty: 1, max_qty: 10, active: true, popular: false, sort: 100, slot_group: "article", notice_bn: "", notice_en: "", extra_fields: [] };
    const xf = Array.isArray(s.extra_fields) ? s.extra_fields : [];
    const html = `<div class="pr-two">${fld("s-ne", "Name (English) *", inp("s-ne", s.name_en, 'maxlength="120"'))}${fld("s-nb", "Name (Bangla) *", inp("s-nb", s.name_bn, 'maxlength="120"'))}</div>
      <div class="pr-two">${fld("s-de", "Description (English)", txt("s-de", s.desc_en, 3, 600))}${fld("s-db", "Description (Bangla)", txt("s-db", s.desc_bn, 3, 600))}</div>
      <div class="pr-two">${fld("s-ue", "Unit (English)", inp("s-ue", s.unit_en, 'maxlength="40" placeholder="per article"'))}${fld("s-ub", "Unit (Bangla)", inp("s-ub", s.unit_bn, 'maxlength="40" placeholder="প্রতি আর্টিকেল"'))}</div>
      <div class="pr-three">${fld("s-pr", "Price (৳)", inp("s-pr", s.price == null ? "" : s.price, 'inputmode="decimal" placeholder="empty = quote"'), "empty = “Get a quote”")}${fld("s-mn", "Min quantity", inp("s-mn", s.min_qty, 'inputmode="numeric"'))}${fld("s-mx", "Max quantity", inp("s-mx", s.max_qty, 'inputmode="numeric"'))}</div>
      <div class="pr-three">${fld("s-cat", "Group", sel("s-cat", CATS, s.category))}${fld("s-ic", "Icon (emoji)", inp("s-ic", s.icon, 'maxlength="8"'))}${fld("s-so", "Order (small = first)", inp("s-so", s.sort, 'inputmode="numeric"'))}</div>
      ${n ? fld("s-key", "Short key *", inp("s-key", "", 'maxlength="40" placeholder="e.g. podcast_ad" autocapitalize="off"'), "letters, numbers, - and _ only; cannot be changed later") : `<p class="muted" style="margin:0 0 10px">Key: <code>${esc(s.key)}</code></p>`}
      <div class="pr-sec-a"><h3>📅 Booking calendar</h3>${fld("s-sg", "Publishing group", sel("s-sg", [["", "— No calendar (buyer just writes a preferred date) —"]].concat(groups.map((g) => [g.key, `${g.name_en} · max ${g.daily_cap} per day`])), s.slot_group || ""), "services in the same group share the daily seats, so the same date can never be double-booked — set seats per day under Schedule")}</div>
      <div class="pr-sec-a"><h3>ℹ️ Notice for buyers</h3><div class="pr-two">${fld("s-ne2", "Notice (English)", txt("s-ne2", s.notice_en || "", 2, 500), "shown on the service card and the order form")}${fld("s-nb2", "Notice (Bangla)", txt("s-nb2", s.notice_bn || "", 2, 500))}</div></div>
      <div class="pr-sec-a"><h3>📝 Extra questions for this service</h3><p class="muted" style="margin:0 0 8px">Anything else you need from the buyer — e.g. “Page link to tag”, “Preferred time”, “Choose a package”. Answers appear in the order, next to the brief.</p>
        <div id="xf-list">${xf.map(xfRow).join("")}</div><button type="button" class="b b-line b-sm" id="xf-add">➕ Add a question</button></div>
      ${chk("s-ac", "Show this service on the page", s.active)}${chk("s-po", "Mark as “Popular”", s.popular)}`;
    return dialog({ title: n ? "New service" : "Edit service", html, wide: true,
      onOpen: (bg) => {
        bg.addEventListener("click", (e) => {
          if (e.target.closest("#xf-add")) { const l = bg.querySelector("#xf-list"); if (l.children.length >= 12) return toast("At most 12 questions", "err"); l.insertAdjacentHTML("beforeend", xfRow({})); const last = l.lastElementChild.querySelector("input"); if (last) last.focus(); }
          const r = e.target.closest("[data-xr]"); if (r) r.closest("[data-xf]").remove();
        });
        bg.addEventListener("change", (e) => { if (e.target.dataset && e.target.dataset.k === "type") { const row = e.target.closest("[data-xf]"), o = row.querySelector('[data-k="opts"]'); o.hidden = e.target.value !== "select"; } });
      },
      onSave: async (bg) => {
      const price = num(val(bg, "s-pr")), mn = num(val(bg, "s-mn")), mx = num(val(bg, "s-mx")), so = num(val(bg, "s-so"));
      if (val(bg, "s-ne").length < 2 || val(bg, "s-nb").length < 2) throw new Error("Please give the name in both English and Bangla.");
      if (Number.isNaN(price) || (price != null && price < 0)) throw new Error("Price must be a number (or empty for a quote).");
      if (!mn || !mx || mn < 1 || mx > 50 || mx < mn) throw new Error("Quantity must be between 1 and 50 (max not below min).");
      const row = { name_en: val(bg, "s-ne"), name_bn: val(bg, "s-nb"), desc_en: val(bg, "s-de") || null, desc_bn: val(bg, "s-db") || null, unit_en: val(bg, "s-ue") || "per item", unit_bn: val(bg, "s-ub") || "প্রতি আইটেম",
        price, min_qty: mn, max_qty: mx, category: val(bg, "s-cat"), icon: val(bg, "s-ic") || "📣", sort: so == null || Number.isNaN(so) ? 100 : so, active: val(bg, "s-ac"), popular: val(bg, "s-po"),
        slot_group: val(bg, "s-sg") || null, notice_en: val(bg, "s-ne2") || null, notice_bn: val(bg, "s-nb2") || null, extra_fields: readXf(bg), updated_at: new Date().toISOString() };
      if (n) { const key = val(bg, "s-key").toLowerCase(); if (!/^[a-z0-9_-]{2,40}$/.test(key)) throw new Error("Key: 2–40 letters, numbers, - or _."); must(await sb.from("pr_services").insert(Object.assign({ key }, row))); }
      else must(await sb.from("pr_services").update(row).eq("id", s.id));
    } });
  }

  /* ---------------- COUPONS (central: every PR service + company listing) ---------------- */
  /* “Applies to” is stored as scope + service_keys:
       Everything → scope all, no keys · Company listing only → scope listing · All PR services → scope pr, no keys · Selected → scope all + the ticked keys (“listing” = company listing fee) */
  const appMode = (c) => c.scope === "listing" ? "listing" : c.scope === "sub" ? "sub" : !(c.service_keys && c.service_keys.length) ? (c.scope === "pr" ? "pr" : "all") : "sel";
  const appliesTo = (c, name) => { const m = appMode(c); return m === "all" ? "Everything (PR services, company listing and subscriptions)" : m === "sub" ? "Subscriptions only (all monthly plans)" : m === "pr" ? "All PR services and subscriptions" : m === "listing" ? "Company listing only" : "Only: " + c.service_keys.map((k) => k === "listing" ? "Company listing" : name[k] || k).join(", "); };
  /* The same coupon manager is used in two places: Ads & PR → Coupons (ctx "pr") and Companies → Coupons (ctx "listing").
     Both read and write the same central list; each one opens inside its own section (its own tab strip), lists the coupons that work
     there, and starts a new coupon with that section pre-selected. “All coupons” in the filter shows every code from either place. */
  const worksIn = (c, ctx) => { const m = appMode(c); return m === "all" || (ctx === "listing" ? m === "listing" || (m === "sel" && c.service_keys.includes("listing")) : m === "pr" || m === "sub" || (m === "sel" && c.service_keys.some((k) => k !== "listing"))); };
  async function viewCoupons(view, ctx) {
    ctx = ctx === "listing" ? "listing" : "pr";
    bind(view);
    const L = ctx === "listing", hd = (extra) => head(L ? "Company coupons" : "Coupons", extra);
    const tb = async () => (L && X.coTabs ? await X.coTabs("cpn") : tabs("coupons"));
    view.innerHTML = hd() + (await tb()) + loadingCard();
    let rows, used, lused, svcs, sused, plans;
    try {
      [rows, used, lused, svcs, sused, plans] = await Promise.all([sb.from("pr_coupons").select("*").order("created_at", { ascending: false }), fetchAll(() => sb.from("pr_orders").select("coupon_code,status,discount").not("coupon_code", "is", null).order("id")), fetchAll(() => sb.from("listing_payments").select("coupon_code,status,discount").not("coupon_code", "is", null).order("id")), sb.from("pr_services").select("key,name_en").is("deleted_at", null).order("sort").neq("key", "funding_listing"), fetchAll(() => sb.from("pr_sub_periods").select("coupon_code,status,discount").not("coupon_code", "is", null).order("id")), sb.from("pr_plans").select("key,name_en").is("deleted_at", null).order("sort")]);
      rows = must(rows) || []; used = must(used) || []; lused = must(lused) || []; svcs = (must(svcs) || []).concat((must(plans) || []).map((x) => ({ key: "sub:" + x.key, name_en: "✨ Subscription — " + x.name_en }))); sused = must(sused) || [];
    } catch (e) { view.innerHTML = hd() + (await tb()) + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const uses = {}, given = {}, usesAll = {}; let totalUses = 0, totalDisc = 0;
    const tally = (o, here) => { const k = o.coupon_code, d = Number(o.discount || 0); usesAll[k] = (usesAll[k] || 0) + 1; if (here) { uses[k] = (uses[k] || 0) + 1; given[k] = (given[k] || 0) + d; totalUses++; totalDisc += d; } };
    used.forEach((o) => { if (!["cancelled", "rejected"].includes(o.status)) tally(o, !L); });
    sused.forEach((o) => { if (o.status !== "cancelled") tally(o, !L); });
    lused.forEach((o) => { if (["pending", "verified"].includes(o.status)) tally(o, L); });
    const name = {}; svcs.forEach((s) => (name[s.key] = s.name_en));
    const st = { removed: false };
    const now = Date.now();
    const state = (c) => c.deleted_at ? "removed" : !c.active ? "off" : c.expires_at && new Date(c.expires_at) < now ? "expired" : c.starts_at && new Date(c.starts_at) > now ? "scheduled" : c.max_uses && (uses[c.code] || 0) >= c.max_uses ? "used up" : "live";
    const mine = (c) => c.scope !== "competition" && (st.all || worksIn(c, ctx));   // competition coupons are managed in Competition → Coupons
    const liveN = rows.filter((c) => c.scope !== "competition" && state(c) === "live" && worksIn(c, ctx)).length;
    view.innerHTML = hd(`<button type="button" class="b b-orange" data-a="add">➕ New coupon</button>`) + (await tb()) + `
      <div class="tiles"><div class="tile g"><small>Live coupons</small><b>${fmtN(liveN)}</b></div><div class="tile"><small>Times used ${L ? "on listing fees" : "on PR orders"}</small><b>${fmtN(totalUses)}</b></div><div class="tile k"><small>Discount given</small><b>${esc(bdt(totalDisc))}</b></div></div>
      <div class="msg info"><b>${L ? "Coupons for the company-listing fee." : "Coupons for PR services."}</b> The same coupon list is managed here and in ${L ? "Ads &amp; PR → Coupons" : "Companies → Coupons"} — a code you create in either place works wherever you let it. For each code choose <b>where it works</b>: everything, only the company-listing fee, all PR services, or just the services you tick. Buyers type the code on the order screen (PR) or on the listing payment screen and see the discount at once. A code counts as used once an order or payment with it exists; cancelled / rejected ones give the use back. A 100% coupon on the listing fee skips the payment step.</div>
      <div style="display:flex;gap:18px;flex-wrap:wrap;margin:0 2px 12px"><label class="chk"><input type="checkbox" id="al"> Also show coupons that only work in ${L ? "Ads &amp; PR" : "Companies"}</label><label class="chk"><input type="checkbox" id="rm"> Show removed coupons</label></div><div class="rows" id="list"></div>`;
    const paint = () => {
      const l = rows.filter((c) => (st.removed ? !!c.deleted_at : !c.deleted_at) && mine(c));
      $("#list", view).innerHTML = l.length ? l.map((c) => { const s = state(c); return `<div class="row pr-row"><div class="th co-logo">🏷️</div><div class="ti"><h3><code class="co-trx">${esc(c.code)}</code> <small>· ${c.kind === "percent" ? esc(String(Number(c.value))) + "% off" + (c.max_discount ? " (max " + esc(bdt(c.max_discount)) + ")" : "") : esc(bdt(c.value)) + " off"}</small> ${pill(s === "live" ? "verified" : s === "scheduled" ? "pending" : "none", s)}</h3>
        <div class="meta"><span class="pr-ap">🎯 ${esc(appliesTo(c, name))}</span><span>Used ${uses[c.code] || 0} here${c.max_uses ? " · " + (usesAll[c.code] || 0) + " / " + c.max_uses + " in total" : ""}</span>${given[c.code] ? `<span>saved buyers ${esc(bdt(given[c.code]))}</span>` : ""}<span>${c.per_user}× per person</span>${c.min_amount > 0 ? `<span>min order ${esc(bdt(c.min_amount))}</span>` : ""}<span>${c.starts_at ? "from " + esc(fmtDT(c.starts_at)) : ""}${c.expires_at ? " until " + esc(fmtDT(c.expires_at)) : ""}</span>${c.note ? `<span>${esc(c.note)}</span>` : ""}</div></div>
        <div class="acts">${c.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(c.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="toggle" data-id="${esc(c.id)}">${c.active ? "Turn off" : "Turn on"}</button><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(c.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="remove" data-id="${esc(c.id)}">Remove</button>`}</div></div>`; }).join("")
        : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No coupons here yet"}</b>${st.removed ? "" : "Create one with “New coupon”."}</div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    $("#al", view).addEventListener("change", (e) => { st.all = e.target.checked; paint(); });
    const reload = async () => { const y = window.scrollY; await viewCoupons(view, ctx); window.scrollTo(0, y); };
    const byId = (id) => rows.find((c) => c.id === id);
    const upd = async (id, patch) => must(await sb.from("pr_coupons").update(patch).eq("id", id));
    view._h.toggle = (b) => busy(b, async () => { const c = byId(b.dataset.id); await upd(c.id, { active: !c.active }); await reload(); });
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this coupon?", body: "It stops working. Past orders keep their discount, and you can restore it any time.", ok: "Remove", danger: true }))) return; await upd(b.dataset.id, { deleted_at: new Date().toISOString(), active: false }); await reload(); });
    view._h.restore = (b) => busy(b, async () => { await upd(b.dataset.id, { deleted_at: null }); await reload(); });
    view._h.add = () => cpnForm(null, svcs, ctx).then((ok) => ok && reload());
    view._h.edit = (b) => cpnForm(byId(b.dataset.id), svcs).then((ok) => ok && reload());
  }
  function cpnForm(c, svcs, ctx) {
    const n = !c; c = c || { code: "", kind: "percent", value: "", min_amount: 0, max_discount: null, scope: ctx === "listing" ? "listing" : "pr", service_keys: [], starts_at: null, expires_at: null, max_uses: null, per_user: 1, active: true, note: "" };
    const picked = new Set(c.service_keys || []), mode = appMode(c);
    const html = `<div class="pr-three">${fld("c-code", "Code *", inp("c-code", c.code, 'maxlength="24" autocapitalize="characters" placeholder="WELCOME10" style="text-transform:uppercase"' + (n ? "" : " disabled")), "A–Z, 0–9, - _ (3–24)")}${fld("c-kind", "Type", sel("c-kind", [["percent", "Percent (%)"], ["fixed", "Fixed amount (৳)"]], c.kind))}${fld("c-val", "Value *", inp("c-val", c.value, 'inputmode="decimal"'), "10 = 10% or ৳10")}</div>
      <div class="pr-three">${fld("c-min", "Minimum order (৳)", inp("c-min", c.min_amount || 0, 'inputmode="decimal"'))}${fld("c-max", "Max discount (৳)", inp("c-max", c.max_discount == null ? "" : c.max_discount, 'inputmode="decimal" placeholder="optional"'), "for % coupons")}${fld("c-pu", "Uses per person", inp("c-pu", c.per_user, 'inputmode="numeric"'))}</div>
      <div class="pr-three">${fld("c-mu", "Total uses", inp("c-mu", c.max_uses == null ? "" : c.max_uses, 'inputmode="numeric" placeholder="unlimited"'))}${fld("c-st", "Starts (Dhaka time)", inp("c-st", toLocal(c.starts_at), 'type="datetime-local"'))}${fld("c-ex", "Expires (Dhaka time)", inp("c-ex", toLocal(c.expires_at), 'type="datetime-local"'))}</div>
      <div class="pr-sec-a"><h3>🎯 Where does this coupon work?</h3>${fld("c-ap", "Applies to", sel("c-ap", [["all", "Everything — all PR services, subscriptions and the company-listing fee"], ["pr", "All PR services and subscriptions (not company listing)"], ["listing", "Company listing fee only"], ["sub", "Subscriptions only — all monthly plans"], ["sel", "Only the services I tick below…"]], mode))}
        <div class="pr-checks" id="c-selbox"${mode === "sel" ? "" : " hidden"}><label class="chk"><input type="checkbox" data-sk="listing"${picked.has("listing") ? " checked" : ""}> 🏢 Company listing fee</label>${svcs.map((s) => `<label class="chk"><input type="checkbox" data-sk="${esc(s.key)}"${picked.has(s.key) ? " checked" : ""}> ${esc(s.name_en)}</label>`).join("")}</div></div>
      ${fld("c-note", "Note (private)", inp("c-note", c.note || "", 'maxlength="200"'))}${chk("c-ac", "Coupon is active", c.active)}`;
    return dialog({ title: n ? "New coupon" : "Edit coupon", html, wide: true,
      onOpen: (bg) => bg.addEventListener("change", (e) => { if (e.target.id === "c-ap") bg.querySelector("#c-selbox").hidden = e.target.value !== "sel"; }),
      onSave: async (bg) => {
      const code = n ? val(bg, "c-code").toUpperCase() : c.code, value = num(val(bg, "c-val")), kind = val(bg, "c-kind"), mu = num(val(bg, "c-mu")), pu = num(val(bg, "c-pu")), mn = num(val(bg, "c-min")), mxd = num(val(bg, "c-max")), ap = val(bg, "c-ap");
      if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new Error("Code must be 3–24 characters: A–Z, 0–9, - or _.");
      if (!value || Number.isNaN(value) || value <= 0) throw new Error("Enter the discount value.");
      if (kind === "percent" && value > 100) throw new Error("A percent coupon cannot be more than 100.");
      if ([mu, pu, mn, mxd].some((x) => Number.isNaN(x))) throw new Error("Please check the numbers.");
      const keys = ap === "sel" ? [...bg.querySelectorAll("[data-sk]:checked")].map((x) => x.dataset.sk) : [];
      if (ap === "sel" && !keys.length) throw new Error("Tick at least one service (or pick another option in “Applies to”).");
      const row = { kind, value, min_amount: mn || 0, max_discount: kind === "percent" ? mxd : null, scope: ap === "listing" ? "listing" : ap === "pr" ? "pr" : ap === "sub" ? "sub" : "all", per_user: pu || 1, max_uses: mu || null, starts_at: fromLocal(val(bg, "c-st")), expires_at: fromLocal(val(bg, "c-ex")),
        service_keys: keys.length ? keys : null, active: val(bg, "c-ac"), note: val(bg, "c-note") || null };
      if (row.starts_at && row.expires_at && row.expires_at <= row.starts_at) throw new Error("The expiry must be after the start.");
      try { if (n) must(await sb.from("pr_coupons").insert(Object.assign({ code }, row))); else must(await sb.from("pr_coupons").update(row).eq("id", c.id)); }
      catch (e) { if (/duplicate|unique/i.test(errMsg(e))) throw new Error("This code already exists."); throw e; }
    } });
  }

  /* ---------------- SCHEDULE: who is booked on which day (seats per group) ---------------- */
  async function viewSchedule(view) {
    bind(view);
    const keep = view._sch || (view._sch = { m: dhakaToday().slice(0, 7), sel: dhakaToday() });
    view.innerHTML = head("Publishing schedule") + tabs("schedule") + loadingCard();
    const today = dhakaToday();
    let groups, bks, blk;
    try {
      [groups, bks, blk] = await Promise.all([sb.from("pr_slot_groups").select("*").order("sort"), fetchAll(() => sb.from("pr_bookings").select("id,day,slot_group,order_id,pr_orders(order_no,service_name_en,status,user_email,brief,deleted_at)").gte("day", shiftDay(today, -62)).order("day").order("id")), sb.from("pr_blackouts").select("*").is("deleted_at", null).gte("day", shiftDay(today, -62)).order("day")]);
      groups = must(groups) || []; bks = (must(bks) || []).filter((b) => liveOrder(b.pr_orders)); blk = must(blk) || [];
    } catch (e) { view.innerHTML = head("Publishing schedule") + tabs("schedule") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const act = groups.filter((g) => g.active);
    const maxCap = (g) => Math.max(Number(g.daily_cap) || 1, Number(g.sub_cap) || 0);   // most seats a day can hold (subscribers may have more than normal buyers)
    const bookedOn = (iso, g) => bks.filter((b) => b.day === iso && b.slot_group === g.key);
    const blockedOn = (iso, g) => blk.filter((x) => x.day === iso && (!x.slot_group || x.slot_group === g.key));
    const heldOf = (iso, g) => !!g.hold_days && iso >= shiftDay(today, g.lead_days) && iso < shiftDay(today, g.lead_days + g.hold_days);
    const realOf = (iso, g) => bookedOn(iso, g).length + blockedOn(iso, g).reduce((n, x) => n + (x.seats == null ? g.daily_cap : x.seats), 0);
    const usedOf = (iso, g) => heldOf(iso, g) ? Math.max(g.daily_cap, realOf(iso, g)) : realOf(iso, g);
    view.innerHTML = head("Publishing schedule", `<button type="button" class="b b-orange" data-a="blk-add">🚫 Close a day / reserve seats</button>`) + tabs("schedule") + `
      <div class="msg info">Each day has a limited number of seats per group — for example <b>1 Facebook post, 1 reel and 10 paid articles</b>. Buyers can only pick days that still have a seat, so the same date can never be booked twice. Click a day to see who is booked, move a booking, or close the day (holiday, offline booking). Seats are released automatically when an order is cancelled or rejected.</div>
      <div class="card sc-groups"><div class="sc-gh"><h2>Seats per day</h2><button type="button" class="b b-line b-sm" data-a="grp-add">➕ New group</button></div>
        <div class="sc-glist">${groups.map((g) => `<div class="sc-g-row"><div><b>${esc(g.name_en)}</b> <small class="muted">· ${esc(g.name_bn)} · <code>${esc(g.key)}</code></small>${g.active ? "" : " " + pill("none", "Off")}</div><div class="muted">max <b>${g.daily_cap}</b> per day${g.sub_cap ? ` (subscribers <b>${g.sub_cap}</b>)` : ""} · earliest = today + ${g.lead_days} day${g.lead_days === 1 ? "" : "s"} · ${g.hold_days ? `next <b>${g.hold_days}</b> day${g.hold_days === 1 ? "" : "s"} always show as booked · ` : ""}up to ${g.horizon_days} days ahead</div><button type="button" class="b b-line b-sm" data-a="grp-edit" data-k="${esc(g.key)}">Edit</button></div>`).join("") || '<p class="muted">No groups.</p>'}</div></div>
      <div class="card sc-cal"><div class="sc-top"><button type="button" class="b b-line b-sm" data-a="nav" data-n="-1" aria-label="Previous month">‹</button><h2 id="sc-title"></h2><button type="button" class="b b-line b-sm" data-a="nav" data-n="1" aria-label="Next month">›</button><button type="button" class="b b-line b-sm" data-a="now">Today</button></div>
        <div class="sc-w" aria-hidden="true">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((w) => `<span>${w}</span>`).join("")}</div><div class="sc-grid" id="sc-grid"></div>
        <div class="sc-leg"><span><i class="o"></i>Some seats taken</span><span><i class="r"></i>Full / closed</span></div></div>
      <div class="card" id="sc-day"></div>`;
    const paint = () => {
      const [Y, M] = keep.m.split("-").map(Number), dow = new Date(Date.UTC(Y, M - 1, 1)).getUTCDay(), dim = new Date(Date.UTC(Y, M, 0)).getUTCDate();
      $("#sc-title", view).textContent = MONTHS[M - 1] + " " + Y;
      let c = ""; for (let i = 0; i < dow; i++) c += `<span class="sc-d pad"></span>`;
      for (let d = 1; d <= dim; d++) {
        const iso = `${Y}-${String(M).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
        c += `<button type="button" class="sc-d${iso === today ? " today" : ""}${iso === keep.sel ? " sel" : ""}${iso < today ? " past" : ""}" data-a="day" data-d="${iso}"><b>${d}</b>${act.map((g) => { const u = usedOf(iso, g); return `<span class="sc-c ${u >= maxCap(g) ? "full" : u ? "part" : ""}" title="${esc(g.name_en)}">${esc(g.key.slice(0, 4))} ${u}/${maxCap(g)}</span>`; }).join("")}</button>`;
      }
      $("#sc-grid", view).innerHTML = c;
      const iso = keep.sel;
      $("#sc-day", view).innerHTML = `<div class="sc-gh"><h2>${esc(fmtDay(iso))}</h2><button type="button" class="b b-line b-sm" data-a="blk-add" data-d="${iso}">🚫 Close / reserve on this day</button></div>` + groups.map((g) => {
        const bl = bookedOn(iso, g), cl = blockedOn(iso, g), u = usedOf(iso, g);
        return `<div class="sc-dg"><h3>${esc(g.name_en)} <small class="${u >= maxCap(g) ? "sc-full" : "muted"}">${u} / ${maxCap(g)} seats${g.sub_cap && g.sub_cap !== g.daily_cap ? ` (normal buyers ${g.daily_cap}, subscribers ${g.sub_cap})` : ""}${u > maxCap(g) ? " (over limit)" : ""}</small>${g.active ? "" : " " + pill("none", "Off")}</h3>
          ${bl.map((b) => { const o = b.pr_orders || {}, br = o.brief || {}; return `<div class="sc-bk"><div><b>${esc(o.order_no || "")}</b> · ${esc(o.service_name_en || "")} <span class="muted">· ${esc(br.brand || "")} · ${esc(br.name || o.user_email || "")}</span> ${pill(o.status, ORD_L[o.status] || o.status)}</div><button type="button" class="b b-line b-sm" data-a="move" data-id="${esc(b.id)}">Move</button></div>`; }).join("")}
          ${cl.map((x) => `<div class="sc-bk sc-blk"><div>🚫 ${x.seats == null ? "Closed all day" : x.seats + " seat" + (x.seats > 1 ? "s" : "") + " reserved"}${x.slot_group ? "" : " <span class=\"muted\">(all groups)</span>"}${x.note ? ` <span class="muted">· ${esc(x.note)}</span>` : ""}</div><button type="button" class="b b-ghost b-sm" data-a="blk-rm" data-id="${esc(x.id)}">Reopen</button></div>`).join("")}
          ${heldOf(iso, g) ? `<div class="sc-bk sc-blk"><div>🔒 Always shown as booked <span class="muted">· buyers cannot pick this day (change “Always shown as booked” in Edit)</span></div></div>` : ""}
          ${!bl.length && !cl.length && !heldOf(iso, g) ? '<p class="muted" style="margin:2px 0 0">Nothing booked.</p>' : ""}</div>`;
      }).join("");
    };
    paint();
    const reload = async () => { const y = window.scrollY; await viewSchedule(view); window.scrollTo(0, y); };
    view._h.nav = (b) => { const [Y, M] = keep.m.split("-").map(Number), d = new Date(Date.UTC(Y, M - 1 + Number(b.dataset.n), 1)); keep.m = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0"); paint(); };
    view._h.now = () => { keep.m = today.slice(0, 7); keep.sel = today; paint(); };
    view._h.day = (b) => { keep.sel = b.dataset.d; paint(); const el = $("#sc-day", view); if (el && window.innerWidth < 900) el.scrollIntoView({ behavior: "smooth", block: "start" }); };
    view._h.move = (b) => busy(b, async () => { const bk = bks.find((x) => x.id === b.dataset.id), o = bk.pr_orders || {}; const d = await moveDialog(bk, (o.order_no || "") + " · " + (o.service_name_en || "")); if (d) { toast("Moved — buyer notified", "ok"); keep.sel = d; keep.m = d.slice(0, 7); await reload(); } });
    view._h["blk-rm"] = (b) => busy(b, async () => { must(await sb.from("pr_blackouts").update({ deleted_at: new Date().toISOString() }).eq("id", b.dataset.id)); toast("Reopened", "ok"); await reload(); });
    view._h["blk-add"] = (b) => blkDialog(groups, b.dataset.d || keep.sel).then((ok) => ok && reload());
    view._h["grp-add"] = () => grpForm(null).then((ok) => ok && reload());
    view._h["grp-edit"] = (b) => grpForm(groups.find((g) => g.key === b.dataset.k)).then((ok) => ok && reload());
  }
  function blkDialog(groups, day) {
    return dialog({ title: "Close a day / reserve seats", ok: "Save", html: `<p class="muted" style="margin-top:0">Use this for public holidays, days you are away, or seats already sold offline. Buyers will not be able to book these seats. You can reopen later.</p>
      ${fld("b-g", "Group", sel("b-g", [["", "All groups"]].concat(groups.map((g) => [g.key, g.name_en])), ""))}
      <div class="pr-two">${fld("b-f", "From date", inp("b-f", day, 'type="date"'))}${fld("b-t", "To date (optional)", inp("b-t", "", 'type="date"'), "for several days in a row")}</div>
      ${fld("b-s", "Seats to reserve", inp("b-s", "", 'inputmode="numeric" placeholder="empty = close the whole day"'), "e.g. 3 = keep 3 seats for an offline client")}${fld("b-n", "Note (private)", inp("b-n", "", 'maxlength="200" placeholder="Eid holiday"'))}`,
      onSave: async (bg) => {
        const f = val(bg, "b-f"), t = val(bg, "b-t") || f, sv = num(val(bg, "b-s"));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || !/^\d{4}-\d{2}-\d{2}$/.test(t)) throw new Error("Pick the date(s).");
        if (t < f) throw new Error("“To” must not be before “From”.");
        if (Number.isNaN(sv) || (sv != null && (sv < 1 || sv > 200))) throw new Error("Seats must be 1 or more (or empty for the whole day).");
        const out = []; for (let d = f, i = 0; d <= t && i < 92; d = shiftDay(d, 1), i++) out.push({ day: d, slot_group: val(bg, "b-g") || null, seats: sv, note: val(bg, "b-n") || null });
        must(await sb.from("pr_blackouts").insert(out));
      } });
  }
  function grpForm(g) {
    const n = !g; g = g || { key: "", name_en: "", name_bn: "", daily_cap: 1, sub_cap: null, lead_days: 1, hold_days: 0, horizon_days: 60, active: true, sort: 100 };
    return dialog({ title: n ? "New booking group" : "Edit seats — " + g.name_en, html: `<div class="pr-two">${fld("g-ne", "Name (English) *", inp("g-ne", g.name_en, 'maxlength="80"'))}${fld("g-nb", "Name (Bangla) *", inp("g-nb", g.name_bn, 'maxlength="80"'))}</div>
      <div class="pr-three">${fld("g-cap", "Seats per day *", inp("g-cap", g.daily_cap, 'inputmode="numeric"'), "e.g. 1 post, 10 articles")}${fld("g-lead", "Earliest: today + (days)", inp("g-lead", g.lead_days, 'inputmode="numeric"'), "1 = from tomorrow")}${fld("g-hor", "Bookable up to (days ahead)", inp("g-hor", g.horizon_days, 'inputmode="numeric"'))}</div>
      ${fld("g-subcap", "Seats per day for subscribers", inp("g-subcap", g.sub_cap == null ? "" : g.sub_cap, 'inputmode="numeric" placeholder="same as above"'), "Only for monthly-plan subscribers. Empty = same as “Seats per day”. Normal buyers always use “Seats per day”.")}
      ${fld("g-hold", "Always shown as booked (days)", inp("g-hold", g.hold_days == null ? 0 : g.hold_days, 'inputmode="numeric"'), "The next N days after “earliest” always look booked to buyers, even if nothing is booked. 0 = off. Real bookings stay booked.")}
      ${n ? fld("g-key", "Short key *", inp("g-key", "", 'maxlength="30" autocapitalize="off" placeholder="e.g. newsletter"'), "letters, numbers, - and _; cannot be changed later") : `<p class="muted" style="margin:0 0 10px">Key: <code>${esc(g.key)}</code></p>`}
      ${fld("g-so", "Order (small = first)", inp("g-so", g.sort, 'inputmode="numeric"'))}${chk("g-ac", "Group is open for booking", g.active)}
      <div class="msg info" style="margin:0">Lowering the seats never removes existing bookings — it only stops new ones on days that are already over the new limit. Assign services to a group under <b>Services → Edit → Booking calendar</b>.</div>`,
      onSave: async (bg) => {
        const hold = num(val(bg, "g-hold")), subcap = num(val(bg, "g-subcap")), cap = num(val(bg, "g-cap")), lead = num(val(bg, "g-lead")), hor = num(val(bg, "g-hor")), so = num(val(bg, "g-so"));
        if (val(bg, "g-ne").length < 2 || val(bg, "g-nb").length < 2) throw new Error("Please give the name in both English and Bangla.");
        if (!cap || cap < 1 || cap > 200) throw new Error("Seats per day must be between 1 and 200.");
        if (subcap != null && (Number.isNaN(subcap) || subcap < 1 || subcap > 200)) throw new Error("Subscriber seats must be between 1 and 200 (or leave it empty).");
        if (hold == null || Number.isNaN(hold) || hold < 0 || hold > 60) throw new Error("Always-booked days must be between 0 and 60.");
        if (lead == null || Number.isNaN(lead) || lead < 0 || lead > 60) throw new Error("Earliest day must be between 0 and 60.");
        if (!hor || Number.isNaN(hor) || hor < 7 || hor > 365 || hor <= lead) throw new Error("“Up to” must be 7–365 days and more than the earliest day.");
        const row = { name_en: val(bg, "g-ne"), name_bn: val(bg, "g-nb"), daily_cap: cap, sub_cap: subcap == null ? null : subcap, lead_days: lead, hold_days: hold, horizon_days: hor, active: val(bg, "g-ac"), sort: so == null || Number.isNaN(so) ? 100 : so };
        if (n) { const key = val(bg, "g-key").toLowerCase(); if (!/^[a-z0-9_-]{2,30}$/.test(key)) throw new Error("Key: 2–30 letters, numbers, - or _."); must(await sb.from("pr_slot_groups").insert(Object.assign({ key }, row))); }
        else must(await sb.from("pr_slot_groups").update(row).eq("key", g.key));
      } });
  }

  /* ---------------- REVENUE & CHARGES: every source counts; ads / admin charges are subtracted to show the net ---------------- */
  const CH_KINDS = [["ads", "Ads / boost spend"], ["admin", "Admin charge"], ["other", "Other"]];
  const CH_L = Object.fromEntries(CH_KINDS);
  /* ---------------- CUSTOMERS: everyone who bought a service (PR order or company listing), what they bought and what they paid ---------------- */
  async function viewCustomers(view, host) {
    bind(view);
    // the tab strip depends on where the list is opened from: Ads & PR (default), Companies or People
    const tb = async () => (host === "co" && X.coTabs ? await X.coTabs("cust") : host === "users" && X.userTabs ? await X.userTabs("cust") : tabs("customers"));
    const tbHtml = await tb();
    view.innerHTML = head("Customers") + tbHtml + loadingCard();
    let ords, lps, bks, cos, profs = [], sps = [], sbs = [];
    const pre = window.VOSB_PR_OPEN || {}; window.VOSB_PR_OPEN = null;
    try {
      [ords, lps, bks, cos] = await Promise.all([
        fetchAll(() => sb.from("pr_orders").select("*").is("deleted_at", null).order("created_at", { ascending: false }).order("id")),
        fetchAll(() => sb.from("listing_payments").select("id,invoice_no,company_id,user_id,user_email,method,amount,sender_msisdn,trx_id,status,created_at,verified_at").order("created_at", { ascending: false }).order("id")),
        fetchAll(() => sb.from("pr_bookings").select("order_id,day").order("day").order("id")),
        fetchAll(() => sb.from("companies").select("id,name").order("id"))]);
      ords = must(ords) || []; lps = must(lps) || []; bks = must(bks) || []; cos = must(cos) || [];
      try { [sps, sbs] = await Promise.all([fetchAll(() => sb.from("pr_sub_periods").select("id,sub_id,cycle,price,pay_status,pay_method,trx_id,status,created_at,start_day,end_day,coupon_code,discount,base_price").order("created_at", { ascending: false }).order("id")), fetchAll(() => sb.from("pr_subscriptions").select("id,sub_no,user_id,user_email,plan_name_en,brief,deleted_at").order("id"))]); sps = must(sps) || []; sbs = must(sbs) || []; } catch (e3) { sps = []; sbs = []; }
      const ids = [...new Set(ords.map((o) => o.user_id).concat(lps.map((x) => x.user_id), sbs.map((x) => x.user_id)).filter(Boolean))];
      if (ids.length) { try { profs = must(await sb.from("profiles").select("id,full_name,phone").in("id", ids)) || []; } catch (e) { profs = []; } }
    } catch (e) { view.innerHTML = head("Customers") + tbHtml + errorCard(e); return; }
    if (!view.isConnected) return;
    const TL = TLS(); if (TL) { try { await TL.crmLoad(); TL.bindCrm(view); } catch (e) { /* notes are optional */ } }
    const prof = {}; profs.forEach((x) => (prof[x.id] = x));
    const coName = {}; cos.forEach((c) => (coName[c.id] = c.name));
    const days = {}; bks.forEach((b) => (days[b.order_id] = days[b.order_id] || []).push(b.day));
    const C = new Map();
    const get = (uid, email) => { const k = uid || ("e:" + (email || "?").toLowerCase()); if (!C.has(k)) C.set(k, { key: k, uid, email: email || "", name: "", phone: "", brands: new Set(), lines: [], paid: 0, due: 0, first: null, last: null }); const c = C.get(k); if (email && !c.email) c.email = email; return c; };
    ords.forEach((o) => {
      const c = get(o.user_id, o.user_email), br = o.brief || {}, dead = ["cancelled", "rejected"].includes(o.status);
      if (!c.name && br.name) c.name = br.name; if (!c.phone && br.phone) c.phone = br.phone; if (br.brand) c.brands.add(br.brand);
      const amt = o.kind === "free" ? 0 : Number(o.amount || 0);
      c.lines.push({ t: "pr", at: o.created_at, ref: o.order_no, title: o.service_name_en + (o.qty > 1 ? " × " + o.qty : ""), brand: br.brand || "", unit: o.unit_price, discount: Number(o.discount || 0), coupon: o.coupon_code, amount: o.kind === "quote" && o.amount == null ? null : amt, kind: o.kind, pay: o.pay_status, status: o.status, trx: o.trx_id, method: o.pay_method, dates: days[o.id] || [], dead });
      if (!dead) { if (o.pay_status === "verified" && o.kind !== "free") c.paid += amt; else if (o.kind === "paid" && amt > 0) c.due += amt; }
    });
    const sbById = {}; sbs.forEach((x) => (sbById[x.id] = x));
    sps.forEach((q) => {
      const s = sbById[q.sub_id]; if (!s || s.deleted_at) return;
      const c = get(s.user_id, s.user_email), br = s.brief || {}, dead = q.status === "cancelled" || q.pay_status === "rejected";
      if (!c.name && br.name) c.name = br.name; if (!c.phone && br.phone) c.phone = br.phone; if (br.brand) c.brands.add(br.brand);
      c.lines.push({ t: "pr", at: q.created_at, ref: s.sub_no + " · month " + q.cycle, title: "Subscription — " + (s.plan_name_en || "plan"), brand: br.brand || "", unit: Number(q.base_price == null ? q.price : q.base_price), discount: Number(q.discount || 0), coupon: q.coupon_code || "", amount: Number(q.price || 0), kind: "paid", pay: q.pay_status, status: q.status, trx: q.trx_id, method: q.pay_method, dates: [], dead });
      if (!dead) { if (q.pay_status === "verified") c.paid += Number(q.price || 0); else c.due += Number(q.price || 0); }
    });
    lps.forEach((x) => {
      const c = get(x.user_id, x.user_email); if (!c.phone && x.sender_msisdn) c.phone = x.sender_msisdn;
      const nm = coName[x.company_id] || ""; if (nm) c.brands.add(nm);
      const dead = x.status === "rejected";
      c.lines.push({ t: "listing", at: x.created_at, ref: x.invoice_no, title: "Company listing" + (nm ? " — " + nm : ""), brand: nm, amount: Number(x.amount || 0), pay: x.status, status: x.status, trx: x.trx_id, method: x.method, dates: [], dead });
      if (!dead) { if (x.status === "verified") c.paid += Number(x.amount || 0); else c.due += Number(x.amount || 0); }
    });
    C.forEach((c) => { const p = c.uid && prof[c.uid]; if (p) { if (!c.name && p.full_name) c.name = p.full_name; if (!c.phone && p.phone) c.phone = p.phone; } c.live = c.lines.filter((l) => !l.dead); c.lines.sort((a, b) => (b.at || "").localeCompare(a.at || "")); c.first = c.lines.length ? c.lines[c.lines.length - 1].at : null; c.last = c.lines.length ? c.lines[0].at : null; });
    const all = [...C.values()].filter((c) => c.lines.length);
    const payers = all.filter((c) => c.paid > 0), totalPaid = all.reduce((n, c) => n + c.paid, 0), repeat = all.filter((c) => c.live.length >= 2).length;
    const st = { q: pre.q || "", o: "paid", f: pre.filter || "all" };
    const top = payers.slice().sort((a, b) => b.paid - a.paid).slice(0, Math.max(1, Math.ceil(payers.length / 5))).map((c) => c.key);   // top 20% of paying customers = "valuable"
    view.innerHTML = head("Customers", `<span class="exp-row"><button type="button" class="b b-line b-sm" id="cu-csv" title="One row per customer: contact, total paid, number of services">⬇ Customers (CSV)</button><button type="button" class="b b-line b-sm" id="cu-csv2" title="One row per service bought, with price, payment and status">⬇ Every service (CSV)</button></span>`) + tbHtml + `
      <div class="tiles">
        <div class="tile"><small>Customers</small><b>${fmtN(all.length)}</b></div>
        <div class="tile g"><small>Paying customers</small><b>${fmtN(payers.length)}</b></div>
        <div class="tile g"><small>Total paid (verified)</small><b>${esc(bdt(totalPaid))}</b></div>
        <div class="tile k"><small>Bought 2+ services</small><b>${fmtN(repeat)}</b></div>
      </div>
      <div class="msg info">Everyone who placed a PR order or paid a company listing fee. <b>Paid</b> counts only verified payments; <b>Awaiting</b> is money not yet verified. ⭐ marks the top 20% of paying customers. Open a customer to see every service, its price, coupon, payment, status and publish dates.</div>
      <div class="co-filters pr-filters"><input class="inp" id="cq" type="search" placeholder="Search name, brand, phone, e-mail, order no.…" aria-label="Search" autocomplete="off" value="${esc(st.q)}">
        <select class="sel" id="co" aria-label="Sort"><option value="paid">Most paid first</option><option value="n">Most services first</option><option value="recent">Most recent first</option></select>
        <select class="sel" id="cf" aria-label="Show"><option value="all">All customers</option><option value="paying">Paying customers only</option><option value="repeat">Bought 2+ services</option><option value="due"${st.f === "due" ? " selected" : ""}>Has unpaid / waiting</option></select></div>
      <p class="muted co-count" id="cnt" aria-live="polite"></p><div class="rows" id="list"></div>`;
    const lineHtml = (l) => `<tr><td>${esc(fmtDT(l.at))}</td><td><b>${esc(l.ref || "")}</b></td><td>${esc(l.title)}${l.brand && l.t === "pr" ? `<br><small class="muted">${esc(l.brand)}</small>` : ""}${(l.dates || []).length ? `<br><small>📅 ${l.dates.map((d) => esc(fmtDayS(d))).join(" · ")}</small>` : ""}</td>
      <td class="n">${l.amount == null ? `<span class="pill pr-pending">Needs price</span>` : l.kind === "free" ? "Free" : l.kind === "subscription" ? "In plan" : esc(bdt(l.amount))}${l.discount ? `<br><small class="muted">${esc(l.coupon || "coupon")} −${esc(bdt(l.discount))}</small>` : ""}</td>
      <td>${l.kind === "free" ? pill("verified", "Free campaign") : pill(l.pay === "verified" ? "verified" : l.pay === "pending" ? "pending" : l.pay === "rejected" ? "rejected" : "none", PAY_L[l.pay] || l.pay)}${l.trx ? `<br><small>${esc(String(l.method || "").toUpperCase())} <code class="co-trx">${esc(l.trx)}</code></small>` : ""}</td>
      <td>${l.t === "pr" ? pill(l.status, ORD_L[l.status] || l.status) : "Listing"}</td></tr>`;
    const paint = () => {
      const q = st.q.toLowerCase();
      let l = all.filter((c) => (st.f === "all" || (st.f === "paying" && c.paid > 0) || (st.f === "repeat" && c.live.length >= 2) || (st.f === "due" && c.due > 0))
        && (!q || [c.name, c.email, c.phone, [...c.brands].join(" "), c.lines.map((x) => x.ref).join(" ")].some((x) => (x || "").toLowerCase().includes(q))));
      l = l.sort((a, b) => st.o === "n" ? b.live.length - a.live.length || b.paid - a.paid : st.o === "recent" ? (b.last || "").localeCompare(a.last || "") : b.paid - a.paid || b.live.length - a.live.length);
      $("#cnt", view).textContent = `${l.length} customer${l.length === 1 ? "" : "s"}`;
      $("#list", view).innerHTML = l.length ? l.map((c) => `<details class="cu-row"><summary class="cu-sum"><div class="ti"><h3>${top.includes(c.key) ? "⭐ " : ""}${esc(c.name || c.email || "Customer")} <small>· <b>${esc(bdt(c.paid))}</b> paid</small>${c.due > 0 ? ` <span class="pill pr-pending">${esc(bdt(c.due))} awaiting</span>` : ""} ${TL ? TL.crmBadge(c.key) : ""}</h3>
          <div class="meta"><span>${c.brands.size ? esc([...c.brands].join(", ")) : "—"}</span><span>${c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : ""}</span><span>${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ""}</span></div>
          <div class="meta"><span><b>${fmtN(c.live.length)}</b> service${c.live.length === 1 ? "" : "s"}</span><span>First: ${esc(fmtDT(c.first))}</span><span>Last: ${esc(fmtDT(c.last))}</span></div></div></summary>
        <table class="t cu-t"><thead><tr><th>Date</th><th>Ref</th><th>Service</th><th class="n">Price</th><th>Payment</th><th>Status</th></tr></thead><tbody>${c.lines.map(lineHtml).join("")}</tbody></table>
        ${TL ? `<div class="cu-crm">${TL.crmPanel(c.key, c.name || c.email, c.phone, c.email, c.due > 0 ? (() => { const u = c.lines.find((x) => !x.dead && x.t === "pr" && x.kind === "paid" && x.pay === "none"); return u ? { kind: "due", service: u.title, amount: u.amount, ref: u.ref } : { kind: "general" }; })() : { kind: "general" })}</div>` : ""}</details>`).join("") : `<div class="empty"><b>No customers</b>Nothing matches these filters.</div>`;
    };
    paint();
    $("#cq", view).addEventListener("input", (e) => { st.q = e.target.value.trim(); paint(); });
    $("#co", view).addEventListener("change", (e) => { st.o = e.target.value; paint(); });
    $("#cf", view).addEventListener("change", (e) => { st.f = e.target.value; paint(); });
    const csv = (name, rows) => {
      if (!rows.length) return toast("Nothing to export yet", "err");
      const cols = Object.keys(rows[0]), cell = (v) => { v = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
      const blob = new Blob(["﻿" + [cols.map((k) => cell(k.replace(/_/g, " "))).join(",")].concat(rows.map((r) => cols.map((k) => cell(r[k])).join(","))).join("\r\n")], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `vosb-${name}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); toast(`${fmtN(rows.length)} rows exported`, "ok");
    };
    $("#cu-csv", view).addEventListener("click", () => csv("customers", all.slice().sort((a, b) => b.paid - a.paid).map((c) => ({ name: c.name, brand_or_company: [...c.brands].join(" | "), phone: c.phone, email: c.email, total_paid: c.paid, awaiting_payment: c.due, services: c.live.length, first_order: c.first, last_order: c.last, valuable: top.includes(c.key) ? "yes" : "" }))));
    $("#cu-csv2", view).addEventListener("click", () => csv("customer-services", all.flatMap((c) => c.lines.map((l) => ({ customer: c.name, phone: c.phone, email: c.email, date: l.at, ref: l.ref, type: l.t === "pr" ? "PR order" : "Company listing", service: l.title, brand: l.brand, price: l.amount == null ? "needs price" : l.kind === "free" ? 0 : l.amount, discount: l.discount || "", coupon: l.coupon || "", payment: l.kind === "free" ? "free campaign" : (PAY_L[l.pay] || l.pay), status: l.status, trx_id: l.trx || "", publish_dates: (l.dates || []).join(" ") })))));
  }

  async function viewRevenue(view) {
    bind(view);
    view.innerHTML = head("Revenue & charges") + tabs("revenue") + loadingCard();
    let T, rows, sper = [];
    try { [T, rows, sper] = await Promise.all([sb.rpc("admin_overview_totals"), sb.from("admin_charges").select("*").order("day", { ascending: false }).order("created_at", { ascending: false }), sb.from("pr_sub_periods").select("price,paid_at,pay_status,status")]); T = must(T); rows = must(rows) || []; try { sper = must(sper) || []; } catch (e2) { sper = []; } } catch (e) { view.innerHTML = head("Revenue & charges") + tabs("revenue") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const r = (T && T.revenue) || {}, st = { removed: false };
    const by = Array.isArray(r.by_service) ? r.by_service : [];
    const sv = sper.filter((q) => q.pay_status === "verified" && q.status === "open"), subRev = sv.reduce((n, q) => n + Number(q.price || 0), 0), sub30 = sv.filter((q) => q.paid_at && Date.now() - new Date(q.paid_at).getTime() < 30 * 864e5).reduce((n, q) => n + Number(q.price || 0), 0), subWait = sper.filter((q) => q.pay_status === "pending" && q.status === "open").reduce((n, q) => n + Number(q.price || 0), 0);
    const prRev = Number(r.pr_verified || 0), pr30 = Number(r.pr_30d || 0), net = Number(r.pr_net != null ? r.pr_net : prRev - Number(r.charges_total || 0)), net30 = Number(r.pr_net_30d != null ? r.pr_net_30d : pr30 - Number(r.charges_30d || 0));
    view.innerHTML = head("Revenue & charges", `<button type="button" class="b b-orange" data-a="add">➕ Add ads / admin charge</button>`) + tabs("revenue") + `
      <div class="tiles">
        <div class="tile g"><small>PR &amp; ads revenue (verified)</small><b>${esc(bdt(prRev))}</b></div>
        <div class="tile r"><small>Ads &amp; admin charges</small><b>${esc(bdt(r.charges_total))}</b></div>
        <div class="tile ${net >= 0 ? "g" : "r"}"><small>Net after charges</small><b>${esc(bdt(net))}</b></div>
        <div class="tile"><small>Last 30 days · revenue / net</small><b>${esc(bdt(pr30))} <span class="muted" style="font-size:.7em">/ ${esc(bdt(net30))}</span></b></div>
      </div>
      <div class="msg info">This page is about <b>PR &amp; ads only</b>: revenue is counted automatically from every verified PR payment, <b>including services you add later</b>. Free-campaign and fully-discounted orders add ৳0. Record what you pay for ads or admin work below and the <b>net</b> is worked out for you. Company listing fees are counted separately — see the Dashboard (Overall) and Companies → Payments.</div>
      <div class="card"><h2>PR &amp; ads revenue by service</h2><div class="rv-tab">
        ${by.map((x) => `<div class="rv-r"><span>📣 ${esc(x.name)}</span><span class="muted">${fmtN(x.n)} order${x.n > 1 ? "s" : ""}</span><b>${esc(bdt(x.amount))}</b></div>`).join("")}
        ${by.length ? "" : `<div class="rv-r"><span class="muted">No paid PR orders yet</span><span></span><b>${esc(bdt(0))}</b></div>`}
        <div class="rv-r rv-sum"><span>PR &amp; ads revenue</span><span></span><b>${esc(bdt(prRev))}</b></div>
        <div class="rv-r"><span>🗓️ Monthly subscriptions <a href="#/pr/subs">(open)</a></span><span class="muted">verified months · last 30 days ${esc(bdt(sub30))}</span><b>${esc(bdt(subRev))}</b></div>
        <div class="rv-r rv-sum"><span>Total with subscriptions</span><span></span><b>${esc(bdt(prRev + subRev))}</b></div>
        ${subWait ? `<div class="rv-r"><span class="muted">Subscription payments waiting to be verified</span><span></span><span class="muted">${esc(bdt(subWait))}</span></div>` : ""}
        <div class="rv-r"><span class="muted">Waiting to be verified (not counted yet)</span><span></span><span class="muted">${esc(bdt(r.pr_pending))}</span></div></div></div>
      <div class="card" style="margin-top:16px"><div class="sc-gh"><h2>Ads &amp; admin charges</h2><label class="chk" style="margin:0"><input type="checkbox" id="rm"> Show removed</label></div>
        <p class="muted" style="margin:0 0 6px">Ads / boost spend: ${esc(bdt(r.charges_ads))} · Admin charges: ${esc(bdt(r.charges_admin))} · Last 30 days: ${esc(bdt(r.charges_30d))}</p><div class="rows" id="list"></div></div>`;
    const paint = () => {
      const l = rows.filter((c) => (st.removed ? !!c.deleted_at : !c.deleted_at));
      $("#list", view).innerHTML = l.length ? l.map((c) => `<div class="row pr-row"><div class="th co-logo">${c.kind === "ads" ? "📢" : c.kind === "admin" ? "🧾" : "➖"}</div><div class="ti"><h3>${esc(bdt(c.amount))} <small>· ${esc(CH_L[c.kind] || c.kind)}</small></h3><div class="meta"><span>${esc(fmtDayS(c.day))} ${esc(String(c.day).slice(0, 4))}</span>${c.note ? `<span>${esc(c.note)}</span>` : ""}</div></div>
        <div class="acts">${c.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(c.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(c.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="remove" data-id="${esc(c.id)}">Remove</button>`}</div></div>`).join("")
        : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No charges recorded"}</b>${st.removed ? "" : "Use “Add ads / admin charge” to record what you spend."}</div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    const reload = async () => { const y = window.scrollY; await viewRevenue(view); window.scrollTo(0, y); };
    const byId = (id) => rows.find((c) => c.id === id);
    view._h.add = () => chargeForm(null).then((ok) => ok && reload());
    view._h.edit = (b) => chargeForm(byId(b.dataset.id)).then((ok) => ok && reload());
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this charge?", body: "It stops counting in the net. You can restore it any time.", ok: "Remove", danger: true }))) return; must(await sb.from("admin_charges").update({ deleted_at: new Date().toISOString() }).eq("id", b.dataset.id)); await reload(); });
    view._h.restore = (b) => busy(b, async () => { must(await sb.from("admin_charges").update({ deleted_at: null }).eq("id", b.dataset.id)); await reload(); });
  }
  function chargeForm(c) {
    const n = !c; c = c || { kind: "ads", amount: "", day: dhakaToday(), note: "" };
    return dialog({ title: n ? "Add ads / admin charge" : "Edit charge", html: `<div class="pr-two">${fld("h-k", "Type", sel("h-k", CH_KINDS, c.kind))}${fld("h-a", "Amount (৳) *", inp("h-a", c.amount, 'inputmode="decimal"'))}</div>
      ${fld("h-d", "Date", inp("h-d", c.day, 'type="date"'))}${fld("h-n", "Note", inp("h-n", c.note || "", 'maxlength="300" placeholder="e.g. Facebook boost for the Eid campaign"'))}`,
      onSave: async (bg) => {
        const a = num(val(bg, "h-a")), d = val(bg, "h-d");
        if (a == null || Number.isNaN(a) || a <= 0 || a >= 1e9) throw new Error("Enter the amount (more than 0).");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Pick the date.");
        const row = { kind: val(bg, "h-k"), amount: a, day: d, note: val(bg, "h-n") || null };
        if (n) must(await sb.from("admin_charges").insert(row)); else must(await sb.from("admin_charges").update(row).eq("id", c.id));
      } });
  }

  /* ---------------- FREE CAMPAIGNS ---------------- */
  async function viewCampaigns(view) {
    bind(view);
    view.innerHTML = head("Free campaigns") + tabs("campaigns") + loadingCard();
    let rows, used, svcs;
    try {
      [rows, used, svcs] = await Promise.all([sb.from("pr_campaigns").select("*").order("created_at", { ascending: false }), fetchAll(() => sb.from("pr_orders").select("campaign_id,status").not("campaign_id", "is", null).order("id")), sb.from("pr_services").select("key,name_en").is("deleted_at", null).order("sort").neq("key", "funding_listing")]);
      rows = must(rows) || []; used = must(used) || []; svcs = must(svcs) || [];
    } catch (e) { view.innerHTML = head("Free campaigns") + tabs("campaigns") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const taken = {}; used.forEach((o) => { if (!["cancelled", "rejected"].includes(o.status)) taken[o.campaign_id] = (taken[o.campaign_id] || 0) + 1; });
    const name = {}; svcs.forEach((s) => (name[s.key] = s.name_en));
    const st = { removed: false };
    view.innerHTML = head("Free campaigns", `<button type="button" class="b b-orange" data-a="add">➕ New campaign</button>`) + tabs("campaigns") + `
      <div class="msg info">Sometimes you run a free article or post campaign. While a campaign is <b>on</b>, inside its dates and with slots left, the banner shows on the page and each person can claim one free slot for the chosen services. Free orders arrive here as “Free campaign” and appear in PR orders.</div>
      <label class="chk" style="margin:0 2px 12px"><input type="checkbox" id="rm"> Show removed campaigns</label><div class="rows" id="list"></div>`;
    const now = Date.now();
    const state = (c) => c.deleted_at ? "removed" : !c.active ? "off" : c.ends_at && new Date(c.ends_at) < now ? "ended" : c.starts_at && new Date(c.starts_at) > now ? "scheduled" : c.max_slots && (taken[c.id] || 0) >= c.max_slots ? "full" : "live";
    const paint = () => {
      const l = rows.filter((c) => (st.removed ? !!c.deleted_at : !c.deleted_at));
      $("#list", view).innerHTML = l.length ? l.map((c) => { const s = state(c); return `<div class="row pr-row"><div class="th co-logo">🎁</div><div class="ti"><h3>${esc(c.title_en)} ${pill(s === "live" ? "verified" : s === "scheduled" ? "pending" : "none", s)}</h3>
        <div class="meta"><span>${esc(c.title_bn)}</span><span>Claimed ${taken[c.id] || 0}${c.max_slots ? " / " + c.max_slots : ""}</span><span>${(c.service_keys || []).map((k) => esc(name[k] || k)).join(", ") || "no services"}</span><span>${c.starts_at ? "from " + esc(fmtDT(c.starts_at)) : ""}${c.ends_at ? " until " + esc(fmtDT(c.ends_at)) : ""}</span></div></div>
        <div class="acts">${c.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(c.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="toggle" data-id="${esc(c.id)}">${c.active ? "Turn off" : "Turn on"}</button><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(c.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="remove" data-id="${esc(c.id)}">Remove</button>`}</div></div>`; }).join("")
        : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No campaigns yet"}</b>${st.removed ? "" : "Create one with “New campaign”."}</div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    const reload = async () => { const y = window.scrollY; await viewCampaigns(view); window.scrollTo(0, y); };
    const byId = (id) => rows.find((c) => c.id === id);
    const upd = async (id, patch) => must(await sb.from("pr_campaigns").update(patch).eq("id", id));
    view._h.toggle = (b) => busy(b, async () => { const c = byId(b.dataset.id); await upd(c.id, { active: !c.active }); await reload(); });
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this campaign?", body: "The banner disappears. Orders already placed keep their details; you can restore it later.", ok: "Remove", danger: true }))) return; await upd(b.dataset.id, { deleted_at: new Date().toISOString(), active: false }); await reload(); });
    view._h.restore = (b) => busy(b, async () => { await upd(b.dataset.id, { deleted_at: null }); await reload(); });
    view._h.add = () => campForm(null, svcs).then((ok) => ok && reload());
    view._h.edit = (b) => campForm(byId(b.dataset.id), svcs).then((ok) => ok && reload());
  }
  function campForm(c, svcs) {
    const n = !c; c = c || { title_bn: "", title_en: "", text_bn: "", text_en: "", service_keys: ["article"], starts_at: null, ends_at: null, max_slots: null, active: true };
    const picked = new Set(c.service_keys || []);
    const html = `<div class="pr-two">${fld("g-te", "Title (English) *", inp("g-te", c.title_en, 'maxlength="140" placeholder="Free article campaign"'))}${fld("g-tb", "Title (Bangla) *", inp("g-tb", c.title_bn, 'maxlength="140"'))}</div>
      <div class="pr-two">${fld("g-xe", "Text (English)", txt("g-xe", c.text_en, 3, 800))}${fld("g-xb", "Text (Bangla)", txt("g-xb", c.text_bn, 3, 800))}</div>
      <div class="fld"><label>Free for these services *</label><div class="pr-checks">${svcs.map((s) => `<label class="chk"><input type="checkbox" data-sk="${esc(s.key)}"${picked.has(s.key) ? " checked" : ""}> ${esc(s.name_en)}</label>`).join("")}</div></div>
      <div class="pr-three">${fld("g-sl", "Free slots", inp("g-sl", c.max_slots == null ? "" : c.max_slots, 'inputmode="numeric" placeholder="unlimited"'), "total across everyone")}${fld("g-st", "Starts (Dhaka time)", inp("g-st", toLocal(c.starts_at), 'type="datetime-local"'))}${fld("g-en", "Ends (Dhaka time)", inp("g-en", toLocal(c.ends_at), 'type="datetime-local"'))}</div>
      ${chk("g-ac", "Campaign is on", c.active)}`;
    return dialog({ title: n ? "New free campaign" : "Edit campaign", html, wide: true, onSave: async (bg) => {
      const keys = [...bg.querySelectorAll("[data-sk]:checked")].map((x) => x.dataset.sk), sl = num(val(bg, "g-sl"));
      if (val(bg, "g-te").length < 2 || val(bg, "g-tb").length < 2) throw new Error("Please give the title in both English and Bangla.");
      if (!keys.length) throw new Error("Pick at least one service.");
      if (Number.isNaN(sl) || (sl != null && sl < 1)) throw new Error("Free slots must be 1 or more (or empty for unlimited).");
      const row = { title_en: val(bg, "g-te"), title_bn: val(bg, "g-tb"), text_en: val(bg, "g-xe") || null, text_bn: val(bg, "g-xb") || null, service_keys: keys, max_slots: sl || null, starts_at: fromLocal(val(bg, "g-st")), ends_at: fromLocal(val(bg, "g-en")), active: val(bg, "g-ac") };
      if (row.starts_at && row.ends_at && row.ends_at <= row.starts_at) throw new Error("The end must be after the start.");
      if (n) must(await sb.from("pr_campaigns").insert(row)); else must(await sb.from("pr_campaigns").update(row).eq("id", c.id));
    } });
  }

  /* ---------------- OUR WORK (samples shown on /pr under "Our work & how it performs") ---------------- */
  const WK = { graphic: ["🖼️", "Graphic post"], reel: ["🎬", "Reel / video"], article: ["📰", "Article"], event: ["🎤", "Event"], other: ["✨", "Other"] };
  async function viewWork(view) {
    bind(view);
    view.innerHTML = head("Our work") + tabs("work") + loadingCard();
    let rows;
    try { rows = must(await sb.from("pr_work").select("*").order("sort").order("posted_on", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false })) || []; }
    catch (e) { view.innerHTML = head("Our work") + tabs("work") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const st = { removed: false };
    const live = () => rows.filter((w) => !w.deleted_at);
    view.innerHTML = head("Our work", `<button type="button" class="b b-orange" data-a="add">➕ Add work</button>`) + tabs("work") + `
      <div class="msg info">These samples appear on /pr under <b>“Our work &amp; how it performs”</b> — a picture, the numbers and (if you add one) a link to the real post, reel or article. Add graphic posts, reels, articles or events, edit the numbers any time, and remove what you no longer want. <b>${live().filter((w) => w.active).length}</b> showing now (the page shows up to 24).</div>
      <label class="chk" style="margin:0 2px 12px"><input type="checkbox" id="rm"> Show removed</label><div class="rows" id="list"></div>`;
    const n = (v) => (v == null ? "" : Number(v).toLocaleString("en-IN"));
    const paint = () => {
      const l = rows.filter((w) => (st.removed ? !!w.deleted_at : !w.deleted_at)), act = live();
      $("#list", view).innerHTML = l.length ? l.map((w) => {
        const k = WK[w.kind] || WK.other, i = act.indexOf(w);
        const mt = [w.views != null ? n(w.views) + " views" : "", w.reactions != null ? n(w.reactions) + " reactions" : "", w.comments != null ? n(w.comments) + " comments" : "", w.shares != null ? n(w.shares) + " shares" : ""].filter(Boolean);
        return `<div class="row pr-row${w.active || w.deleted_at ? "" : " pr-off"}"><div class="th pr-wth">${w.image_url ? `<img src="${esc(w.image_url)}" alt="" loading="lazy">` : `<span aria-hidden="true">${k[0]}</span>`}</div>
          <div class="ti"><h3>${esc(w.title_en)} ${pill(w.deleted_at ? "none" : w.active ? "verified" : "pending", w.deleted_at ? "removed" : w.active ? "showing" : "hidden")} <small>· ${k[0]} ${esc(k[1])}</small></h3>
          <div class="meta"><span>${esc(w.title_bn)}</span>${w.posted_on ? `<span>${esc(fmtDay(w.posted_on))}</span>` : ""}${mt.length ? `<span>${esc(mt.join(" · "))}</span>` : `<span class="muted">no numbers</span>`}${w.link_url ? `<span><a href="${esc(safeHref(w.link_url))}" target="_blank" rel="noopener noreferrer">Open link ↗</a></span>` : `<span class="muted">no link</span>`}</div></div>
          <div class="acts">${w.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(w.id)}">Restore</button>` : `${st.removed ? "" : `<button type="button" class="b b-ghost b-sm" data-a="up" data-id="${esc(w.id)}" aria-label="Move earlier"${i <= 0 ? " disabled" : ""}>▲</button><button type="button" class="b b-ghost b-sm" data-a="down" data-id="${esc(w.id)}" aria-label="Move later"${i < 0 || i >= act.length - 1 ? " disabled" : ""}>▼</button>`}<button type="button" class="b b-line b-sm" data-a="toggle" data-id="${esc(w.id)}">${w.active ? "Hide" : "Show"}</button><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(w.id)}">Edit</button><button type="button" class="b b-ghost b-sm pr-danger" data-a="remove" data-id="${esc(w.id)}">Remove</button>`}</div></div>`;
      }).join("") : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No work added yet"}</b>${st.removed ? "" : "Add your first sample with “Add work”. With none, the section on /pr only shows the directory logos."}</div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    const reload = async () => { const y = window.scrollY; await viewWork(view); window.scrollTo(0, y); };
    const byId = (id) => rows.find((w) => w.id === id);
    const upd = async (id, patch) => must(await sb.from("pr_work").update(Object.assign({ updated_at: new Date().toISOString() }, patch)).eq("id", id));
    view._h.toggle = (b) => busy(b, async () => { const w = byId(b.dataset.id); await upd(w.id, { active: !w.active }); await reload(); });
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this work?", body: "It disappears from /pr. You can bring it back with “Show removed” → Restore.", ok: "Remove", danger: true }))) return; await upd(b.dataset.id, { deleted_at: new Date().toISOString(), active: false }); await reload(); });
    view._h.restore = (b) => busy(b, async () => { await upd(b.dataset.id, { deleted_at: null }); await reload(); });
    const move = (b, dir) => busy(b, async () => {
      const act = live(), i = act.findIndex((w) => w.id === b.dataset.id), j = i + dir; if (i < 0 || j < 0 || j >= act.length) return;
      const o = act.slice(); [o[i], o[j]] = [o[j], o[i]];
      for (let k = 0; k < o.length; k++) { if (o[k].sort !== (k + 1) * 10) await upd(o[k].id, { sort: (k + 1) * 10 }); }
      await reload();
    });
    view._h.up = (b) => move(b, -1); view._h.down = (b) => move(b, 1);
    view._h.add = () => workForm(null, live().length).then((ok) => ok && reload());
    view._h.edit = (b) => workForm(byId(b.dataset.id), live().length).then((ok) => ok && reload());
  }
  /* the other-language title, made with the same free translator the article editor uses (Google web, then MyMemory). "" = it could not be done: the caller copies the title instead. */
  async function translateTitle(text, from) {
    const TR = window.VOSB_TR; if (!TR || !String(text || "").trim()) return "";
    try { return String((await TR.headline(String(text).trim(), from, from === "en" ? "bn" : "en")) || "").trim().slice(0, 200); } catch (e) { return ""; }
  }
  function workForm(w, count) {
    const nw = !w; w = w || { kind: "graphic", title_bn: "", title_en: "", image_url: "", link_url: "", posted_on: dhakaToday(), views: null, reactions: null, comments: null, shares: null, sort: (count + 1) * 10, active: true };
    const html = `<div class="fld pr-wimp"><label for="w-imp">${nw ? "Paste a link — the form fills itself" : "Paste a new link to refill this form"}</label>
        <div class="pr-wimp-row"><input class="inp" id="w-imp" maxlength="700" inputmode="url" autocomplete="off" placeholder="https://www.facebook.com/reel/… or a post, Instagram, YouTube, article link"><button type="button" class="b b-orange b-sm" id="w-imp-go">Fetch</button></div>
        <span class="hint" id="w-imp-st">Reads the cover, title, date and any numbers the page shows publicly. You check everything before saving.</span></div>
      <div class="pr-two">${fld("w-k", "What is it?", sel("w-k", Object.keys(WK).map((k) => [k, WK[k][0] + " " + WK[k][1]]), w.kind))}${fld("w-d", "Date it was published", inp("w-d", w.posted_on || "", 'type="date"'))}</div>
      <div class="pr-two">${fld("w-te", "Title (English) *", inp("w-te", w.title_en, 'maxlength="200"'))}${fld("w-tb", "Title (Bangla) *", inp("w-tb", w.title_bn, 'maxlength="200"'))}</div>
      <p class="muted" style="margin:-6px 0 12px">Fill one language — the other is translated automatically (you can edit it).</p>
      <div class="fld"><label for="w-img">Picture</label><div class="pr-wpick"><div class="pr-wprev" id="w-prev">${w.image_url ? `<img src="${esc(w.image_url)}" alt="">` : "<span>No picture</span>"}</div>
        <div class="pr-wctl"><label class="b b-line b-sm" for="w-file">⬆ Upload a picture</label><input type="file" id="w-file" accept="image/*" hidden><button type="button" class="b b-ghost b-sm" id="w-clr">Clear</button>
        <span class="hint" id="w-st">Portrait (4:5, e.g. 1080×1350) looks best. Big pictures are shrunk automatically.</span></div></div>
        ${inp("w-img", w.image_url || "", 'maxlength="600" placeholder="…or paste a picture link (https://…)" inputmode="url"')}</div>
      ${fld("w-lk", "Link to the post / reel / article (optional)", inp("w-lk", w.link_url || "", 'maxlength="600" inputmode="url" placeholder="https://www.facebook.com/…"'), "Visitors tap the picture to open it in a new tab.")}
      <div class="pr-two">${fld("w-v", "Views", inp("w-v", w.views == null ? "" : w.views, 'inputmode="numeric"'), "leave empty to hide")}${fld("w-r", "Reactions", inp("w-r", w.reactions == null ? "" : w.reactions, 'inputmode="numeric"'))}</div>
      <div class="pr-two">${fld("w-c", "Comments", inp("w-c", w.comments == null ? "" : w.comments, 'inputmode="numeric"'))}${fld("w-s", "Shares", inp("w-s", w.shares == null ? "" : w.shares, 'inputmode="numeric"'))}</div>
      <div class="pr-two">${fld("w-o", "Order on the page", inp("w-o", w.sort, 'inputmode="numeric"'), "small number = first")}<div class="fld">${chk("w-on", "Show on /pr", w.active)}</div></div>
      <p class="muted" style="margin:0">Keep the numbers honest — copy them from the platform’s own insights.</p>`;
    return dialog({ title: nw ? "Add work" : "Edit work", html, wide: true, ok: nw ? "Add" : "Save",
      onOpen: (bg) => {
        const setPrev = (u) => { bg.querySelector("#w-prev").innerHTML = u ? `<img src="${esc(u)}" alt="">` : "<span>No picture</span>"; };
        bg.querySelector("#w-img").addEventListener("change", (e) => setPrev(e.target.value.trim()));
        /* paste a link → title, kind, date, picture and any public numbers are read by the work-import function; the picture goes through the normal upload */
        const sniff = (h) => (h[0] === 0xff && h[1] === 0xd8 ? "image/jpeg" : h[0] === 0x89 && h[1] === 0x50 ? "image/png" : h[0] === 0x47 && h[1] === 0x49 ? "image/gif"
          : h[0] === 0x52 && h[1] === 0x49 && h[8] === 0x57 ? "image/webp" : h[4] === 0x66 && h[5] === 0x74 && h[6] === 0x79 && h[7] === 0x70 ? "image/avif" : "");
        const impIn = bg.querySelector("#w-imp"), impGo = bg.querySelector("#w-imp-go"), impSt = bg.querySelector("#w-imp-st");
        const setV = (id, v) => { const el = bg.querySelector("#" + id); if (el) el.value = v == null ? "" : v; };
        const runImport = async () => {
          const raw = impIn.value.trim(); if (!raw) { impSt.textContent = "Paste the link of the post, reel or article first."; impIn.focus(); return; }
          let u; try { u = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch (e) { impSt.textContent = "That does not look like a web address."; return; }
          if (!/^https?:$/.test(u.protocol)) { impSt.textContent = "Only http:// or https:// links work."; return; }
          ["fbclid", "mibextid", "rdid", "share_url", "igshid", "igsh", "si", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach((k) => u.searchParams.delete(k));
          impGo.disabled = true; impIn.disabled = true; impSt.classList.remove("err"); impSt.textContent = "Reading the link…";
          let d;
          try {
            const r = await sb.functions.invoke("work-import", { body: { url: u.href } });
            if (r.error) { let m = ""; try { m = (await r.error.context.json()).error; } catch (e) { /* */ } throw new Error(m || "The link reader did not answer. Try again, or fill the form by hand."); }
            d = r.data; if (!d || !d.ok || !d.meta) throw new Error((d && d.error) || "Could not read this link.");
          } catch (e) { impSt.classList.add("err"); impSt.textContent = errMsg(e); impGo.disabled = false; impIn.disabled = false; return; }
          const m = d.meta, got = [], miss = [];
          if (WK[m.kind]) setV("w-k", m.kind);
          if (m.title) {
            setV(m.lang === "bn" ? "w-tb" : "w-te", m.title); setV(m.lang === "bn" ? "w-te" : "w-tb", ""); impSt.textContent = "Translating the title…";
            const o = await translateTitle(m.title, m.lang === "bn" ? "bn" : "en");
            if (o) { setV(m.lang === "bn" ? "w-te" : "w-tb", o); got.push("title (both languages)"); } else got.push("title (translation failed — it will be copied on save)");
          } else miss.push("title");
          if (m.date) { setV("w-d", m.date); got.push("date"); } else miss.push("date");
          setV("w-lk", u.href);
          [["views", "w-v"], ["reactions", "w-r"], ["comments", "w-c"], ["shares", "w-s"]].forEach(([k, id]) => { if (m[k] != null) { setV(id, m[k]); got.push(k); } else miss.push(k); });
          let picNote = "";
          if (m.image) {
            impSt.textContent = "Copying the cover picture…";
            try {
              const r = await sb.functions.invoke("import-article", { body: { image: m.image, referer: d.pageUrl } });
              if (r.error || !(r.data instanceof Blob)) throw new Error((r.data && r.data.error) || "the site refused the picture");
              const type = sniff(new Uint8Array(await r.data.slice(0, 16).arrayBuffer())); if (!type) throw new Error("not a picture file");
              if (!X.uploadImage) throw new Error("upload is not available here");
              const url = await X.uploadImage(new File([r.data], "pic." + type.split("/")[1], { type }), "pr-work");
              setV("w-img", url); setPrev(url); got.push("picture");
            } catch (e) { miss.push("picture"); picNote = " The cover could not be copied (" + String((e && e.message) || e).slice(0, 60) + ") — upload one yourself."; }
          } else miss.push("picture");
          const gNote = d.graph === "used" ? " Numbers read from your Facebook Page." : /^(failed|skipped)/.test(d.graph || "") ? " (Facebook Page numbers not used — " + String(d.graph).replace(/^\w+:\s*/, "") + ".)" : "";
          impSt.textContent = "✓ Filled: " + (got.join(", ") || "nothing") + "." + gNote + (miss.length ? " Not on the page: " + miss.join(", ") + " — type them in if you want." : "") + picNote + " Check everything, then press " + (nw ? "Add" : "Save") + ".";
          impGo.disabled = false; impIn.disabled = false;
        };
        impGo.addEventListener("click", runImport);
        impIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); runImport(); } });
        bg.querySelector("#w-clr").addEventListener("click", () => { bg.querySelector("#w-img").value = ""; setPrev(""); });
        bg.querySelector("#w-file").addEventListener("change", async (e) => {
          const f = e.target.files && e.target.files[0], stx = bg.querySelector("#w-st"); if (!f) return;
          if (!X.uploadImage) { stx.textContent = "Upload is not available here — paste a picture link instead."; return; }
          stx.textContent = "Optimising & uploading…";
          try { const u = await X.uploadImage(f, "pr-work"); bg.querySelector("#w-img").value = u; setPrev(u); stx.textContent = "Uploaded ✓"; }
          catch (er) { stx.textContent = "Upload failed: " + errMsg(er); }
          e.target.value = "";
        });
      },
      onSave: async (bg) => {
        let te = val(bg, "w-te"), tb = val(bg, "w-tb"); if (!te && !tb) throw new Error("Enter a title (at least in one language).");
        if (!te || !tb) { const o = await translateTitle(te || tb, te ? "en" : "bn"); if (o) { if (!te) te = o; else tb = o; } }   // one language typed: translate the other
        te = te || tb; tb = tb || te;
        const img = val(bg, "w-img"), lk = val(bg, "w-lk"), d = val(bg, "w-d"), sort = num(val(bg, "w-o"));
        if (img && !/^(https:\/\/\S+|\/img\/pr\/[A-Za-z0-9._-]+)$/.test(img)) throw new Error("The picture link must start with https://");
        if (lk && !/^https?:\/\/\S+$/.test(lk)) throw new Error("The link must start with http:// or https://");
        if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Pick a valid date.");
        const m = (id, label) => { const v = num(val(bg, id)); if (v != null && (!Number.isInteger(v) || v < 0 || v > 1e10)) throw new Error(label + " must be a whole number (or empty)."); return v; };
        if (!Number.isInteger(sort)) throw new Error("Order must be a whole number.");
        const row = { kind: val(bg, "w-k"), title_en: te, title_bn: tb, image_url: img || null, link_url: lk || null, posted_on: d || null, views: m("w-v", "Views"), reactions: m("w-r", "Reactions"), comments: m("w-c", "Comments"), shares: m("w-s", "Shares"), sort, active: val(bg, "w-on"), updated_at: new Date().toISOString() };
        if (nw) must(await sb.from("pr_work").insert(row)); else must(await sb.from("pr_work").update(row).eq("id", w.id));
      } });
  }

  /* ---------------- PAGE & STATS ---------------- */
  async function viewSettings(view) {
    bind(view);
    view.innerHTML = head("Page & stats") + tabs("settings") + loadingCard();
    let cur = {};
    try { const r = must(await sb.from("site_settings").select("value").eq("key", "pr_page").maybeSingle()); cur = (r && r.value) || {}; } catch (e) { view.innerHTML = head("Page & stats") + tabs("settings") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(); refreshBadges();
    const s = cur.stats || {};
    view.innerHTML = head("Page & stats") + tabs("settings") + `<form class="card" id="f" novalidate>
      <h2>Reach numbers shown on /pr</h2>
      <p class="muted" style="margin-top:-6px">Keep these honest — they are shown to advertisers. Update them whenever your page grows.</p>
      <div class="pr-three">${fld("p-av", "Average views per post", inp("p-av", s.avg_views == null ? "" : s.avg_views, 'inputmode="numeric"'))}${fld("p-mn", "Top posts: from (views)", inp("p-mn", s.peak_min == null ? "" : s.peak_min, 'inputmode="numeric"'))}${fld("p-mx", "Top posts: up to (views)", inp("p-mx", s.peak_max == null ? "" : s.peak_max, 'inputmode="numeric"'))}${fld("p-rv", "Reels & video views (shown as N+)", inp("p-rv", s.video_views == null ? "" : s.video_views, 'inputmode="numeric"'))}</div>
      <div class="pr-three">${fld("p-fo", "Facebook page followers", inp("p-fo", s.followers == null ? "" : s.followers, 'inputmode="numeric"'))}${fld("p-vi", "Website visitors / month", inp("p-vi", s.monthly_visitors == null ? "" : s.monthly_visitors, 'inputmode="numeric"'))}${fld("p-em", "Contact e-mail", inp("p-em", cur.contact_email || "", 'type="email" placeholder="partnerships@voiceofstartup.bd"'))}${fld("p-wa", "WhatsApp number (optional)", inp("p-wa", cur.whatsapp || "", 'inputmode="tel" placeholder="8801XXXXXXXXX"'), "with country code; empty = hidden")}</div>
      <div class="pr-two">${fld("p-ib", "Intro line (Bangla, optional)", txt("p-ib", cur.intro_bn || "", 3, 400), "shown above the numbers")}${fld("p-ie", "Intro line (English, optional)", txt("p-ie", cur.intro_en || "", 3, 400))}</div>
      ${chk("p-on", "PR page is open for orders", cur.enabled !== false)}
      <div class="msg err" hidden id="pm"></div>
      <div class="acts"><button type="submit" class="b b-orange">Save</button><a class="b b-line" href="/pr" target="_blank" rel="noopener">Open /pr ↗</a></div></form>
      <div class="msg info">Payment numbers and on/off for bKash, Nagad and others are shared with the company listing fee — change them in <a href="#/company-settings">Companies → Settings</a>. Orders always show the TrxID so you can match it in your bKash account.</div>`;
    $("#f", view).addEventListener("submit", (e) => {
      e.preventDefault();
      const b = e.submitter || $("button[type=submit]", view), pm = $("#pm", view); pm.hidden = true;
      busy(b, async () => {
        const g = (id) => { const el = $("#" + id, view); return el.type === "checkbox" ? el.checked : el.value.trim(); };
        const n = (id) => { const v = num(g(id)); if (Number.isNaN(v) || (v != null && (v < 0 || v > 1e10))) throw new Error("Please check the numbers."); return v; };
        try {
          const mn = n("p-mn"), mx = n("p-mx"); if (mn != null && mx != null && mx < mn) throw new Error("“Up to” views must not be less than “from”.");
          const em = g("p-em"); if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new Error("Enter a valid contact e-mail.");
          const wa = g("p-wa").replace(/[^\d]/g, "");
          const value = { enabled: g("p-on"), stats: { avg_views: n("p-av"), peak_min: mn, peak_max: mx, monthly_visitors: n("p-vi"), followers: n("p-fo"), video_views: n("p-rv") }, contact_email: em, whatsapp: wa, intro_bn: g("p-ib"), intro_en: g("p-ie") };
          must(await sb.from("site_settings").upsert({ key: "pr_page", value, updated_at: new Date().toISOString() }, { onConflict: "key" }));
          toast("Saved — the /pr page is updated", "ok");
        } catch (er) { pm.hidden = false; pm.textContent = errMsg(er); }
      });
    });
  }


  /* ---------------- SUBSCRIPTIONS (monthly plans) ----------------
     Plans, subscribers, payments to check, renewals due and the on/off settings. Everything is changed through the database:
     plans = pr_plans (admin-only table), subscribers = admin_sub_* functions (owner-only inside the database), settings = site_settings "pr_subs". */
  const SUB_L = { pending: "Waiting for payment", active: "Active", paused: "Paused", cancelled: "Cancelled" };
  const SUB_PILL = { pending: "pending", active: "verified", paused: "in_progress", cancelled: "cancelled" };
  const subPill = (s) => pill(SUB_PILL[s] || "new", SUB_L[s] || s);
  const SUB_MODES = [["subs", "Subscribers"], ["pay", "Payments"], ["due", "Renewals"], ["cus", "Custom"], ["plans", "Plans"], ["set", "Settings"]];
  const lines = (t) => String(t || "").split(/\n/).map((x) => x.trim()).filter(Boolean);
  const perkLines = (perks) => (Array.isArray(perks) ? perks : []).map((x) => (x.en || "") + (x.bn ? " | " + x.bn : "")).join("\n");
  /* multi-month discounts of a plan: rows of "months" + "% off" (up to 6) */
  const bulkRow = (b) => `<div class="pr-it pr-it-bk" data-bk><label class="pr-it-q"><span>Months paid at once</span><input class="inp" data-k="m" inputmode="numeric" maxlength="2" value="${esc(b.months == null ? "" : b.months)}"></label><label class="pr-it-q"><span>Discount %</span><input class="inp" data-k="pc" inputmode="numeric" maxlength="2" value="${esc(b.percent == null ? "" : b.percent)}"></label><button type="button" class="b b-ghost b-sm pr-it-x" data-br aria-label="Remove this row">✕ <span>Remove</span></button></div>`;
  const bulkHtml = (list) => `<div class="pr-its" data-bks>${(list || []).map(bulkRow).join("")}</div><button type="button" class="b b-line b-sm" data-ba>➕ Add a discount</button>`;
  const bindBulk = (bg) => bg.addEventListener("click", (e) => {
    const a = e.target.closest("[data-ba]"), r = e.target.closest("[data-br]");
    if (a) { e.preventDefault(); const h = bg.querySelector("[data-bks]"); if (h.querySelectorAll("[data-bk]").length >= 6) return; const t = document.createElement("div"); t.innerHTML = bulkRow({}); h.appendChild(t.firstElementChild); }
    else if (r) { e.preventDefault(); const row = r.closest("[data-bk]"); if (row) row.remove(); }
  });
  const readBulk = (bg) => {
    const out = [], seen = new Set();
    bg.querySelectorAll("[data-bk]").forEach((row) => {
      const m = num(row.querySelector("[data-k=m]").value.trim()), pc = num(row.querySelector("[data-k=pc]").value.trim());
      if (m == null && pc == null) return;
      if (!Number.isInteger(m) || m < 2 || m > 24) throw new Error("Months paid at once must be a whole number from 2 to 24.");
      if (!Number.isInteger(pc) || pc < 1 || pc > 90) throw new Error("Discount % must be a whole number from 1 to 90.");
      if (seen.has(m)) throw new Error("The same number of months is listed twice.");
      seen.add(m); out.push({ months: m, percent: pc });
    });
    return out.sort((a, b) => a.months - b.months);
  };
  const readPerks = (t) => lines(t).slice(0, 12).map((l) => { const i = l.indexOf("|"); const en = (i < 0 ? l : l.slice(0, i)).trim(), bn = (i < 0 ? "" : l.slice(i + 1)).trim(); return { en: en || bn, bn: bn || en }; });
  const itemRow = (it, svcs) => `<div class="pr-it" data-it><select class="sel" data-k="svc" aria-label="Service">${svcs.map((s) => `<option value="${esc(s.key)}"${s.key === it.svc ? " selected" : ""}>${esc(s.icon || "📣")} ${esc(s.name_en)}${s.deleted_at ? " (removed)" : ""}</option>`).join("")}</select><label class="pr-it-q"><span>How many a month</span><input class="inp" data-k="qty" inputmode="numeric" maxlength="4" placeholder="Unlimited" value="${esc(it.qty == null ? "" : it.qty)}"></label><button type="button" class="b b-ghost b-sm pr-it-x" data-ir aria-label="Remove this item">✕ <span>Remove</span></button></div>`;
  const itemsHtml = (items, svcs) => `<div class="pr-its" data-its>${(items || []).map((i) => itemRow(i, svcs)).join("")}</div><button type="button" class="b b-line b-sm" data-ia>➕ Add item</button>`;
  const bindItems = (bg, svcs) => bg.addEventListener("click", (e) => {
    const a = e.target.closest("[data-ia]"), r = e.target.closest("[data-ir]");
    if (a) { e.preventDefault(); const h = bg.querySelector("[data-its]"); const t = document.createElement("div"); t.innerHTML = itemRow({ svc: (svcs[0] || {}).key, qty: null }, svcs); h.appendChild(t.firstElementChild); }
    else if (r) { e.preventDefault(); const row = r.closest("[data-it]"); if (row) row.remove(); }
  });
  const readItems = (bg) => {
    const out = [], seen = new Set();
    bg.querySelectorAll("[data-it]").forEach((row) => {
      const svc = row.querySelector("[data-k=svc]").value, raw = row.querySelector("[data-k=qty]").value.trim(), q = raw === "" ? null : num(raw);   // empty = unlimited
      row.classList.remove("bad");
      if (q !== null && (!Number.isInteger(q) || q < 1 || q > 999)) {
        row.classList.add("bad"); const f = row.querySelector("[data-k=qty]"); f.focus(); row.scrollIntoView({ block: "center", behavior: "smooth" });
        throw new Error("“" + row.querySelector("[data-k=svc]").selectedOptions[0].textContent.trim() + "”: type a whole number from 1 to 999, or leave it empty for unlimited.");
      }
      if (seen.has(svc)) throw new Error("The same service is listed twice — combine them into one line.");
      seen.add(svc); out.push({ svc, qty: q });
    });
    if (!out.length) throw new Error("Add at least one item.");
    return out;
  };
  const subDates = (q) => (q.start_day ? `${fmtDayS(q.start_day)} → ${fmtDayS(q.end_day)} ${String(q.end_day).slice(0, 4)}` : "not started");
  const daysBetween = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 864e5);

  async function viewSubs(view) {
    bind(view);
    view.innerHTML = head("Subscriptions") + tabs("subs") + loadingCard();
    let plans, subs, pers, ords, svcs, groups, cfgRow, cust, ccfgRow;
    try {
      [plans, subs, pers, ords, svcs, groups, cfgRow, cust, ccfgRow] = await Promise.all([
        sb.from("pr_plans").select("*").order("sort").order("created_at"),
        fetchAll(() => sb.from("pr_subscriptions").select("*").order("created_at", { ascending: false }).order("id")),
        fetchAll(() => sb.from("pr_sub_periods").select("*").order("created_at", { ascending: false }).order("id")),
        fetchAll(() => sb.from("pr_orders").select("id,order_no,sub_id,sub_period_id,service_key,service_name_en,qty,status,deleted_at,created_at").not("sub_id", "is", null).order("created_at", { ascending: false }).order("id")),
        sb.from("pr_services").select("key,name_en,icon,price,slot_group,deleted_at").order("sort").order("name_en"),
        sb.from("pr_slot_groups").select("key,name_en,daily_cap,sub_cap").order("sort"),
        sb.from("site_settings").select("value").eq("key", "pr_subs").maybeSingle(),
        fetchAll(() => sb.from("pr_custom_plans").select("*").order("created_at", { ascending: false }).order("id")),
        sb.from("site_settings").select("value").eq("key", "pr_custom").maybeSingle()]);
      plans = must(plans) || []; subs = must(subs) || []; pers = must(pers) || []; ords = must(ords) || []; svcs = must(svcs) || []; groups = must(groups) || []; cfgRow = must(cfgRow); cust = must(cust) || []; ccfgRow = must(ccfgRow);
    } catch (e) { view.innerHTML = head("Subscriptions") + tabs("subs") + errorCard(e); return; }
    if (!view.isConnected) return;
    attention(true).then(refreshBadges);
    const cfg = (cfgRow && cfgRow.value) || {}, on = cfg.enabled === true;
    const today = dhakaToday(), svcBy = {}; svcs.forEach((s) => (svcBy[s.key] = s));
    const used = {}; ords.filter((o) => liveOrder(o) && o.sub_period_id).forEach((o) => { const k = o.sub_period_id; (used[k] = used[k] || {})[o.service_key] = (used[k][o.service_key] || 0) + Number(o.qty || 0); });
    const perBySub = {}; pers.filter((q) => q.status === "open").forEach((q) => (perBySub[q.sub_id] = perBySub[q.sub_id] || []).push(q));
    subs.forEach((s) => {
      s._p = (perBySub[s.id] || []).sort((a, b) => b.cycle - a.cycle);
      const ver = s._p.filter((q) => q.pay_status === "verified" && q.start_day);
      s._cur = ver.find((q) => q.start_day <= today && today <= q.end_day) || null;
      s._nxt = ver.filter((q) => q.start_day > today).sort((a, b) => (a.start_day < b.start_day ? -1 : 1))[0] || null;
      s._due = s._p.find((q) => q.pay_status !== "verified") || null;
      s._end = ver.map((q) => q.end_day).sort().pop() || null;
    });
    const planBy = {}; plans.forEach((p) => (planBy[p.id] = p));
    const remindDays = Number(cfg.remind_days) || 5;
    const st = { m: view._sm || "subs", q: "", s: "all", rm: false, cs: "all" };
    const pendingPay = pers.filter((q) => q.pay_status === "pending" && q.status === "open");
    const dueRows = subs.filter((s) => !s.deleted_at && ["active", "paused"].includes(s.status) && !s._due && !s._nxt && s._end && daysBetween(today, s._end) <= remindDays).sort((a, b) => (a._end < b._end ? -1 : 1));
    const modeCount = { pay: pendingPay.length, due: dueRows.length, cus: cust.filter((c) => !c.deleted_at && c.status === "requested").length };
    view.innerHTML = head("Subscriptions", `<span class="exp-row"><button type="button" class="b b-orange" data-a="sadd">➕ Add a subscriber</button><a class="b b-line" href="/pr#subscription" target="_blank" rel="noopener">Open on /pr ↗</a></span>`) + tabs("subs") + `
      ${on ? "" : `<div class="msg warn"><b>Subscriptions are OFF.</b> Nobody sees the plans on /pr yet. Check your plans and prices first, then switch them on. <button type="button" class="b b-orange b-sm" data-a="turnon" style="margin-left:8px">Turn on now</button></div>`}
      <div class="acts" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px">${SUB_MODES.map(([k, t]) => `<button type="button" class="b b-sm ${st.m === k ? "b-orange" : "b-line"}" data-a="mode" data-k="${k}">${t}${modeCount[k] ? ` <i class="pr-n">${modeCount[k]}</i>` : ""}</button>`).join("")}</div>
      <div id="body"></div>`;
    const body = $("#body", view);
    const reload = async () => { const y = window.scrollY; await viewSubs(view); window.scrollTo(0, y); };
    const planName = (s) => s.plan_name_en || (planBy[s.plan_id] || {}).name_en || s.plan_key;
    /* monthly pack (new since 27 Dec 2026): each month has its own share of the items; the booking day decides the month */
    const addDays = (iso, n) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
    const monthView = (q) => {
      if (!q || !q.monthly || !(Number(q.months) > 1) || !q.start_day) return null;
      const m = Number(q.months), md = Math.max(1, Math.floor(Number(q.days) / m)), dd = Math.round((Date.parse(today + "T00:00:00Z") - Date.parse(q.start_day + "T00:00:00Z")) / 864e5);
      const k = Math.min(Math.max(Math.floor(dd / md), 0), m - 1), ms = addDays(q.start_day, k * md), me = k === m - 1 ? q.end_day : addDays(ms, md - 1);
      const items = (q.items || []).map((i) => (i.qty == null || i.svc === "funding_listing" ? i : Object.assign({}, i, { qty: Math.floor((i.qty * (k + 1)) / m) - Math.floor((i.qty * k) / m) })));
      const u = {}; ords.filter((o) => liveOrder(o) && o.sub_period_id === q.id).forEach((o) => { const day = new Date(Date.parse(o.created_at) + 6 * 36e5).toISOString().slice(0, 10); if ((k === 0 || day >= ms) && (k === m - 1 || day <= me)) u[o.service_key] = (u[o.service_key] || 0) + Number(o.qty || 0); });
      return { k, m, ms, me, items, u };
    };
    const usageHtml = (q) => {
      if (!q) return "";
      const mv = monthView(q), its = mv ? mv.items : q.items || [], uu = mv ? mv.u : used[q.id] || {};
      return (mv ? `<span class="muted">Month ${mv.k + 1}/${mv.m} (this month ends ${esc(fmtDayS(mv.me))}):</span> ` : "") + its.map((i) => { const u = uu[i.svc] || 0, sv = svcBy[i.svc] || {}; return `<span title="${esc(sv.name_en || i.svc)}">${esc(sv.icon || "📣")} ${u}/${i.qty == null ? "∞" : i.qty}</span>`; }).join(" ");
    };
    const waMsg = (s, q) => { const b = s.brief || {}; const nm = b.name || "there"; return `Hello ${nm}, your ${planName(s)} plan with Voice of Startup Bangladesh ${q ? "ends on " + fmtDayS(q.end_day) + "." : "has ended."} To keep your monthly items, please renew (${bdt(planBy[s.plan_id] ? planBy[s.plan_id].price : s.price)}): https://www.voiceofstartup.bd/pr#subs\nআসসালামু আলাইকুম ${nm}, আপনার ${s.plan_name_bn || planName(s)} প্ল্যান ${q ? fmtDayS(q.end_day) + " তারিখে শেষ হচ্ছে" : "শেষ হয়ে গেছে"}। নবায়ন করতে: https://www.voiceofstartup.bd/pr#subs`; };

    const paintSubs = () => {
      const q = st.q.toLowerCase();
      const l = subs.filter((s) => (st.rm ? !!s.deleted_at : !s.deleted_at) && (st.s === "all" || s.status === st.s || (st.s === "ended" && !s._cur && s._end && !s._nxt)) && (!q || [s.sub_no, s.user_email, planName(s), (s.brief || {}).brand, (s.brief || {}).name, (s.brief || {}).phone].join(" ").toLowerCase().includes(q)));
      const active = subs.filter((s) => !s.deleted_at && s._cur).length, mrr = subs.filter((s) => !s.deleted_at && s._cur && s.status === "active").reduce((n, s) => n + Number(s._cur.price || 0), 0);
      body.innerHTML = `<div class="tiles"><div class="tile g"><small>Running now</small><b>${fmtN(active)}</b></div><div class="tile"><small>Monthly income now</small><b>${esc(bdt(mrr))}</b></div><div class="tile r"><small>Payments to check</small><b>${fmtN(pendingPay.length)}</b></div><div class="tile k"><small>Renewals due</small><b>${fmtN(dueRows.length)}</b></div></div>
        <div class="co-filters pr-filters"><input class="inp" id="sq" type="search" placeholder="Search name, brand, e-mail, SUB number…" value="${esc(st.q)}" aria-label="Search subscribers"><select class="sel" id="ss" aria-label="Status">${[["all", "All"], ["active", "Active"], ["pending", "Waiting for payment"], ["paused", "Paused"], ["cancelled", "Cancelled"], ["ended", "Month ended"]].map(([v, t]) => `<option value="${v}"${st.s === v ? " selected" : ""}>${t}</option>`).join("")}</select><label class="chk" style="margin:0"><input type="checkbox" id="rm"${st.rm ? " checked" : ""}> Show removed</label></div>
        <div class="rows">${l.length ? l.map((s) => { const b = s.brief || {}, c = s._cur; return `<div class="row pr-row"><div class="th co-logo">🗓️</div><div class="ti"><h3>${esc(b.brand || b.name || s.user_email || "Subscriber")} <small>· ${esc(planName(s))}</small> ${subPill(s.status)}${s._due ? ` ${pill(s._due.pay_status, "Month " + s._due.cycle + ": " + (PAY_L[s._due.pay_status] || s._due.pay_status))}` : ""}</h3>
          <div class="meta"><span><code>${esc(s.sub_no)}</code></span><span>${esc(s.user_email || "")}</span>${b.phone ? `<span>${esc(b.phone)}</span>` : ""}<span>${c ? `Month ${c.cycle}${Number(c.months) > 1 ? " (" + c.months + "-month pack" + (c.monthly ? ", monthly limits" : ", one pool") + ")" : ""}: ${esc(subDates(c))} · ${daysBetween(today, c.end_day)} day(s) left` : s._nxt ? "Starts " + esc(fmtDayS(s._nxt.start_day)) : s._end ? "Ended " + esc(fmtDayS(s._end)) : "Not paid yet"}</span></div>${c ? `<div class="meta pr-use-line">${usageHtml(c)}</div>` : ""}</div>
          <div class="acts"><button type="button" class="b b-line b-sm" data-a="sman" data-id="${esc(s.id)}">Manage</button></div></div>`; }).join("") : `<div class="empty"><b>${subs.length ? "No match" : "No subscribers yet"}</b>${subs.length ? "" : "People appear here when they subscribe on /pr. You can also add one yourself."}</div>`}</div>`;
      $("#sq", view).addEventListener("input", (e) => { st.q = e.target.value; clearTimeout(view._sqt); view._sqt = setTimeout(() => { paintSubs(); const i = $("#sq", view); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); });
      $("#ss", view).addEventListener("change", (e) => { st.s = e.target.value; paintSubs(); });
      $("#rm", view).addEventListener("change", (e) => { st.rm = e.target.checked; paintSubs(); });
    };
    const paintPay = () => {
      body.innerHTML = `<div class="msg info">Match each TrxID in your bKash app, then press <b>Verify</b>. The month starts the day you verify (or right after the current month ends) and the subscriber is notified.</div><div class="rows">${pendingPay.length ? pendingPay.map((q) => { const s = subs.find((x) => x.id === q.sub_id) || {}, b = s.brief || {}; return `<div class="row pr-row"><div class="th co-logo">💳</div><div class="ti"><h3>${esc(bdt(q.price))} <small>· ${esc(b.brand || b.name || s.user_email || "")} · ${esc(planName(s))} · month ${q.cycle}</small></h3>
          <div class="meta"><span><code>${esc(s.sub_no || "")}</code></span>${q.coupon_code ? `<span>Coupon <b>${esc(q.coupon_code)}</b> − ${esc(bdt(q.discount))}</span>` : ""}<span>${esc(q.pay_method || "")}</span>${q.sender_msisdn ? `<span>from ${esc(q.sender_msisdn)}</span>` : ""}<span>TrxID <b class="co-trx">${esc(q.trx_id || "—")}</b> ${copyBtn(q.trx_id, "TrxID")}</span><span>${esc(fmtDT(q.updated_at || q.created_at))}</span></div></div>
          <div class="acts"><button type="button" class="b b-green b-sm" data-a="pverify" data-id="${esc(q.id)}">Verify</button><button type="button" class="b b-line b-sm" data-a="preject" data-id="${esc(q.id)}">Reject</button></div></div>`; }).join("") : `<div class="empty"><b>Nothing to check</b>New payments show here.</div>`}</div>`;
    };
    const paintDue = () => {
      body.innerHTML = `<div class="msg info">Subscribers whose month ends within <b>${remindDays}</b> day(s) (or has ended) and who have not renewed. They also get an automatic bell reminder every morning. Change the days in <b>Settings</b>.</div><div class="rows">${dueRows.length ? dueRows.map((s) => { const b = s.brief || {}, q = s._p.find((x) => x.end_day === s._end && x.pay_status === "verified"), dl = daysBetween(today, s._end); return `<div class="row pr-row"><div class="th co-logo">⏰</div><div class="ti"><h3>${esc(b.brand || b.name || s.user_email || "")} <small>· ${esc(planName(s))}</small> ${pill(dl < 0 ? "rejected" : "pending", dl < 0 ? "Ended " + Math.abs(dl) + " day(s) ago" : dl === 0 ? "Ends today" : dl + " day(s) left")}</h3>
          <div class="meta"><span><code>${esc(s.sub_no)}</code></span><span>${esc(s.user_email || "")}</span>${b.phone ? `<span><a href="https://wa.me/${esc(String(b.phone).replace(/[^\d]/g, "").replace(/^0/, "880"))}" target="_blank" rel="noopener">WhatsApp ${esc(b.phone)}</a></span>` : ""}<span>Ends ${esc(fmtDayS(s._end))} ${esc(String(s._end).slice(0, 4))}</span></div></div>
          <div class="acts"><button type="button" class="b b-line b-sm" data-a="rcopy" data-id="${esc(s.id)}" data-q="${esc(q ? q.id : "")}">Copy reminder</button><button type="button" class="b b-green b-sm" data-a="rpaid" data-id="${esc(s.id)}">Renewed &amp; paid</button></div></div>`; }).join("") : `<div class="empty"><b>No renewals due</b>Nobody needs a reminder right now.</div>`}</div>`;
    };
    const capacity = () => {
      const act = plans.filter((p) => p.active && !p.deleted_at), unl = act.some((p) => p.seats == null);
      const gsum = {}, gunl = {}; act.forEach((p) => (p.items || []).forEach((i) => { const sv = svcBy[i.svc]; if (!sv || !sv.slot_group || p.seats == null) return; if (i.qty == null) { gunl[sv.slot_group] = true; return; } gsum[sv.slot_group] = (gsum[sv.slot_group] || 0) + p.seats * Number(i.qty || 0); }));
      const rows = groups.filter((g) => gsum[g.key] || gunl[g.key]).map((g) => { if (!gsum[g.key]) return `<div class="rv-r"><span>📅 ${esc(g.name_en)}</span><span class="muted">has an unlimited item — cannot be counted</span><b>∞</b></div>`; const cap = Number(g.sub_cap || g.daily_cap || 1) * 30, u = gsum[g.key], pct = Math.round((u / cap) * 100); return `<div class="rv-r"><span>📅 ${esc(g.name_en)}</span><span class="muted">${u} of ${cap} slots a month if every seat is sold${gunl[g.key] ? " (+ unlimited items)" : ""}</span><b class="${pct > 100 ? "pr-over" : ""}">${pct}%</b></div>`; });
      return `<div class="card"><h2>Capacity check</h2><p class="muted" style="margin-top:-6px">If every seat of every switched-on plan is sold, how much of your 30-day calendar do subscribers use? Over 100% means you cannot deliver everything.</p><div class="rv-tab">${rows.join("") || `<div class="rv-r"><span class="muted">No plan with seats and scheduled items yet</span><span></span><b>—</b></div>`}</div>${unl ? `<p class="muted">A plan without a seat limit is not counted here.</p>` : ""}</div>`;
    };
    const paintPlans = () => {
      const l = plans.filter((p) => (st.rm ? !!p.deleted_at : !p.deleted_at));
      body.innerHTML = `<div class="msg info"><b>Plans are templates.</b> Changing a plan changes <b>new subscribers and the next renewals</b> only — the month a person already paid keeps what they bought. To change someone’s current month, open them in Subscribers → Manage → Edit month. Plans are saved switched <b>off</b>; turn one on to show it on /pr.</div>
        <div class="acts" style="display:flex;gap:10px;align-items:center;margin:0 0 12px"><button type="button" class="b b-orange" data-a="padd">➕ New plan</button><label class="chk" style="margin:0"><input type="checkbox" id="rm"${st.rm ? " checked" : ""}> Show removed plans</label></div>
        <div class="rows">${l.length ? l.map((p) => { const taken = subs.filter((s) => s.plan_id === p.id && !s.deleted_at && ["pending", "active", "paused"].includes(s.status)).length; return `<div class="row pr-row"><div class="th co-logo">🗓️</div><div class="ti"><h3>${esc(p.name_en)} <small>· ${esc(bdt(p.price))} / ${p.period_days} days</small> ${p.active ? pill("verified", "On") : pill("none", "Off")}${p.popular ? ` ${pill("new", "Popular")}` : ""}</h3>
          <div class="meta"><span>${esc(p.name_bn)}</span><span>key: <code>${esc(p.key)}</code></span><span>${p.seats == null ? "unlimited seats" : taken + " of " + p.seats + " seats taken"}</span><span>order ${p.sort}</span></div>
          <div class="meta pr-use-line">${(p.items || []).map((i) => { const sv = svcBy[i.svc] || {}; return `<span>${esc(sv.icon || "📣")} ${i.qty == null ? "Unlimited" : i.qty + " ×"} ${esc(sv.name_en || i.svc)}</span>`; }).join(" ")}${(p.perks || []).map((x) => `<span>✓ ${esc(x.en)}</span>`).join(" ")}</div></div>
          <div class="acts">${p.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="pres" data-id="${esc(p.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="ptoggle" data-id="${esc(p.id)}">${p.active ? "Turn off" : "Turn on"}</button><button type="button" class="b b-line b-sm" data-a="pedit" data-id="${esc(p.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="prem" data-id="${esc(p.id)}">Remove</button>`}</div></div>`; }).join("") : `<div class="empty"><b>${st.rm ? "Nothing removed" : "No plans yet"}</b></div>`}</div>${st.rm ? "" : capacity()}`;
      $("#rm", view).addEventListener("change", (e) => { st.rm = e.target.checked; paintPlans(); });
    };
    const dhakaMonth = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 7);
    const seatManual = (c) => (c.seat_manual && c.seat_manual.month === dhakaMonth() ? Number(c.seat_manual.n) || 0 : 0);
    const seatInfo = async () => {
      const el = $("#sf-info", view); if (!el) return;
      try {
        const m0 = dhakaMonth() + "-01", d = new Date(m0 + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() + 1);
        const r = must(await sb.from("pr_sub_periods").select("sub_id").eq("pay_status", "verified").gt("price", 0).gte("start_day", m0).lt("start_day", d.toISOString().slice(0, 10)));
        const real = new Set((r || []).map((x) => x.sub_id)).size, man = Number(($("#c-sm", view) || {}).value) || 0, from = Number(($("#c-sf", view) || {}).value) || 0, tot = real + man;
        el.textContent = `This month: ${real} subscribed on the site + ${man} added by you = ${tot} shown` + (from > 0 ? (tot >= from ? ` — the line is showing on /pr.` : ` — the line stays hidden until ${from}.`) : ` — the line is switched off (0).`);
      } catch (e) { el.textContent = ""; }
    };
    /* ----- Custom plans: customers pick any services, we price them. The estimate is computed by the database from TODAY's list prices. ----- */
    const CUS_L = { requested: ["pending", "Needs a price"], quoted: ["in_progress", "Price sent"], accepted: ["verified", "Subscribed"], declined: ["cancelled", "Declined"], cancelled: ["cancelled", "Cancelled by customer"], expired: ["cancelled", "Price expired"] };
    const ccfg = (ccfgRow && ccfgRow.value) || {};
    const dayOf = (x) => String(x || "").slice(0, 10);
    const cerr = (e) => { const m = errMsg(e), map = { price_invalid: "Type the monthly price as a whole number (৳).", bulk_invalid: "Check the multi-month discounts (months 2–24, discount 1–90%, no repeats).", quote_state: "This request can no longer be priced — reload the page." }; const k = (/PR: ([a-z_]+)/.exec(m) || [])[1]; return map[k] || m; };
    const cItems = (c) => (c.items || []).map((i) => { const sv = svcBy[i.svc] || {}; return `<span>${esc(sv.icon || "📣")} ${esc(i.qty)} × ${esc(sv.name_en || i.svc)}</span>`; }).join(" ");
    const paintCus = () => {
      const unpriced = svcs.filter((s) => !s.deleted_at && !(Number(s.price) > 0));
      const rates = ccfg.rates || {}, ex = Array.isArray(ccfg.exclude) ? ccfg.exclude : ["combo"];
      const l = cust.filter((c) => (st.rm ? !!c.deleted_at : !c.deleted_at) && (st.cs === "all" || c.status === st.cs));
      const sel = `<select class="sel" id="cus-s" aria-label="Filter">${[["all", "All"]].concat(Object.keys(CUS_L).map((k) => [k, CUS_L[k][1]])).map(([k, t]) => `<option value="${k}"${st.cs === k ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
      body.innerHTML = `<div class="msg info"><b>Custom plan.</b> A customer picks any of your services and how many each month, then sends it to you. You send one <b>monthly price</b>; the customer then pays for 1, 3, 6 or 12 months like any plan. Press <b>Price it</b> — the estimate is worked out from today’s prices, so you only check and send.</div>
        <details class="card" style="margin-bottom:12px"${ccfg.enabled === true ? "" : " open"}><summary><b>Custom plan settings</b> ${ccfg.enabled === true ? `<span class="pill pr-verified">ON</span>` : `<span class="pill pr-cancelled">OFF — customers do not see it</span>`}</summary>
          <form id="cus-f" novalidate style="margin-top:10px">
            ${chk("cu-on", "Custom plan is open (the “Build my plan” card shows on /pr)", ccfg.enabled === true)}
            <div class="pr-three">${fld("cu-vd", "Keep a quoted price for … days", inp("cu-vd", ccfg.valid_days == null ? 7 : ccfg.valid_days, 'inputmode="numeric"'))}${fld("cu-fp", "“Lowest” price = suggestion minus … %", inp("cu-fp", ccfg.floor_pct == null ? 10 : ccfg.floor_pct, 'inputmode="numeric"'), "Only a guide for you — customers never see it.")}</div>
            ${fld("cu-bk", "Default multi-month discounts", bulkHtml(Array.isArray(ccfg.bulk) ? ccfg.bulk : []), "Pre-filled each time you price a request. You can change them per customer.")}
            ${fld("cu-ex", "Services customers can NOT pick", `<div class="pr-ex">${svcs.filter((s) => !s.deleted_at).map((s) => `<label class="chk" style="margin:2px 12px 2px 0"><input type="checkbox" data-ex="${esc(s.key)}"${ex.includes(s.key) ? " checked" : ""}> ${esc(s.icon || "📣")} ${esc(s.name_en)}</label>`).join("")}</div>`)}
            ${unpriced.length ? fld("cu-rt", "Your usual price for services with no list price (৳ each)", `<div class="pr-three">${unpriced.map((s) => `<label class="pr-it-q"><span>${esc(s.icon || "📣")} ${esc(s.name_en)}</span><input class="inp" data-rate="${esc(s.key)}" inputmode="numeric" maxlength="8" value="${esc(rates[s.key] == null ? "" : rates[s.key])}" placeholder="e.g. 4000"></label>`).join("")}</div>`, "These have no list price on /pr. Fill what you normally charge so the estimate can count them. Leave empty to be asked each time (recent real orders are used if there are any).") : ""}
            <div class="msg err" hidden id="cu-m"></div><div class="acts"><button type="submit" class="b b-orange b-sm">Save settings</button></div></form></details>
        <div class="acts" style="display:flex;gap:10px;align-items:center;margin:0 0 12px">${sel}<label class="chk" style="margin:0"><input type="checkbox" id="rm"${st.rm ? " checked" : ""}> Show removed</label></div>
        <div class="rows">${l.length ? l.map((c) => { const b = c.brief || {}, pl = CUS_L[c.status] || ["new", c.status]; return `<div class="row pr-row"><div class="th co-logo">🧩</div><div class="ti"><h3>${esc(c.req_no)} <small>· ${esc(b.brand || "—")} · ${esc(b.name || "")}</small> ${pill(pl[0], pl[1])}</h3>
          <div class="meta"><span>${esc(c.user_email || "")}</span><span>${esc(b.phone || "")}</span>${b.website ? `<span>${esc(b.website)}</span>` : ""}<span>asked ${esc(fmtDay(dayOf(c.created_at)))}</span></div>
          <div class="meta pr-use-line">${cItems(c)}</div>
          ${c.note ? `<div class="meta"><span>“${esc(c.note)}”</span></div>` : ""}
          ${c.status === "quoted" ? `<div class="meta"><span><b>${esc(bdt(c.monthly_price))}</b> / month</span><span>kept until ${esc(c.valid_until ? fmtDay(dayOf(c.valid_until)) : "—")}</span>${c.quote_note ? `<span>note: ${esc(c.quote_note)}</span>` : ""}</div>` : ""}
          ${c.status === "accepted" ? `<div class="meta"><span><b>${esc(bdt(c.monthly_price))}</b> / month — now a subscriber (see Subscribers)</span></div>` : ""}
          ${c.status === "declined" && c.quote_note ? `<div class="meta"><span>our note: ${esc(c.quote_note)}</span></div>` : ""}</div>
          <div class="acts">${c.deleted_at ? "" : (["requested", "quoted", "expired"].includes(c.status) ? `<button type="button" class="b b-orange b-sm" data-a="cprice" data-id="${esc(c.id)}">${c.status === "requested" ? "Price it" : "Change price"}</button>` : "") + (["requested", "quoted"].includes(c.status) ? `<button type="button" class="b b-line b-sm" data-a="cdecl" data-id="${esc(c.id)}">Decline</button>` : "") + `<button type="button" class="b b-line b-sm" data-a="crem" data-id="${esc(c.id)}">Remove</button>`}</div></div>`; }).join("") : `<div class="empty">No custom plan requests here yet.</div>`}</div>`;
      $("#cus-s", view).addEventListener("change", (e) => { st.cs = e.target.value; paintCus(); });
      $("#rm", view).addEventListener("change", (e) => { st.rm = e.target.checked; paintCus(); });
      const f = $("#cus-f", view); bindBulk(f);
      f.addEventListener("submit", (e) => {
        e.preventDefault(); const cm = $("#cu-m", view); cm.hidden = true;
        busy(e.submitter || $("button[type=submit]", f), async () => {
          try {
            const vd = num(val(f, "cu-vd")), fp = num(val(f, "cu-fp"));
            if (!Number.isInteger(vd) || vd < 1 || vd > 60) throw new Error("Keep a price for … days: a whole number from 1 to 60.");
            if (!Number.isInteger(fp) || fp < 0 || fp > 50) throw new Error("The “lowest” percent must be from 0 to 50.");
            const rt = {}; f.querySelectorAll("[data-rate]").forEach((i) => { const n = num(i.value); if (n === null) return; if (!Number.isInteger(n) || n < 1 || n > 99999999) throw new Error("Prices must be whole numbers (৳)."); rt[i.dataset.rate] = n; });
            const exl = []; f.querySelectorAll("[data-ex]").forEach((i) => { if (i.checked) exl.push(i.dataset.ex); });
            const value = Object.assign({}, ccfg, { enabled: val(f, "cu-on"), valid_days: vd, floor_pct: fp, bulk: readBulk(f), exclude: exl, rates: Object.assign({}, ccfg.rates || {}, rt) });
            unpriced.forEach((s) => { if (!(s.key in rt)) delete value.rates[s.key]; });
            must(await sb.from("site_settings").upsert({ key: "pr_custom", value, updated_at: new Date().toISOString() }, { onConflict: "key" }));
            toast(value.enabled ? "Saved — the custom plan is live on /pr" : "Saved — the custom plan is hidden on /pr", "ok"); await reload();
          } catch (er) { cm.hidden = false; cm.textContent = cerr(er); }
        });
      });
    };
    const paintSet = () => {
      body.innerHTML = `<form class="card" id="cf" novalidate><h2>Subscription page settings</h2>
        ${chk("c-on", "Subscriptions are open (plans, the Subscription button and the section show on /pr)", on)}
        <div class="pr-two">${fld("c-te", "Section title (English)", inp("c-te", cfg.title_en || "", 'maxlength="80"'))}${fld("c-tb", "Section title (Bangla)", inp("c-tb", cfg.title_bn || "", 'maxlength="80"'))}</div>
        <div class="pr-two">${fld("c-ie", "Intro line (English)", txt("c-ie", cfg.intro_en || "", 2, 300))}${fld("c-ib", "Intro line (Bangla)", txt("c-ib", cfg.intro_bn || "", 2, 300))}</div>
        <div class="pr-two">${fld("c-be", "Top button text (English)", inp("c-be", cfg.btn_en || "", 'maxlength="30"'))}${fld("c-bb", "Top button text (Bangla)", inp("c-bb", cfg.btn_bn || "", 'maxlength="30"'))}</div>
        ${chk("c-bp", "Show the lowest price on the button (“from ৳1,500”)", cfg.btn_price === true)}
        ${chk("c-ml", "Also send subscriber notices by e-mail (payment checked, renewal reminders). Bell and phone notices always work.", cfg.mail !== false)}
        <div class="pr-three">${fld("c-md", "Subscribers book at least … days ahead", inp("c-md", cfg.min_days_ahead == null ? 1 : cfg.min_days_ahead, 'inputmode="numeric"'), "0 = same day. Never earlier than the service’s own lead time.")}${fld("c-rd", "Renewal reminder: days before the end", inp("c-rd", cfg.remind_days == null ? 5 : cfg.remind_days, 'inputmode="numeric"'))}${fld("c-gd", "Seat grace after a month ends (days)", inp("c-gd", cfg.grace_days == null ? 7 : cfg.grace_days, 'inputmode="numeric"'), "A seat is held this long so they can renew.")}</div>
        ${fld("c-sf", "Show “subscribers this month” once the real number reaches … (0 = never show)", inp("c-sf", cfg.seat_show_from == null ? 10 : cfg.seat_show_from, 'inputmode="numeric"'), "It is the REAL number of paid plan months that start this month; it grows by itself and starts again from 0 each month. Below this number the line stays hidden.")}
        ${fld("c-sm", "Subscribers confirmed outside the site this month (e-mail / WhatsApp)", inp("c-sm", seatManual(cfg), 'inputmode="numeric"'), "Add only REAL subscribers you confirmed by e-mail or WhatsApp. They are added to the on-site count and the number goes back to 0 by itself next month.")}
        <p class="muted" id="sf-info" style="margin:-4px 0 10px">Counting…</p>
        <div class="pr-two">${fld("c-re", "Rules under the plans (English)", txt("c-re", (cfg.rules_en || []).join("\n"), 5, 900), "One line each")}${fld("c-rb", "Rules under the plans (Bangla)", txt("c-rb", (cfg.rules_bn || []).join("\n"), 5, 900), "One line each")}</div>
        <div class="msg err" hidden id="cm"></div><div class="acts"><button type="submit" class="b b-orange">Save</button></div></form>`;
      seatInfo(); ["c-sm", "c-sf"].forEach((id) => { const el = $("#" + id, view); if (el) el.addEventListener("input", seatInfo); });
      $("#cf", view).addEventListener("submit", (e) => {
        e.preventDefault(); const b = e.submitter || $("button[type=submit]", view), cm = $("#cm", view); cm.hidden = true;
        busy(b, async () => {
          const g = (id) => { const el = $("#" + id, view); return el.type === "checkbox" ? el.checked : el.value.trim(); };
          try {
            const iv = (id, lo, hi, label) => { const n = num(g(id)); if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(label + " must be a whole number from " + lo + " to " + hi + "."); return n; };
            const value = Object.assign({}, cfg, { enabled: g("c-on"), title_en: g("c-te"), title_bn: g("c-tb"), intro_en: g("c-ie"), intro_bn: g("c-ib"), btn_en: g("c-be"), btn_bn: g("c-bb"), btn_price: g("c-bp"), mail: g("c-ml"), min_days_ahead: iv("c-md", 0, 60, "Days ahead"), remind_days: iv("c-rd", 0, 30, "Reminder days"), grace_days: iv("c-gd", 0, 60, "Grace days"), seat_show_from: iv("c-sf", 0, 1000, "Show seats from"), seat_manual: { month: dhakaMonth(), n: iv("c-sm", 0, 1000, "Bookings outside the site") }, rules_en: lines(g("c-re")).slice(0, 8), rules_bn: lines(g("c-rb")).slice(0, 8) });
            must(await sb.from("site_settings").upsert({ key: "pr_subs", value, updated_at: new Date().toISOString() }, { onConflict: "key" }));
            toast(value.enabled ? "Saved — subscriptions are live on /pr" : "Saved — subscriptions are hidden on /pr", "ok"); await reload();
          } catch (er) { cm.hidden = false; cm.textContent = errMsg(er); }
        });
      });
    };
    const paint = () => { view._sm = st.m; ({ subs: paintSubs, pay: paintPay, due: paintDue, cus: paintCus, plans: paintPlans, set: paintSet })[st.m](); };
    paint();
    const byPlan = (id) => plans.find((p) => p.id === id), bySub = (id) => subs.find((s) => s.id === id);
    const rpc = async (name, args) => must(await sb.rpc(name, args));
    view._h.mode = (b) => { st.m = b.dataset.k; st.rm = false; $$("[data-a=mode]", view).forEach((x) => { x.classList.toggle("b-orange", x === b); x.classList.toggle("b-line", x !== b); }); paint(); };
    view._h.turnon = (b) => busy(b, async () => { must(await sb.from("site_settings").upsert({ key: "pr_subs", value: Object.assign({}, cfg, { enabled: true }), updated_at: new Date().toISOString() }, { onConflict: "key" })); toast("Subscriptions are live on /pr", "ok"); await reload(); });
    /* plans */
    const planForm = (p) => {
      const n = !p; p = p || { key: "", name_en: "", name_bn: "", tag_en: "", tag_bn: "", price: "", period_days: 30, items: [], bulk: [], perks: [], seats: null, badge_en: "", badge_bn: "", popular: false, active: false, sort: 100 };
      const live = svcs.filter((s) => !s.deleted_at || (p.items || []).some((i) => i.svc === s.key));
      const html = `<div class="pr-two">${fld("pl-ne", "Name (English) *", inp("pl-ne", p.name_en, 'maxlength="80"'))}${fld("pl-nb", "Name (Bangla) *", inp("pl-nb", p.name_bn, 'maxlength="80"'))}</div>
        <div class="pr-three">${fld("pl-k", "Key *", inp("pl-k", p.key, 'maxlength="30" placeholder="basic"' + (n ? "" : " disabled")), "a–z, 0–9, - _ (cannot change later)")}${fld("pl-p", "Price (৳) *", inp("pl-p", p.price, 'inputmode="decimal"'))}${fld("pl-d", "Days in a month", inp("pl-d", p.period_days, 'inputmode="numeric"'), "30 = one month")}</div>
        <div class="pr-two">${fld("pl-te", "One-line tagline (English)", inp("pl-te", p.tag_en || "", 'maxlength="160"'))}${fld("pl-tb", "One-line tagline (Bangla)", inp("pl-tb", p.tag_bn || "", 'maxlength="160"'))}</div>
        ${fld("pl-it", "What the subscriber gets every month *", itemsHtml(p.items, live), "Pick a service and how many per month. Leave the number EMPTY for unlimited. Scheduled services (posts, reels, articles) are still booked on real free days.")}
        ${fld("pl-bk", "Pay several months at once — discount", bulkHtml(p.bulk), "e.g. 3 months = 10% off. The subscriber pays once and every month of the pack gets the monthly limits above (unused items expire at the end of each month; “unlimited” stays unlimited). Packs sold before 27 Dec 2026 keep one pool for the whole period. Leave empty for no multi-month option.")}
        ${fld("pl-pk", "Extra benefits (not counted, shown as ✓ lines)", txt("pl-pk", perkLines(p.perks), 3, 600), "One per line — English | বাংলা")}
        <div class="pr-three">${fld("pl-s", "Seats — empty = unlimited", inp("pl-s", p.seats == null ? "" : p.seats, 'inputmode="numeric" placeholder="unlimited"'), "Leave empty and anyone can subscribe. A number stops new people when all seats are taken (protects your calendar).")}${fld("pl-be", "Badge (English)", inp("pl-be", p.badge_en || "", 'maxlength="40" placeholder="Best value"'))}${fld("pl-bb", "Badge (Bangla)", inp("pl-bb", p.badge_bn || "", 'maxlength="40"'))}</div>
        <div class="pr-three">${fld("pl-o", "Order on the page", inp("pl-o", p.sort, 'inputmode="numeric"'), "Small number = first")}<div class="fld">${chk("pl-pop", "Highlight as “Popular”", p.popular)}</div><div class="fld">${chk("pl-on", "Show on /pr (plan is on)", p.active)}</div></div>`;
      return dialog({ title: n ? "New plan" : "Edit plan", html, wide: true, ok: n ? "Create plan" : "Save plan", onOpen: (bg) => { bindItems(bg, live); bindBulk(bg); },
        onSave: async (bg) => {
          const ne = val(bg, "pl-ne"), nb = val(bg, "pl-nb"), key = n ? val(bg, "pl-k").toLowerCase() : p.key, price = num(val(bg, "pl-p")), days = num(val(bg, "pl-d")), sraw = val(bg, "pl-s"), seats = sraw === "" ? null : num(sraw), sort = num(val(bg, "pl-o"));
          if (!ne || !nb) throw new Error("Enter the plan name in both languages.");
          if (!/^[a-z0-9_-]{2,30}$/.test(key)) throw new Error("Key: 2–30 letters (a–z), numbers, - or _.");
          if (n && plans.some((x) => x.key === key)) throw new Error("That key is already used by another plan (maybe a removed one).");
          if (price == null || Number.isNaN(price) || price < 0 || price > 1e7) throw new Error("Enter the price as a number.");
          if (!Number.isInteger(days) || days < 1 || days > 400) throw new Error("Days must be 1–400.");
          if (seats !== null && (!Number.isInteger(seats) || seats < 0)) throw new Error("Seats must be a whole number (or empty).");
          if (!Number.isInteger(sort)) throw new Error("Order must be a whole number.");
          const row = { name_en: ne, name_bn: nb, tag_en: val(bg, "pl-te") || null, tag_bn: val(bg, "pl-tb") || null, price, period_days: days, items: readItems(bg), bulk: readBulk(bg), perks: readPerks(val(bg, "pl-pk")), seats, badge_en: val(bg, "pl-be") || null, badge_bn: val(bg, "pl-bb") || null, popular: val(bg, "pl-pop"), active: val(bg, "pl-on"), sort, updated_at: new Date().toISOString() };
          if (n) must(await sb.from("pr_plans").insert(Object.assign({ key }, row))); else must(await sb.from("pr_plans").update(row).eq("id", p.id));
        } });
    };
    view._h.padd = () => planForm(null).then((ok) => ok && reload());
    view._h.pedit = (b) => planForm(byPlan(b.dataset.id)).then((ok) => ok && reload());
    view._h.ptoggle = (b) => busy(b, async () => { const p = byPlan(b.dataset.id); must(await sb.from("pr_plans").update({ active: !p.active, updated_at: new Date().toISOString() }).eq("id", p.id)); toast(p.active ? "Plan turned off" : "Plan turned on", "ok"); await reload(); });
    view._h.prem = (b) => busy(b, async () => { const p = byPlan(b.dataset.id); const n = subs.filter((s) => s.plan_id === p.id && !s.deleted_at && ["pending", "active", "paused"].includes(s.status)).length; if (!(await modal({ title: "Remove this plan?", body: (n ? n + " subscriber(s) keep their plan and their current month. " : "") + "It disappears from /pr and cannot get new subscribers. You can restore it from here or from Trash.", ok: "Remove", danger: true }))) return; must(await sb.from("pr_plans").update({ active: false, deleted_at: new Date().toISOString() }).eq("id", p.id)); await reload(); });
    view._h.pres = (b) => busy(b, async () => { must(await sb.from("pr_plans").update({ deleted_at: null }).eq("id", b.dataset.id)); toast("Restored — it is switched off, turn it on when ready", "ok"); await reload(); });
    /* custom plan: price it / decline / remove */
    const byCus = (id) => cust.find((c) => c.id === id);
    const estHtml = (est) => {
      const src = { list: "list price", rate: "your usual price", recent: "recent orders", none: "no price yet" };
      const lines = (est.lines || []).map((l) => `<tr><td>${esc(l.icon || "📣")} ${esc(l.name)}</td><td>${esc(l.qty)}</td><td>${l.unit == null ? `<input class="inp" data-rate="${esc(l.svc)}" inputmode="numeric" maxlength="8" placeholder="৳ each" style="max-width:110px">` : esc(bdt(l.unit))}</td><td><small class="muted">${esc(src[l.source] || l.source)}${l.source === "rate" ? `` : ""}${l.recent_n && l.source !== "recent" ? ` · recent orders avg ${esc(bdt(l.recent_avg))} (${esc(l.recent_n)})` : ""}${l.source === "none" ? `` : ""}</small></td><td style="text-align:right">${l.line == null ? "—" : esc(bdt(l.line))}</td></tr>`).join("");
      const miss = (est.missing || []).length;
      const plansL = (est.plans || []).map((p) => `${esc(p.name)} ${esc(bdt(p.price))}${p.ratio ? ` = ${Math.round(p.ratio * 100)}% of list${p.all_priced ? "" : " (some items unpriced)"}` : ""}`).join(" · ");
      return `<table class="tbl" style="width:100%"><thead><tr><th>Service</th><th>Qty</th><th>Price each</th><th>Based on</th><th style="text-align:right">Total</th></tr></thead><tbody>${lines}</tbody></table>
        ${miss ? `<div class="msg warn" style="margin:8px 0">Some services have no price yet — type what you would charge in the boxes above and press <b>Recalculate</b>.</div>` : ""}
        <p class="muted" style="margin:8px 0">Today’s list prices add up to <b>${esc(bdt(est.list_total))}</b>${Number(est.flat_total) ? ` + <b>${esc(bdt(est.flat_total))}</b> for services without a list price` : ""}. Our plans sell at about <b>${Math.round((est.ref_ratio || 1) * 100)}%</b> of list price (${esc(est.ref_basis)}). Your plans now: ${plansL || "—"}.</p>
        ${est.suggest != null ? `<div class="acts" style="display:flex;flex-wrap:wrap;gap:8px;margin:6px 0"><button type="button" class="b b-line b-sm" data-use="${esc(est.low)}">Lowest ${esc(bdt(est.low))}</button><button type="button" class="b b-orange b-sm" data-use="${esc(est.suggest)}">Suggested ${esc(bdt(est.suggest))}</button><button type="button" class="b b-line b-sm" data-use="${esc(est.high)}">Full list ${esc(bdt(est.high))}</button></div>
        <p class="muted" style="margin:4px 0">${(est.months || []).map((m) => `${esc(m.months)} months at the suggested price (${esc(m.percent)}% off): <b>${esc(bdt(m.total))}</b>`).join(" · ")}</p>` : ""}`;
    };
    view._h.cprice = async (b) => {
      const c = byCus(b.dataset.id); if (!c) return;
      let est; try { est = await rpc("admin_custom_estimate", { p_id: c.id, p_rates: null }); } catch (e) { return toast(cerr(e), "err"); }
      const bk0 = Array.isArray(c.bulk) && c.bulk.length ? c.bulk : (Array.isArray(est.bulk) ? est.bulk : []);
      const html = `<p style="margin:0 0 8px"><b>${esc(c.req_no)}</b> · ${esc((c.brief || {}).brand || "")} · ${cItems(c)}</p>${c.note ? `<p class="muted" style="margin:0 0 8px">Customer note: “${esc(c.note)}”</p>` : ""}
        <div id="ce-body">${estHtml(est)}</div><div class="acts" style="margin:6px 0 10px"><button type="button" class="b b-line b-sm" id="ce-re">Recalculate</button></div>
        <div class="pr-three">${fld("cq-price", "Monthly price to send (৳) *", inp("cq-price", c.status === "quoted" ? c.monthly_price : (est.suggest == null ? "" : est.suggest), 'inputmode="numeric" maxlength="8"'))}${fld("cq-days", "Keep this price for … days", inp("cq-days", est.valid_days || 7, 'inputmode="numeric" maxlength="2"'))}</div>
        ${fld("cq-bk", "Multi-month discounts", bulkHtml(bk0), "The customer can pay for 1 month, or any of these. Discounts are taken off the monthly price.")}
        ${fld("cq-note", "Note to the customer (optional)", txt("cq-note", c.quote_note || "", 3, 600))}
        <label class="chk"><input type="checkbox" id="cq-save"> Remember the prices I typed above for next time</label>`;
      await dialog({ title: (c.status === "requested" ? "Price " : "Change price of ") + c.req_no, html, wide: true, ok: "Send price to customer",
        onOpen: (bg) => {
          bindBulk(bg);
          const rates = () => { const r = {}; bg.querySelectorAll("#ce-body [data-rate]").forEach((i) => { const n = num(i.value); if (n && Number.isInteger(n) && n > 0) r[i.dataset.rate] = n; }); return r; };
          bg.addEventListener("click", async (e) => {
            const u = e.target.closest("[data-use]"); if (u) { e.preventDefault(); bg.querySelector("#cq-price").value = u.dataset.use; return; }
            if (e.target.closest("#ce-re")) {
              e.preventDefault(); const keep = rates(), btn = e.target.closest("#ce-re"); btn.disabled = true;
              try { const e2 = await rpc("admin_custom_estimate", { p_id: c.id, p_rates: keep }); const body = bg.querySelector("#ce-body"); body.innerHTML = estHtml(e2); Object.keys(keep).forEach((k) => { const i = body.querySelector(`[data-rate="${k}"]`); if (i) i.value = keep[k]; }); if (e2.suggest != null && c.status !== "quoted") bg.querySelector("#cq-price").value = e2.suggest; }
              catch (er) { toast(cerr(er), "err"); } btn.disabled = false;
            }
          });
        },
        onSave: async (bg) => {
          const price = num(val(bg, "cq-price")), days = num(val(bg, "cq-days"));
          if (!Number.isInteger(price) || price < 1 || price > 99999999) throw new Error("Type the monthly price as a whole number (৳).");
          if (!Number.isInteger(days) || days < 1 || days > 60) throw new Error("Keep the price for 1 to 60 days.");
          const bulk = readBulk(bg);
          if (val(bg, "cq-save")) { const r = {}; bg.querySelectorAll("#ce-body [data-rate]").forEach((i) => { const n = num(i.value); if (n && Number.isInteger(n) && n > 0) r[i.dataset.rate] = n; }); if (Object.keys(r).length) must(await sb.from("site_settings").upsert({ key: "pr_custom", value: Object.assign({}, ccfg, { rates: Object.assign({}, ccfg.rates || {}, r) }), updated_at: new Date().toISOString() }, { onConflict: "key" })); }
          try { await rpc("admin_custom_quote", { p_id: c.id, p: { price, days, bulk, note: val(bg, "cq-note") } }); } catch (er) { throw new Error(cerr(er)); }
          toast("Price sent — the customer is notified", "ok");
        } }).then((ok) => ok && reload());
    };
    view._h.cdecl = async (b) => {
      const c = byCus(b.dataset.id); if (!c) return;
      await dialog({ title: "Decline " + c.req_no, html: `<p class="muted" style="margin:0 0 8px">The customer gets a polite message and can build a new plan. Say what to change (optional).</p>${fld("cd-n", "Note to the customer", txt("cd-n", "", 3, 600))}`, ok: "Decline",
        onSave: async (bg) => { try { await rpc("admin_custom_decline", { p_id: c.id, p_note: val(bg, "cd-n") }); } catch (er) { throw new Error(cerr(er)); } toast("Declined — the customer is notified", "ok"); } }).then((ok) => ok && reload());
    };
    view._h.crem = (b) => busy(b, async () => { const c = byCus(b.dataset.id); if (!(await modal({ title: "Remove this request?", body: c.req_no + " disappears from this list. The customer’s own page is not changed.", ok: "Remove" }))) return; await rpc("admin_custom_set", { p_id: c.id, p: { deleted: true } }); toast("Removed", "ok"); await reload(); });
    /* payments */
    view._h.pverify = (b) => busy(b, async () => { const q = pers.find((x) => x.id === b.dataset.id); if (!(await modal({ title: "Verify this payment?", body: `${bdt(q.price)} · TrxID ${q.trx_id || "—"}. The month starts now and the subscriber is notified.`, ok: "Verify" }))) return; await rpc("admin_sub_verify", { p_period: q.id, p_ok: true, p_note: null }); toast("Verified — subscription is active", "ok"); await reload(); });
    view._h.preject = (b) => { const q = pers.find((x) => x.id === b.dataset.id); dialog({ title: "Reject this payment", ok: "Reject", html: `<p class="muted">${esc(bdt(q.price))} · TrxID ${esc(q.trx_id || "—")}</p>${fld("rj-n", "Reason shown to the subscriber", txt("rj-n", "", 3, 300), "e.g. TrxID not found in bKash — please send it again")}`, onSave: async (bg) => { await rpc("admin_sub_verify", { p_period: q.id, p_ok: false, p_note: val(bg, "rj-n") || null }); } }).then((ok) => ok && (toast("Rejected — the subscriber is told", "ok"), reload())); };
    /* renewals */
    view._h.rcopy = (b) => { const s = bySub(b.dataset.id), q = pers.find((x) => x.id === b.dataset.q); copyText(waMsg(s, q)).then(() => toast("Reminder copied — paste it in WhatsApp", "ok")); };
    view._h.rpaid = (b) => busy(b, async () => { const s = bySub(b.dataset.id); if (!(await modal({ title: "Mark the next month as paid?", body: `${planName(s)} · ${(s.brief || {}).brand || s.user_email}. A new month of ${bdt(planBy[s.plan_id] ? planBy[s.plan_id].price : s.price)} starts right after the current one. Use this when they paid you outside the site.`, ok: "Mark paid" }))) return; await rpc("admin_sub_add_period", { p_sub: s.id, p: { paid: true, method: "manual" } }); toast("Renewed", "ok"); await reload(); });
    /* add a subscriber */
    view._h.sadd = () => {
      const act = plans.filter((p) => !p.deleted_at);
      if (!act.length) { toast("Create a plan first (Plans tab)", "err"); return; }
      const html = `<p class="muted">For people who paid you directly. They must already have an account on the site (same e-mail). The first month starts as paid and active.</p>
        ${fld("sa-e", "Their account e-mail *", inp("sa-e", "", 'type="email" inputmode="email"'))}
        <div class="pr-two">${fld("sa-pl", "Plan *", sel("sa-pl", act.map((p) => [p.key, p.name_en + " — " + bdt(p.price)]), act[0].key))}${fld("sa-st", "First month starts", inp("sa-st", today, 'type="date"'))}</div>
        <div class="pr-three">${fld("sa-n", "Contact name", inp("sa-n", "", 'maxlength="80"'))}${fld("sa-b", "Brand / company", inp("sa-b", "", 'maxlength="120"'))}${fld("sa-ph", "Phone", inp("sa-ph", "", 'maxlength="20" inputmode="tel" data-phone'))}</div>
        <div class="pr-three">${fld("sa-pr", "Price (৳)", inp("sa-pr", "", 'inputmode="decimal" placeholder="plan price"'), "Empty = plan price")}${fld("sa-d", "Days", inp("sa-d", "", 'inputmode="numeric" placeholder="plan days"'))}${fld("sa-m", "Paid by", sel("sa-m", [["bkash", "bKash"], ["nagad", "Nagad"], ["cash", "Cash / bank"], ["other", "Other"]], "bkash"))}</div>
        ${fld("sa-nt", "Internal note", txt("sa-nt", "", 2, 300))}`;
      dialog({ title: "Add a subscriber", html, ok: "Add & activate", onSave: async (bg) => {
        const email = val(bg, "sa-e").toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid e-mail.");
        const p = { email, plan: val(bg, "sa-pl"), start: val(bg, "sa-st"), name: val(bg, "sa-n"), brand: val(bg, "sa-b"), phone: val(bg, "sa-ph"), method: val(bg, "sa-m"), note: val(bg, "sa-nt") };
        const pr = num(val(bg, "sa-pr")), dy = num(val(bg, "sa-d")); if (Number.isNaN(pr) || Number.isNaN(dy)) throw new Error("Price and days must be numbers.");
        if (pr != null) p.price = String(pr); if (dy != null) p.days = String(dy);
        try { await rpc("admin_sub_create", { p }); } catch (e) { throw new Error(/user_not_found/.test(errMsg(e)) ? "No account with that e-mail yet. Ask them to sign up on the site first." : errMsg(e)); }
      } }).then((ok) => ok && (toast("Subscriber added — they are notified", "ok"), reload()));
    };
    /* manage one subscriber */
    view._h.sman = (b) => {
      const s = bySub(b.dataset.id), br = s.brief || {}; let closer = null;
      const perHtml = s._p.map((q) => { const its = (q.items || []).map((i) => { const sv = svcBy[i.svc] || {}, u = (used[q.id] || {})[i.svc] || 0; return `<span>${esc(sv.icon || "📣")} ${u}/${i.qty == null ? "∞" : i.qty} ${esc(sv.name_en || i.svc)}</span>`; }).join(" ");
        return `<div class="co-trow"><div class="ti"><h3>Month ${q.cycle}${Number(q.months) > 1 ? " · " + q.months + "-month pack" : ""} · ${esc(bdt(q.price))} ${pill(q.pay_status, PAY_L[q.pay_status] || q.pay_status)}</h3><div class="meta"><span>${esc(subDates(q))}</span>${q.coupon_code ? `<span>Coupon <b>${esc(q.coupon_code)}</b> − ${esc(bdt(q.discount))}</span>` : ""}${q.pay_method ? `<span>${esc(q.pay_method)}</span>` : ""}${q.trx_id ? `<span>TrxID <b class="co-trx">${esc(q.trx_id)}</b></span>` : ""}${q.sender_msisdn ? `<span>from ${esc(q.sender_msisdn)}</span>` : ""}</div><div class="meta pr-use-line">${its}</div>${q.admin_note ? `<p class="muted co-sub">${esc(q.admin_note)}</p>` : ""}</div>
          <div class="acts pr-sacts">${q.pay_status === "verified" ? "" : `<button type="button" class="b b-green b-sm" data-sx="ok" data-id="${esc(q.id)}">${q.pay_status === "pending" ? "Verify" : "Mark paid"}</button>`}${q.pay_status === "pending" ? `<button type="button" class="b b-line b-sm" data-sx="no" data-id="${esc(q.id)}">Reject</button>` : ""}<button type="button" class="b b-line b-sm" data-sx="edit" data-id="${esc(q.id)}">Edit month</button></div></div>`; }).join("");
      const html = `<p><b>${esc(br.brand || br.name || "")}</b> · ${esc(s.user_email || "")}${br.phone ? " · " + esc(br.phone) : ""}<br><span class="muted"><code>${esc(s.sub_no)}</code> · ${esc(planName(s))} · joined ${esc(fmtDT(s.created_at))}</span></p>
        <div class="co-trows">${perHtml || `<p class="muted">No months yet.</p>`}</div>
        <div class="acts pr-sacts"><button type="button" class="b b-line b-sm" data-sx="addpaid">➕ Add next month — paid</button><button type="button" class="b b-line b-sm" data-sx="addunpaid">➕ Add next month — unpaid</button></div>
        <div class="pr-two">${fld("sm-s", "Subscription status", sel("sm-s", Object.entries(SUB_L), s.status), "Paused or cancelled = they cannot book new items.")}${fld("sm-n", "Message / note", txt("sm-n", s.admin_note || "", 2, 400), "Shown to the subscriber")}</div>
        ${chk("sm-d", "Remove this subscription (goes to Trash)", !!s.deleted_at)}`;
      dialog({ title: "Manage subscription", html, wide: true, ok: "Save", cls: "mo",
        onOpen: (bg) => {
          closer = () => { const x = bg.querySelector("[data-x='0']"); if (x) x.click(); };
          bg.addEventListener("click", async (e) => {
            const x = e.target.closest("[data-sx]"); if (!x) return; e.preventDefault();
            const q = pers.find((z) => z.id === x.dataset.id), a = x.dataset.sx;
            const done = async (msg) => { toast(msg, "ok"); closer(); await reload(); };
            try {
              if (a === "ok") { if (await modal({ title: "Mark this month as paid?", body: `${bdt(q.price)}${q.trx_id ? " · TrxID " + q.trx_id : ""}. It starts now (or right after the current month) and the subscriber is notified.`, ok: "Confirm" })) { await rpc("admin_sub_verify", { p_period: q.id, p_ok: true, p_note: null }); await done("Paid — month started"); } }
              else if (a === "no") { if (await modal({ title: "Reject this payment?", body: "The subscriber is told to send the right details again.", ok: "Reject", danger: true })) { await rpc("admin_sub_verify", { p_period: q.id, p_ok: false, p_note: null }); await done("Rejected"); } }
              else if (a === "addpaid" || a === "addunpaid") { await rpc("admin_sub_add_period", { p_sub: s.id, p: { paid: a === "addpaid", method: "manual" } }); await done(a === "addpaid" ? "Next month added and paid" : "Next month added — waiting for payment"); }
              else if (a === "edit") { const bgp = bg; bgp.style.display = "none"; const ok = await periodForm(q); bgp.style.display = ""; if (ok) { toast("Month updated", "ok"); closer(); await reload(); } }
            } catch (er) { toast(errMsg(er), "err"); }
          });
        },
        onSave: async (bg) => {
          const p = { status: val(bg, "sm-s"), note: val(bg, "sm-n"), deleted: val(bg, "sm-d") };
          await rpc("admin_sub_set", { p_sub: s.id, p });
        } }).then((ok) => ok && reload());
    };
    const periodForm = (q) => {
      const live = svcs.filter((s) => !s.deleted_at || (q.items || []).some((i) => i.svc === s.key));
      const html = `<p class="muted">Changes only this month of this subscriber. Items already booked stay booked even if you lower a number.</p>
        <div class="pr-three">${fld("pe-p", "Price (৳)", inp("pe-p", q.price, 'inputmode="decimal"'))}${fld("pe-s", "Starts", inp("pe-s", q.start_day || "", 'type="date"'))}${fld("pe-e", "Ends", inp("pe-e", q.end_day || "", 'type="date"'))}</div>
        ${fld("pe-it", "Items this month", itemsHtml(q.items, live))}${fld("pe-n", "Note (internal)", txt("pe-n", q.admin_note || "", 2, 300))}`;
      return dialog({ title: "Edit month " + q.cycle, html, ok: "Save month", onOpen: (bg) => bindItems(bg, live), onSave: async (bg) => {
        const pr = num(val(bg, "pe-p")); if (pr == null || Number.isNaN(pr) || pr < 0) throw new Error("Enter the price as a number.");
        const p = { price: String(pr), items: readItems(bg), note: val(bg, "pe-n") }, s0 = val(bg, "pe-s"), e0 = val(bg, "pe-e");
        if (s0 || e0) { if (!s0 || !e0) throw new Error("Fill both dates or leave both empty."); if (e0 < s0) throw new Error("The end date is before the start date."); p.start = s0; p.end = e0; }
        await rpc("admin_sub_period_edit", { p_period: q.id, p });
      } });
    };
  }

  return { handles, render, refreshBadges, tabs, attention };
};
