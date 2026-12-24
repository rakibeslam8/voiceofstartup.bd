/* Voice of Startup Bangladesh — admin tools (loaded before admin.js; admin.js calls window.VOSB_ADMIN_TOOLS(context) once)
   Routes: today (what is waiting + weekly summary) · search · activity (change log) · team (editors) · backup · inbox (news inbox, owner + editors).
   Also the follow-up notes / reminder panel that the Customers and "Not submitted" lists use (crm).
   Security: this file is only a UI. Every read/write is checked by the database (is_admin(), is_editor() and the admin_* functions). */
window.VOSB_ADMIN_TOOLS = function (X) {
  "use strict";
  const { sb, esc, toast, modal, copyText, fmtDT, fmtN, $, $$, fetchAll } = X;
  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const bdt = (n) => "৳" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
  const ORIGIN = "https://www.voiceofstartup.bd";
  async function busy(b, fn) { if (b) b.disabled = true; try { await fn(); } catch (e) { toast(errMsg(e), "err"); } finally { if (b && b.isConnected) b.disabled = false; } }
  const handles = (h) => h === "today" || h === "search" || h.indexOf("search/") === 0 || h === "activity" || h === "team" || h === "backup" || h === "inbox" || h === "limits";
  const head = (title, extra) => `<div class="page-h"><h1>${esc(title)}</h1>${extra || ""}</div>`;
  const loading = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const dhaka = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);
  const lget = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lset = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };

  /* ================= CRM: status, next follow-up, notes, reminders ================= */
  const ST = { new: "New", contacted: "Contacted", follow_up: "Follow up", won: "Won", lost: "Lost" };
  const stCls = { new: "new", contacted: "confirmed", follow_up: "pending", won: "verified", lost: "cancelled" };
  const store = { recs: {}, notes: {}, loaded: false };
  async function crmLoad(force) {
    if (store.loaded && !force) return store;
    const [r, n] = await Promise.all([
      fetchAll(() => sb.from("admin_crm").select("*").order("subject_key")),
      fetchAll(() => sb.from("admin_crm_notes").select("id,subject_key,body,created_at,created_by").is("deleted_at", null).order("created_at", { ascending: false }).order("id"))]);
    store.recs = {}; store.notes = {};
    (must(r) || []).forEach((x) => (store.recs[x.subject_key] = x));
    (must(n) || []).forEach((x) => (store.notes[x.subject_key] = store.notes[x.subject_key] || []).push(x));
    store.loaded = true; return store;
  }
  const badge = (key) => { const r = store.recs[key]; const st = r ? r.status : "new"; const due = r && r.next_follow_up && r.next_follow_up <= dhaka() && !["won", "lost"].includes(st);
    return `<span data-crm-badge="${esc(key)}">${r && (st !== "new" || (store.notes[key] || []).length) ? `<span class="pill pr-${stCls[st]}">${ST[st]}</span>` : ""}${due ? ` <span class="pill pr-pending">Follow up due</span>` : ""}${(store.notes[key] || []).length ? ` <span class="muted-w" title="Notes">📝 ${(store.notes[key] || []).length}</span>` : ""}</span>`; };
  /* ctx: { kind: "due" | "draft" | "general", service, amount, ref, svcKey, brand } */
  function panel(key, name, phone, email, ctx) {
    const r = store.recs[key] || {}, notes = store.notes[key] || [];
    return `<div class="crm" data-ck="${esc(key)}" data-name="${esc(name || "")}" data-phone="${esc(phone || "")}" data-email="${esc(email || "")}" data-ctx="${esc(JSON.stringify(ctx || {}))}">
      <div class="crm-row">
        <label>Status <select class="sel" data-crm="status">${Object.keys(ST).map((s) => `<option value="${s}"${(r.status || "new") === s ? " selected" : ""}>${ST[s]}</option>`).join("")}</select></label>
        <label>Next follow-up <input class="inp" type="date" data-crm="date" value="${esc(r.next_follow_up || "")}"></label>
        <button type="button" class="b b-line b-sm" data-crm="remind">💬 Remind / contact</button>
        ${r.last_reminded_at ? `<span class="muted crm-rem">Last reminded ${esc(fmtDT(r.last_reminded_at))}</span>` : ""}
      </div>
      <div class="crm-notes">${notes.length ? notes.map((x) => `<div class="crm-note"><span>${esc(x.body)}</span><small>${esc(fmtDT(x.created_at))}${x.created_by ? " · " + esc(String(x.created_by).split("@")[0]) : ""}</small><button type="button" class="crm-x" data-crm="delnote" data-id="${esc(x.id)}" title="Remove this note" aria-label="Remove note">✕</button></div>`).join("") : `<p class="muted crm-none">No notes yet.</p>`}</div>
      <div class="crm-add"><input class="inp" type="text" maxlength="1000" data-crm="newnote" placeholder="Add a note — e.g. called, will pay on Friday" aria-label="New note"><button type="button" class="b b-orange b-sm" data-crm="addnote">Add note</button></div></div>`;
  }
  const refreshPanel = (el) => {
    const key = el.dataset.ck, ctx = JSON.parse(el.dataset.ctx || "{}");
    const t = document.createElement("div"); t.innerHTML = panel(key, el.dataset.name, el.dataset.phone, el.dataset.email, ctx);
    el.replaceWith(t.firstElementChild);
    $$(`[data-crm-badge="${CSS.escape(key)}"]`).forEach((b) => { const s = document.createElement("div"); s.innerHTML = badge(key); b.replaceWith(s.firstElementChild); });
  };
  const waNum = (p) => { let d = String(p || "").replace(/\D/g, ""); if (/^01\d{9}$/.test(d)) d = "88" + d; return d; };
  function messages(ctx, name) {
    const nm = (name || "").trim() || "there", nmb = (name || "").trim() || "জনাব/জনাবা";
    if (ctx.kind === "due") return {
      en: `Hello ${nm}, this is Voice of Startup Bangladesh. Your order ${ctx.ref || ""} (${ctx.service || "PR service"}) of ${bdt(ctx.amount)} is still waiting for payment. You can pay any time from “My orders”: ${ORIGIN}/pr#orders . If you need any help, just reply to this message. Thank you!`,
      bn: `আস্সালামু আলাইকুম ${nmb}, আমি Voice of Startup Bangladesh থেকে বলছি। আপনার অর্ডার ${ctx.ref || ""} (${ctx.service || "PR সেবা"}) এর ${bdt(ctx.amount)} পেমেন্ট এখনও বাকি আছে। “আমার অর্ডার” থেকে যেকোনো সময় পেমেন্ট করতে পারবেন: ${ORIGIN}/pr#orders । কোনো সাহায্য লাগলে এই মেসেজে রিপ্লাই দিন। ধন্যবাদ!` };
    if (ctx.kind === "draft") return {
      en: `Hello ${nm}, this is Voice of Startup Bangladesh. We noticed you started an order for “${ctx.service || "a PR service"}”${ctx.brand ? " (" + ctx.brand + ")" : ""} but did not finish. Would you like any help? You can continue here: ${ORIGIN}/pr${ctx.svcKey ? "#order/" + encodeURIComponent(ctx.svcKey) : ""} . Thank you!`,
      bn: `আস্সালামু আলাইকুম ${nmb}, আমি Voice of Startup Bangladesh থেকে বলছি। আপনি “${ctx.service || "PR সেবা"}”${ctx.brand ? " (" + ctx.brand + ")" : ""} এর অর্ডার শুরু করেছিলেন কিন্তু শেষ করেননি। কোনো সাহায্য লাগলে জানাবেন। এখান থেকে চালিয়ে যেতে পারেন: ${ORIGIN}/pr${ctx.svcKey ? "#order/" + encodeURIComponent(ctx.svcKey) : ""} । ধন্যবাদ!` };
    return {
      en: `Hello ${nm}, this is Voice of Startup Bangladesh. Thank you for working with us. Is there anything else we can help you promote? Just reply to this message. Thank you!`,
      bn: `আস্সালামু আলাইকুম ${nmb}, আমি Voice of Startup Bangladesh থেকে বলছি। আমাদের সাথে থাকার জন্য ধন্যবাদ। আর কিছু প্রচার করতে চাইলে এই মেসেজে জানান। ধন্যবাদ!` };
  }
  function remindDialog(el) {
    const key = el.dataset.ck, name = el.dataset.name, phone = el.dataset.phone, email = el.dataset.email, ctx = JSON.parse(el.dataset.ctx || "{}");
    const M = messages(ctx, name);
    const bg = document.createElement("div"); bg.className = "modal-bg";
    bg.innerHTML = `<div class="modal wide" role="dialog" aria-modal="true" aria-label="Send a reminder"><h2>Remind / contact ${esc(name || "this person")}</h2>
      <p class="muted">Pick a language, edit the message if you like, then send it from your own WhatsApp or e-mail. Nothing is sent automatically.</p>
      <div class="fld"><label for="rm-l">Language</label><select class="sel" id="rm-l"><option value="bn">বাংলা</option><option value="en">English</option></select></div>
      <div class="fld"><label for="rm-t">Message</label><textarea class="txt" id="rm-t" rows="7" maxlength="1500">${esc(M.bn)}</textarea></div>
      <div class="acts"><button type="button" class="b b-line" data-x="0">Close</button>
        <button type="button" class="b b-line" data-r="copy">Copy message</button>
        ${email ? `<button type="button" class="b b-line" data-r="mail">✉ E-mail</button>` : ""}
        ${phone ? `<button type="button" class="b b-green" data-r="wa">WhatsApp</button>` : ""}</div>
      ${!phone && !email ? `<p class="muted">No phone or e-mail on record for this person — copy the message and send it another way.</p>` : ""}</div>`;
    const close = () => { bg.remove(); document.removeEventListener("keydown", onKey); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey); document.body.appendChild(bg);
    const ta = $("#rm-t", bg);
    $("#rm-l", bg).addEventListener("change", (e) => { ta.value = M[e.target.value]; });
    const mark = async () => {
      try { const cur = store.recs[key]; must(await sb.rpc("admin_crm_set", { p_key: key, p: { reminded: true, name: name || null, status: !cur || cur.status === "new" ? "contacted" : cur.status } })); await crmLoad(true); const live = document.querySelector(`.crm[data-ck="${CSS.escape(key)}"]`); if (live) refreshPanel(live); } catch (e) { toast(errMsg(e), "err"); }
    };
    bg.addEventListener("click", async (e) => {
      if (e.target === bg || e.target.closest("[data-x='0']")) return close();
      const b = e.target.closest("[data-r]"); if (!b) return;
      const msg = ta.value.trim(); if (!msg) return;
      if (b.dataset.r === "copy") { await copyText(msg); toast("Message copied", "ok"); }
      else if (b.dataset.r === "wa") window.open(`https://wa.me/${waNum(phone)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
      else if (b.dataset.r === "mail") { const a = document.createElement("a"); a.href = `mailto:${email}?subject=${encodeURIComponent("Voice of Startup Bangladesh")}&body=${encodeURIComponent(msg)}`; document.body.appendChild(a); a.click(); a.remove(); }
      await mark();
    });
  }
  /* one delegated listener per view: status, date, notes, remind */
  function bindCrm(view) {
    if (view._crmBound) return; view._crmBound = true;
    view.addEventListener("change", (e) => {
      const t = e.target.closest("[data-crm]"), el = e.target.closest(".crm"); if (!t || !el) return;
      if (t.dataset.crm !== "status" && t.dataset.crm !== "date") return;
      const key = el.dataset.ck, p = { name: el.dataset.name || null };
      if (t.dataset.crm === "status") p.status = t.value; else p.next_follow_up = t.value || "";
      busy(t, async () => { must(await sb.rpc("admin_crm_set", { p_key: key, p })); await crmLoad(true); const live = view.querySelector(`.crm[data-ck="${CSS.escape(key)}"]`); if (live) refreshPanel(live); toast("Saved", "ok"); });
    });
    view.addEventListener("click", (e) => {
      const t = e.target.closest("[data-crm]"), el = e.target.closest(".crm"); if (!t || !el) return;
      const a = t.dataset.crm, key = el.dataset.ck;
      if (a === "remind") { e.preventDefault(); remindDialog(el); }
      else if (a === "addnote") { e.preventDefault(); const i = $("[data-crm=newnote]", el), v = (i.value || "").trim(); if (!v) { i.focus(); return; }
        busy(t, async () => { must(await sb.rpc("admin_crm_note_add", { p_key: key, p_body: v })); await crmLoad(true); const live = view.querySelector(`.crm[data-ck="${CSS.escape(key)}"]`); if (live) refreshPanel(live); toast("Note added", "ok"); }); }
      else if (a === "delnote") { e.preventDefault(); busy(t, async () => { must(await sb.rpc("admin_crm_note_del", { p_id: t.dataset.id })); await crmLoad(true); const live = view.querySelector(`.crm[data-ck="${CSS.escape(key)}"]`); if (live) refreshPanel(live); }); }
    });
    view.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches && e.target.matches("[data-crm=newnote]")) { e.preventDefault(); const b = e.target.closest(".crm").querySelector("[data-crm=addnote]"); if (b) b.click(); } });
  }

  /* ================= FREE-PLAN USAGE METER =================
     Free Supabase plan: 500 MB database, 1 GB file storage, 50,000 monthly users. Nothing here is paid for or changed automatically — it only tells the owner,
     in plain words, how full things are and what the right thing to do is. If the plan changes later, change the three numbers below. */
  /* Plan limits (checked 15 Dec 2026 on supabase.com/pricing). The owner picks the current plan on the Plan & limits page; it is saved in site_settings (key supabase_plan). */
  const MB = 1048576, GB = 1024 * MB;
  const PLANS = { free: { name: "Free", db: 500 * MB, store: 1 * GB, users: 50000 }, pro: { name: "Pro", db: 8 * GB, store: 100 * GB, users: 100000 }, team: { name: "Team", db: 8 * GB, store: 100 * GB, users: 100000 } };
  let PLAN = "free";
  /* Numbers copied by the owner from the Supabase Usage page (egress / cached egress / function calls / logs). Supabase gives no way to read these from inside the site without a powerful account key,
     so the owner types them in (saved in site_settings, key supabase_usage_manual, admin-only by the existing RLS). */
  const UMKEY = "supabase_usage_manual";
  let UM = null, LASTU = null;
  async function loadPlan() { try { const r = await sb.from("site_settings").select("key,value").in("key", ["supabase_plan", UMKEY]); const rows = (r && r.data) || []; rows.forEach((x) => { if (x.key === "supabase_plan" && typeof x.value === "string" && PLANS[x.value]) PLAN = x.value; if (x.key === UMKEY && x.value && typeof x.value === "object") UM = x.value; }); } catch (e) { /* keep the last known values */ } return PLAN; }
  const mb = (n) => { n = Number(n) || 0; return n >= 1073741824 ? (n / 1073741824).toFixed(2) + " GB" : (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB"; };

  /* Traffic bars. Free limits checked 16 Dec 2026 on the owner's Supabase Usage page (egress 5 GB, cached egress 5 GB, edge function calls 500,000, log ingestion 1 GB per billing month).
     Pro limits read from the owner's Supabase upgrade screen on 23 Dec 2026 (250 GB egress, 250 GB cached egress) and the Pro price list (2 million function calls). Log ingestion on Pro was not checked, so its bar is hidden there (null).
     The Free numbers stay here and in the saved readings: choosing Free again in the plan box brings the Free bars straight back. */
  const TRAFFIC_LIM = { free: { egress: 5, cached: 5, edge: 500000, logs: 1 }, pro: { egress: 250, cached: 250, edge: 2000000, logs: null }, team: { egress: 250, cached: 250, edge: 2000000, logs: null } };
  const TRAFFIC = [["egress", "Egress (data sent out)", "GB"], ["cached", "Cached egress (sent from cache)", "GB"], ["edge", "Edge function calls", ""], ["logs", "Log ingestion", "GB"]];
  function trafficBlock(paid, bar, lvl) {
    const out = { html: "", worst: 0, tips: [] };
    const num = (v) => (isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);
    const fm = (v, unit) => (unit ? Number(v).toFixed(v >= 100 ? 0 : 2) + " " + unit : fmtN(Math.round(v)));
    let body = "";
    const LIMS = TRAFFIC_LIM[PLAN] || TRAFFIC_LIM.free, pname = (PLANS[PLAN] || PLANS.free).name;
    if (!UM) body = `<p class="muted" style="margin:6px 0">No traffic numbers saved yet. Open Supabase → your organization → Usage, then press the button below and copy the numbers in.</p>`;
    else {
      const nowMs = Date.now(), savedMs = UM.saved_at ? new Date(UM.saved_at).getTime() : null;
      const age = savedMs ? Math.floor((nowMs - savedMs) / 864e5) : null;
      const endMs = /^\d{4}-\d{2}-\d{2}$/.test(String(UM.cycle_end || "")) ? Date.parse(UM.cycle_end + "T23:59:00+06:00") : null;
      const daysLeft = endMs ? Math.max(0, Math.ceil((endMs - nowMs) / 864e5)) : null;
      const elapsed = endMs ? Math.min(30, Math.max(1, 30 - daysLeft)) : null;
      const newMonth = endMs !== null && nowMs > endMs;
      const sinceDays = savedMs ? Math.max(0, (nowMs - savedMs) / 864e5) : 0;
      const pv = UM.prev && UM.prev.saved_at ? UM.prev : null;
      const gapDays = pv && savedMs ? (savedMs - new Date(pv.saved_at).getTime()) / 864e5 : 0;
      const startMs = endMs ? endMs - 30 * 864e5 : null;
      /* Daily pace of one number: from the last two real readings, else the pace noted from Supabase's daily chart, else this month's average. */
      const rateOf = (k) => {
        const v = num(UM[k]); if (v === null) return null;
        if (pv && gapDays >= 0.25 && num(pv[k]) !== null && v >= Number(pv[k])) return { r: (v - Number(pv[k])) / gapDays, how: "your last two readings" };
        const h = UM.rates ? num(UM.rates[k]) : null; if (h !== null && h >= 0) return { r: h, how: "the daily chart on the Supabase Usage page" };
        const base = startMs && savedMs ? Math.max(1, (savedMs - startMs) / 864e5) : elapsed || 1;
        return { r: v / base, how: "this month's average pace" };
      };
      const tag = "monthly" + (UM.cycle_end ? ", resets " + esc(UM.cycle_end.slice(5).replace("-", "/")) : "");
      const guess = sinceDays >= 0.1;
      let rateNote = "";
      if (newMonth) body += `<p class="muted" style="margin:6px 0">A new Supabase month has started (the old one ended ${esc(UM.cycle_end)}). Press the button below and copy the new numbers from the Usage page.</p>`;
      else TRAFFIC.forEach(([k, label, unit]) => {
        const lim = LIMS[k]; if (lim === null || lim === undefined) return;
        const real = num(UM[k]); if (real === null) return;
        const rt = rateOf(k), v = real + (rt && guess ? rt.r * sinceDays : 0);
        const pc = v / lim; out.worst = Math.max(out.worst, pc);
        if (k === "egress" && rt) rateNote = ` Egress is growing about ${fm(rt.r, unit)} a day (pace from ${rt.how}).`;
        body += bar(label, (guess ? "≈ " : "") + fm(v, unit), fm(lim, unit), pc, tag);
        if (pc >= 1) out.tips.push(`${label}: ${guess ? "about " : ""}${fm(v, unit)} is above the ${pname} plan limit of ${fm(lim, unit)}.${k === "egress" || k === "cached" ? " Supabase may restrict the project unless usage drops or the plan changes — see the plan guide. I can look for what is using it." : ""}`);
        if ((k === "egress" || k === "cached") && elapsed && pc < 1) { const proj = (v / elapsed) * 30; if (proj > lim) out.tips.push(`${label}: at this speed about ${fm(proj, unit)} will be used by the end of the month (limit ${fm(lim, unit)}).`); }
      });
      if (paid && LIMS.logs === null) body += `<p class="muted" style="margin:6px 0 0;font-size:.84rem">Log ingestion is not shown on the ${esc(pname)} plan (its limit was not checked here). Look at it on the Supabase Usage page if you want.</p>`;
      const stale = age !== null && age > 3;
      body += `<p class="muted" style="margin:4px 0 0;font-size:.84rem;line-height:1.5;background:rgba(0,0,0,.04);border-radius:10px;padding:9px 11px">Real numbers last copied from the Supabase Usage page ${age === null ? "" : age === 0 ? "today" : age + " day(s) ago"}${daysLeft !== null && !newMonth ? ` · this month ends ${esc(UM.cycle_end)} (${daysLeft} day(s) left)` : ""}.${guess && !newMonth ? ` The “≈” bars are an <b>estimate</b>: the last real number plus the daily pace since then.${esc(rateNote)} Press “Update the numbers” any time to put in the real ones.` : ""}${stale ? ` <b>These real numbers are ${age} days old, so the estimate may be far off — please update them.</b>` : ""}</p>`;
      if (stale) out.worst = Math.max(out.worst, 0.7);
    }
    const v = (k) => (UM && num(UM[k]) !== null ? esc(UM[k]) : "");
    out.html = `<div style="margin:14px 0 0;padding-top:10px;border-top:1px solid rgba(0,0,0,.08)"><b style="font-size:1.02rem">Website traffic and activity</b><div class="muted" style="font-size:.84rem;margin-top:2px">From the Supabase Usage page, estimated between your updates</div>${body}
      <p style="margin:8px 0 0"><button type="button" class="b b-line b-sm" data-um-toggle="1">Update the numbers</button></p>
      <div id="um-form" hidden style="margin-top:8px"><p class="muted" style="margin:0 0 8px;font-size:.85rem">Supabase → your organization → Usage. Type the “used” number of each line. GB for egress and logs, a plain number for function calls.</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px">
          <label class="fld">Egress (GB)<input class="inp" id="um-egress" inputmode="decimal" maxlength="9" value="${v("egress")}"></label>
          <label class="fld">Cached egress (GB)<input class="inp" id="um-cached" inputmode="decimal" maxlength="9" value="${v("cached")}"></label>
          <label class="fld">Edge function calls<input class="inp" id="um-edge" inputmode="numeric" maxlength="9" value="${v("edge")}"></label>
          <label class="fld">Log ingestion (GB)<input class="inp" id="um-logs" inputmode="decimal" maxlength="9" value="${v("logs")}"></label>
          <label class="fld">This month ends<input class="inp" id="um-end" type="date" value="${UM && /^\d{4}-\d{2}-\d{2}$/.test(String(UM.cycle_end || "")) ? esc(UM.cycle_end) : ""}"></label></div>
        <p style="margin:8px 0 0"><button type="button" class="b b-orange b-sm" data-um-save="1">Save the numbers</button></p></div></div>`;
    return out;
  }
  if (!window.__vosbUmBound) {
    window.__vosbUmBound = true;
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-um-toggle]"); if (t) { const f = document.getElementById("um-form"); if (f) f.hidden = !f.hidden; return; }
      const sv = e.target.closest("[data-um-save]"); if (!sv) return;
      const rd = (id, max) => { const el = document.getElementById(id); const x = el ? parseFloat(String(el.value).replace(",", ".")) : NaN; return isFinite(x) && x >= 0 && x <= max ? x : null; };
      const endEl = document.getElementById("um-end"), end = endEl ? String(endEl.value) : "";
      const val = { egress: rd("um-egress", 100000), cached: rd("um-cached", 100000), edge: rd("um-edge", 1e9), logs: rd("um-logs", 100000), cycle_end: /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : null, saved_at: new Date().toISOString() };
      if (UM && UM.cycle_end && UM.cycle_end === val.cycle_end) {
        const was = UM.saved_at ? new Date(UM.saved_at).getTime() : 0;
        if (was && Date.now() - was >= 6 * 36e5) val.prev = { egress: UM.egress, cached: UM.cached, edge: UM.edge, logs: UM.logs, saved_at: UM.saved_at };
        else if (UM.prev) val.prev = UM.prev;
        if (UM.rates) val.rates = UM.rates;
      }
      if (val.egress === null || val.cached === null || val.edge === null || val.logs === null || !val.cycle_end) { toast("Fill in all five boxes with numbers (and the date the month ends)", "err"); return; }
      busy(sv, async () => { must(await sb.from("site_settings").upsert({ key: UMKEY, value: val, updated_at: new Date().toISOString() }, { onConflict: "key" })); UM = val; const old = document.getElementById("usage-card"); if (old && LASTU) old.outerHTML = usageCard(LASTU); toast("Saved ✓", "ok"); });
    });
  }
  function usageCard(u) {
    if (!u) return "";
    const LIM = PLANS[PLAN] || PLANS.free, paid = PLAN !== "free";
    const dbp = u.db_bytes / LIM.db, stp = u.storage_bytes / LIM.store, usp = u.users / LIM.users;
    const lvl = (p) => (p >= 0.9 ? "bad" : p >= 0.7 ? "warn" : "ok");
    const col = { ok: "#2e7d4f", warn: "#d98a00", bad: "#c0392b" };
    const bar = (label, used, lim, p, tag) => `<div style="margin:16px 0"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><b style="font-size:.98rem;line-height:1.3">${esc(label)}</b><b style="font-size:1rem;white-space:nowrap">${Math.min(9999, Math.round(p * 100))}%</b></div><div style="height:12px;border-radius:7px;background:rgba(0,0,0,.09);overflow:hidden;margin:7px 0 6px"><div style="height:100%;width:${Math.max(2, Math.min(100, p * 100))}%;background:${col[lvl(p)]}"></div></div><div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:2px 12px;font-size:.84rem;line-height:1.4"><span style="white-space:nowrap">${esc(used)} of ${esc(lim)}</span>${tag ? `<span class="muted">${esc(tag)}</span>` : ""}</div></div>`;
    const tips = [];
    if (dbp >= 0.7) {
      const big = (u.top_tables || [])[0];
      if (u.cron_log_bytes > u.db_bytes * 0.2) tips.push(`The background-job log takes ${mb(u.cron_log_bytes)} (${fmtN(u.cron_log_rows)} rows) and grows every minute. Right thing to do: ask me to apply the log cleanup (update-82) — it keeps only the last 3 days.`);
      if (big && big.name !== "posts") tips.push(`The biggest table is “${big.name}” (${mb(big.bytes)}). Old visit records are the usual cause — ask me to add an automatic tidy for it.`);
      if (u.trash_rows > 200) tips.push(`The Trash holds ${fmtN(u.trash_rows)} deleted items. Use Delete forever on the ones you are sure about.`);
      tips.push(dbp >= 0.9 ? (paid ? "The database is almost full. Clean up with the tips above, or pay for extra space — prices are in the Free plan guide." : "The database is almost full. If it fills up, saving and new sign-ups can stop working. After the tips above, the next step is the Pro plan — see the prices and steps in the Free plan guide. That is your decision; I will not change any plan without your OK.") : "The database is getting full. Do the tips above soon, so it never reaches the limit.");
    }
    if (stp >= 0.7) tips.push(stp >= 0.9 ? `File storage is almost full (${mb(u.storage_bytes)}). Right thing to do: delete unused logos, covers and documents, and use smaller images. If that is not enough, ${paid ? "pay for extra space (prices are in the Free plan guide)" : "the Pro plan is the next step (prices and steps are in the Free plan guide)"} — your decision.` : `File storage is getting full (${mb(u.storage_bytes)}). Delete unused images and keep new ones small.`);
    if (usp >= 0.7) tips.push(`Accounts are near the free monthly-users limit (${fmtN(u.users)} of ${fmtN(LIM.users)}). ${paid ? "Check the Free plan guide for the extra-user price." : "The Pro plan raises this to 100,000 — see the Free plan guide for price and steps."} Your decision.`);
    const tr = trafficBlock(paid, bar, lvl);
    const worst = Math.max(dbp, stp, usp, tr.worst), cls = lvl(worst);
    LASTU = u;
    tips.push(...tr.tips);
    return `<div id="usage-card" class="card" style="margin:14px 0${cls === "ok" ? "" : ";border-left:4px solid " + col[cls]}"><h2 style="margin:0 0 8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px">${esc(LIM.name)} plan usage <span class="pill ${cls === "ok" ? "live" : cls === "bad" ? "p-rejected" : "pay-pending"}">${cls === "ok" ? "all fine" : cls === "bad" ? "act now" : "getting full"}</span></h2>
      ${bar("Database", mb(u.db_bytes), mb(LIM.db), dbp, "total size now")}${bar("File storage", mb(u.storage_bytes), mb(LIM.store), stp, "total size now")}${bar("Accounts", fmtN(u.users), fmtN(LIM.users), usp, "monthly users limit · we count all accounts")}${tr.html}
      ${tips.length ? `<ul style="margin:10px 0 0 18px;font-size:.88rem;line-height:1.5">${tips.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="muted" style="margin:6px 0 0">Plenty of room. These bars warn you before any limit is hit. The traffic bars use the numbers you copy from the Supabase Usage page, so update them now and then.</p>`}
      <p style="margin:10px 0 0"><a href="#/limits"><b>What to do when a limit is full, and the upgrade prices →</b></a></p></div>`;
  }

  /* ================= FREE PLAN GUIDE (what to do when a limit is full) ================= */
  async function viewLimits(view) {
    view.innerHTML = head("Free plan guide") + loading();
    let u = null; try { await loadPlan(); u = must(await sb.rpc("admin_usage_status")); } catch (e) { /* guide still works without live numbers */ }
    if (!view.isConnected) return;
    const li = (arr) => `<ul style="margin:6px 0 0 18px">${arr.map((x) => `<li>${x}</li>`).join("")}</ul>`;
    const sec = (title, body) => `<div class="card" style="margin:12px 0"><h2 style="margin:0 0 6px">${title}</h2>${body}</div>`;
    const SB = "https://supabase.com/dashboard/project/hpanuojuazdqolgkafqg";
    const msg = "Free plan check: please look at my usage and tell me what to clean up first. (Paste what the Today page says.)";
    /* Section 7: paid packages. Prices are Supabase's published prices (USD) checked on 15 Dec 2026 — nothing here buys anything. */
    const upgradeHtml = () => {
      const pk = (n, price, inc, who, key) => `<div style="margin:8px 0;padding:10px;border:${PLAN === key ? "2px solid #2e7d4f;background:rgba(46,125,79,.07)" : "1px solid var(--line)"};border-radius:8px">${PLAN === key ? `<div style="font-size:.8rem;font-weight:700;color:#2e7d4f;margin-bottom:4px">▶ YOU ARE HERE (Supabase)</div>` : ""}<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${n}</b><b>${price}</b></div><div style="margin-top:4px">${inc}</div><div class="muted" style="margin-top:4px">${who}</div></div>`;
      const row = (a, b, c, d) => `<tr><td><b>${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td></tr>`;
      return `<p>This is information only. <b>Nothing is bought or switched on by this site.</b> Only you can upgrade, from your own Supabase account. Prices are in US dollars (USD) and were checked on <b>15 Dec 2026</b> — Supabase can change them, so look at <a href="https://supabase.com/pricing" target="_blank" rel="noopener noreferrer">supabase.com/pricing</a> once more right before you pay.</p>
      <div style="margin:10px 0;padding:10px;border:2px solid #2e7d4f;border-radius:8px;background:rgba(46,125,79,.07)"><b>▶ Where you are now</b><ul style="margin:6px 0 0 18px"><li><b>Front-end (the website pages):</b> GitHub Pages — <b>Free</b>. About 85 MB of the 1 GB limit. GitHub has no paid package for this, so nothing to buy here.</li><li><b>Backend (database, sign-in, files, functions):</b> Supabase — <b>${esc((PLANS[PLAN] || PLANS.free).name)}</b> plan (set in the box at the end). This is the only part you may need to upgrade.</li></ul></div>
      <h3 style="margin:14px 0 6px">A. The Supabase packages, one by one</h3>
      ${pk("Free", "$0", "500 MB database · 1 GB files · 50,000 monthly users · 5 GB traffic · 500,000 function calls · no backups · a project with no activity for 1 week can be paused · community help only", "Fine while the meter above is green.", "free")}
      ${pk("Pro", "from $25 a month", "8 GB database space · 100 GB files · 100,000 monthly users · 250 GB traffic · 2 million function calls · 7 days of backups · never paused · e-mail support · $10 a month of compute credit included", "<b>The next step for this site.</b> Choose it when any bar above turns red (90%).", "pro")}
      ${pk("Team", "from $599 a month", "Same included amounts as Pro, plus 14 days of backups, priority e-mail support and a service-level promise", "Only for a larger company with a team. Not needed now.", "team")}
      ${pk("Enterprise", "custom price (ask Supabase)", "24×7 support and custom terms", "Not needed now.")}
      <h3 style="margin:14px 0 6px">B. Which problem each package solves</h3>
      <div class="tw"><table class="t"><thead><tr><th>When this is full</th><th>Free limit</th><th>Pro gives</th><th>If you pass Pro</th></tr></thead><tbody>
        ${row("Database", "500 MB", "8 GB", "$0.125 for each extra GB a month")}
        ${row("File storage", "1 GB", "100 GB", "$0.0213 for each extra GB a month")}
        ${row("Monthly users", "50,000", "100,000", "$0.00325 for each extra user")}
        ${row("Traffic (Supabase)", "5 GB", "250 GB", "$0.09 for each extra GB")}
        ${row("Function calls", "500,000", "2 million", "$2 for each extra million")}
        ${row("Backups", "none", "7 days", "—")}
      </tbody></table></div>
      <p class="muted" style="font-size:.85rem">“Extra” prices apply only if you turn the spend cap off (see step 4 below). Extra projects cost from $10 a month each — you do not need one.</p>
      <h3 style="margin:14px 0 6px">C. Steps to upgrade to Pro</h3>${li([
        "Decide first. Do the free clean-up in sections 1–2 above, and make a <a href=\"#/backup\">Backup</a>.",
        "Have a <b>credit card</b> ready. Supabase says it accepts credit cards only (Visa, Mastercard, American Express, JCB, China UnionPay, Cartes Bancaires). Invoices are in USD, so the card must allow international USD payments — your bank turns the dollars into Taka at its own rate. Ask your bank if you are not sure.",
        "Open the <a href=\"https://supabase.com/dashboard\" target=\"_blank\" rel=\"noopener noreferrer\">Supabase dashboard</a> and sign in with the same account that owns this project.",
        "Open your <b>organization’s Billing page</b>. In the section <b>Subscription Plan</b>, press <b>Change subscription plan</b>.",
        "Choose <b>Pro</b>. Supabase shows the costs before you confirm. Follow the prompts and enter the card.",
        "Upgrades take effect at once. Nothing on the site needs to change — the limits grow by themselves.",
        "Come back here, open the box <b>“Which plan are you on?”</b> below and choose Pro, so the meter shows the new, bigger limits."])}
      <h3 style="margin:14px 0 6px">D. How the money works</h3>${li([
        "The plan fee is charged at the <b>start of each monthly billing period</b>. Extra usage (if any) is charged afterwards, at the end.",
        "<b>Spend cap:</b> on Pro it is <b>ON by default</b>. That means you will not be charged more than the plan fee for usage; if you pass a limit, Supabase warns you and may restrict the project until the next billing month (for example read-only mode). Turn the cap off only if you accept paying the extra prices in table B to keep running. You can change it on the organization Billing page.",
        "The $10 monthly compute credit pays for one small (Micro) server. If this project runs a bigger server, that part costs extra. I cannot see your future bill, so look at the cost shown on the screen in step C before you confirm.",
        "If an invoice is not paid, Supabase moves the organization back to Free."])}
      <h3 style="margin:14px 0 6px">E. Going back to Free</h3>${li([
        "Organization Billing page → <b>Change subscription plan</b> → choose <b>Free</b>. It is self-service and immediate.",
        "Unused prepaid time is credited, extra usage already used is still charged, and Supabase does not refund to the card. The screen shows what the downgrade means before you confirm."])}
      <h3 style="margin:14px 0 6px">F. The website host (GitHub Pages)</h3>
      <p>GitHub Pages is free and has no paid package that raises its limits: the site should stay under 1 GB (it is about 85 MB now) and about 100 GB of traffic a month (a soft limit). If traffic ever gets near that, the answer is a move to Cloudflare Pages (free, unlimited traffic; see section 4 for the one catch), not a payment to GitHub.</p>
      <h3 style="margin:14px 0 6px">G. My advice</h3>
      <p>Stay on Free while all three bars are green. Plan to move to <b>Pro ($25 a month)</b> when the first bar reaches about 80–90% — it also adds 7 days of backups and removes the “paused after a week without activity” rule. Team and Enterprise are not needed. Tell me when you decide and I will update the meter limits and this page.</p>
      <div style="margin-top:12px;padding:10px;border:1px solid var(--line);border-radius:8px"><b>Which plan are you on?</b> <span class="muted">(only changes the numbers shown on this site; it does not change your Supabase plan)</span><br>
        <select id="lm-plan" style="margin-top:6px"><option value="free">Free</option><option value="pro">Pro</option><option value="team">Team</option></select>
        <button type="button" class="b b-sm" id="lm-plan-save">Save</button></div>`;
    };
    view.innerHTML = head("Free plan guide") + `
      <div class="msg info"><b>Your site runs on free plans.</b> This page says, in plain words, what each limit is, what happens when it is full, and the right thing to do. Nothing here is paid for or switched on automatically. Any change that costs money is always your decision.</div>
      ${u ? usageCard(u) : `<div class="card"><p class="muted">Live numbers are not available right now (open Today to try again).</p></div>`}
      ${sec("1. Database — 500 MB free", `<p>Everything the site stores: articles, companies, votes, visits, comments, logs.</p>
        <p><b>If it fills up:</b> saving new things can stop working (the database may become read-only) until space is freed.</p>
        <p><b>The right thing to do, in this order:</b></p>${li([
          "Open <a href=\"#/trash\">Trash</a> and press <b>Delete forever</b> on old items you are sure about (Trash keeps deleted articles, ads and reviews, so it slowly grows).",
          "The background-job log is now tidied automatically every night (only 3 days are kept). You do not need to do anything for that.",
          "Old visit records (the “site_visits” table) are the next biggest thing. Ask me to add an automatic tidy that keeps the totals but removes very old single visits — free, and I can do it in one step.",
          "If it is still full after that, the only way to keep growing is a bigger (paid) Supabase plan. That is your decision; compare the price on supabase.com/pricing first."])}`)}
      ${sec("2. File storage — 1 GB free", `<p>Logos, covers, article images and company documents.</p>
        <p><b>If it fills up:</b> new uploads fail (logo, cover or document upload shows an error).</p>${li([
          "Delete logos, covers and documents that are no longer used (for example from removed companies).",
          "Upload smaller images. The site already shrinks new images; very large originals should be resized first.",
          "Ask me to list the biggest files so you can remove the ones you do not need — free.",
          "If still full: a bigger (paid) plan is the only other way — your decision."])}`)}
      ${sec("3. Accounts — 50,000 monthly active users free", `<p>People who sign in during a month.</p><p><b>If it is passed:</b> new sign-ins can be blocked until the plan is upgraded. Nothing to clean up here — it only needs a bigger (paid) plan, and that is a good problem: it means the site has grown. Check “Accounts” in the meter above.</p>`)}
      ${sec("4. Traffic (bandwidth) — about 5 GB a month on Supabase, about 100 GB a month on GitHub Pages", `<p>How much data visitors download. The meter above cannot show this; look at <b>Settings → Usage</b> on the <a href="${SB}" target="_blank" rel="noopener noreferrer">Supabase dashboard</a> once a month.</p>${li([
          "<b>Supabase traffic full:</b> pages that load data can slow down or fail. Fix for free: ask me to make pages load less data (smaller lists, smaller images). If that is not enough, a bigger (paid) plan.",
          "<b>GitHub Pages traffic full:</b> the site can be paused for a while. Free fix: move the site files to Cloudflare Pages (free, unlimited bandwidth). One catch: Cloudflare’s free plan allows only 500 site builds a month, and this site is updated about 80 times a day (about 2,400 a month) by the automatic news publishing. So I would first have to make the site update less often, or you would need Cloudflare Pro ($25 a month, 5,000 builds). Ask me before you decide — it also needs a few clicks from you on the domain settings."])}`)}
      ${sec("5. Background functions and e-mail", `<p>Supabase free allows about 500,000 background-function calls a month (news collection, translation, sending). The e-mail service you use for newsletters and notifications also has a daily sending limit (Brevo free = 300 a day, shared by the newsletter, competition e-mails and help replies; the newsletter continues by itself every 15 minutes). If news stops updating or e-mails stop going out, this is the first thing to check on the Supabase dashboard (Edge Functions) and in your e-mail service.</p>`)}
      ${sec("6. When something stops working — what to do", li([
          "Open <b>Today</b>: if the meter is amber or red, follow the matching section above.",
          "Open the <a href=\"" + SB + "\" target=\"_blank\" rel=\"noopener noreferrer\">Supabase dashboard</a> → Settings → Usage to see traffic and function numbers.",
          "Do a <a href=\"#/backup\">Backup</a> before any big cleanup.",
          "Message me: <i>" + esc(msg) + "</i>"]) + `<p style="margin-top:10px"><button type="button" class="b b-line b-sm" id="lm-copy">Copy this message</button></p>`)}

      ${sec("7. If you decide to upgrade — paid packages, prices and steps", upgradeHtml())}
      <p class="muted" style="font-size:.85rem">The numbers above (500 MB, 1 GB, 50,000 users) are Supabase’s free-plan limits when this page was written. If Supabase changes them or you change plan, tell me and I will update the meter.</p>`;
    const cp = view.querySelector("#lm-copy"); if (cp) cp.addEventListener("click", () => { copyText(msg); toast("Copied", "ok"); });
    const ps = view.querySelector("#lm-plan"), pb = view.querySelector("#lm-plan-save");
    if (ps && pb) {
      ps.value = PLAN;
      pb.addEventListener("click", () => busy(pb, async () => {
        try { must(await sb.from("site_settings").upsert({ key: "supabase_plan", value: ps.value, updated_at: new Date().toISOString() }, { onConflict: "key" })); PLAN = ps.value; toast("Saved: " + PLANS[PLAN].name + " plan", "ok"); viewLimits(view); }
        catch (e) { toast("Could not save: " + (e && e.message || e), "err"); }
      }));
    }
  }

  /* ================= TODAY ================= */
  async function viewToday(view) {
    view.innerHTML = head("Today") + loading();
    let t, d;
    let inboxNew = 0;
    try { [t, d] = await Promise.all([sb.rpc("admin_today"), sb.rpc("admin_digest", { p_days: 7 })]); t = must(t) || {}; d = must(d) || {}; await crmLoad(); inboxNew = await inboxCount(); } catch (e) { view.innerHTML = head("Today") + errCard(e); return; }
    if (!view.isConnected) return;
    const bcfg = await bkCfg(), autoOn = !!(bcfg && bcfg.key_id), autoDays = autoOn && bcfg.last_run_at ? Math.floor((Date.now() - new Date(bcfg.last_run_at).getTime()) / 864e5) : null;
    const autoBad = autoOn && autoDays !== null && (autoDays > 9 || !/^ok/.test(bcfg.last_status || ""));
    const lastBk = Number(lget("vosb-last-backup") || 0), bkDays = lastBk ? Math.floor((Date.now() - lastBk) / 864e5) : null;
    let helpWait = 0; try { const hs = must(await sb.rpc("admin_help_stats")) || {}; helpWait = Number(hs.waiting || 0); } catch (e) { /* help desk numbers are optional here */ }
    let ms = {}; try { ms = must(await sb.rpc("admin_mail_status")) || {}; } catch (e) { /* needs update-98; the page works without it */ }
    let mo = {}; try { mo = must(await sb.rpc("admin_today_more")) || {}; } catch (e) { /* needs update-99; the page works without it */ }
    let usageHtml = ""; try { await loadPlan(); usageHtml = usageCard(must(await sb.rpc("admin_usage_status"))); } catch (e) { /* the meter needs update-83; the page works without it */ }
    const cards = [
      ["Help chats waiting for your reply", helpWait, "#/help", "Visitors asked on the Competition / Company / Ads page and the auto-reply could not answer."],
      ["Payments to verify (PR)", t.pr_payments, "#/pr", "Match the TrxID in bKash, then press Verify."],
      ["Company listing payments to verify", t.listing_payments, "#/payments", "Listing fees waiting for your check."],
      ["Quotes to price", t.quotes, "#/pr", "Buyers are waiting for a price."],
      ["New PR orders", t.new_orders, "#/pr", "Confirm and schedule them."],
      ["Subscription payments to verify", mo.sub_pay, "#/pr/subs", "A subscriber paid a month — match the TrxID in bKash, then press Verify."],
      ["Subscriptions about to end", mo.sub_due, "#/pr/subs", `Their paid month ends within ${mo.remind_days || 5} day(s) and they have not renewed — send a reminder.`],
      ["Unpaid PR orders (over 1 day)", t.unpaid_orders, "#/pr/customers", t.unpaid_amount ? bdt(t.unpaid_amount) + " not paid yet — send a reminder." : "", "due"],
      ["Unsubmitted PR forms", t.drafts, "#/pr", "People who started an order and left — contact them.", "drafts"],
      ["Company applications to review", t.applications, "#/companies", "Submitted and waiting for review."],
      ["Valuation requests", t.valuations, "#/valuations", "Owners asked for an updated valuation."],
      ["Company delete requests", t.delete_requests, "#/companies", "Approve or reject."],
      ["New investor interest", t.investor_new, "#/interests", "Investors who wrote to a company."],
      ["Investment deals to verify", t.deals, "#/deals", "Proposed or confirmed, not verified yet."],
      ["Competition applications to review", t.comp_review, "#/comp", "Startups waiting for your decision."],
      ["Competition entry fees to check", t.comp_payments, "#/comp", "Match the TrxID in bKash/Nagad, then press Payment received."],
      ["Competition: founders fixed their application", t.comp_changes, "#/comp", "They sent changes back — look again and approve."],
      ["Competition: preliminary decisions to decide", t.comp_undecided, "#/comp", "Approved startups with no preliminary choice yet."],
      ["Competition: decisions saved but not published", t.comp_held, "#/comp", "Open the batch → Updates and press Publish preliminary results."],
      ["Competition e-mails that failed", t.comp_mail_failed, "#/comp", "Open a batch → Updates → Try the failed ones again."],
      ["Competition e-mails waiting to go out", t.comp_mail_queued, "#/comp", "If this stays high, e-mail may not be set up (Updates → E-mail copies)."],
      ["Newsletter still going out", ms.nl_active, "#/newsletter", `${fmtN(ms.nl_sent || 0)} of ${fmtN(ms.nl_total || 0)} sent. It carries on by itself (daily limit permitting) — nothing to do.`],
      ["Newsletter e-mails that failed", ms.nl_failed, "#/newsletter", "Open the newsletter and press “Retry the failed”."],
      ["Help-desk e-mails waiting to go out", ms.help_queued, "#/help", "If this stays high, e-mail may not be set up yet (Newsletter page shows the setup steps)."],
      ["Help-desk e-mails that failed", ms.help_failed, "#/help", "The address may be wrong; the reply is still in the chat."],
      ["News stories to review", inboxNew, "#/inbox", "New stories collected from your chosen sections — pick the ones to write about."]];
    const hot = cards.filter((c) => Number(c[1]) > 0), calm = cards.filter((c) => !(Number(c[1]) > 0));
    const card = (c) => `<a class="td-card${Number(c[1]) > 0 ? " hot" : ""}" href="${c[2]}"${c[4] ? ` data-open="${c[4]}"` : ""}><b>${fmtN(c[1] || 0)}</b><span>${esc(c[0])}</span>${c[3] && Number(c[1]) > 0 ? `<small>${esc(c[3])}</small>` : ""}</a>`;
    const fu = Array.isArray(t.followups) ? t.followups : [];
    view.innerHTML = head("Today", `<span class="muted">${esc(t.today || dhaka())}</span>`) + `
      ${usageHtml}
      ${window.VOSB_MAIL_METER ? window.VOSB_MAIL_METER(ms, esc, fmtN) : ""}
      ${hot.length ? `<h2 class="td-h">Needs your attention <span class="pill pr-pending">${hot.length}</span></h2><div class="td-grid">${hot.map(card).join("")}</div>` : `<div class="msg ok">🎉 Nothing is waiting for you right now.</div>`}
      <h2 class="td-h">Follow-ups due <span class="pill ${fu.length ? "pr-pending" : "pr-none"}">${fu.length}</span></h2>
      ${fu.length ? `<div class="card td-fu">${fu.map((f) => `<div class="td-fur"><b>${esc(f.name)}</b><span class="pill pr-${stCls[f.status] || "new"}">${esc(ST[f.status] || f.status)}</span><span class="muted">due ${esc(f.next_follow_up)}</span><a class="b b-line b-sm" href="#/pr/customers" data-open="cust" data-q="${esc(f.name)}">Open</a></div>`).join("")}</div>` : `<p class="muted">No follow-up dates are due. Set one on a customer or an unsubmitted form.</p>`}
      ${calm.length ? `<h2 class="td-h">All clear</h2><div class="td-grid calm">${calm.map(card).join("")}</div>` : ""}
      <h2 class="td-h">Last ${esc(d.days || 7)} days</h2>
      <div class="tiles">
        <div class="tile"><small>Page views</small><b>${fmtN(d.page_views || 0)}</b></div>
        <div class="tile"><small>Visitors</small><b>${fmtN(d.visitors || 0)}</b></div>
        <div class="tile"><small>New members</small><b>${fmtN(d.new_members || 0)}</b></div>
        <div class="tile"><small>New subscribers</small><b>${fmtN(d.new_subscribers || 0)}</b></div>
        <div class="tile g"><small>PR + subscription revenue</small><b>${esc(bdt(d.pr_revenue))}</b></div>
        <div class="tile g"><small>Listing revenue</small><b>${esc(bdt(d.listing_revenue))}</b></div>
        <div class="tile"><small>Articles published</small><b>${fmtN(d.articles_published || 0)}</b></div>
        <div class="tile"><small>New PR orders</small><b>${fmtN(d.pr_orders || 0)}</b></div>
        ${ms.sent_24h !== undefined ? `<div class="tile"><small>E-mails sent today</small><b>${fmtN(ms.sent_24h || 0)}</b></div>` : ""}
      </div>
      <div class="card td-mail"><div><b>Weekly summary e-mail</b><p class="muted">Every Sunday morning the numbers above are e-mailed to you automatically. Press the button to send one right now as a test.</p></div><button type="button" class="b b-line" id="td-mail">✉ Send test now</button></div>
      ${autoOn ? `<div class="card td-mail"><div><b>Automatic weekly backup</b><p class="muted">${autoDays === null ? "It is switched on but has not run yet — finish the GitHub step in Backup." : `Last export ${autoDays === 0 ? "today" : autoDays + " day" + (autoDays === 1 ? "" : "s") + " ago"} · ${fmtN(bcfg.last_rows || 0)} rows.`}${autoBad ? ` <b>${autoDays !== null && autoDays > 9 ? "No new backup for over 9 days — check it." : "The last run reported a problem."}</b>` : ""}</p></div><a class="b ${autoBad ? "b-orange" : "b-line"}" href="#/backup">Open Backup</a></div>`
      : `<div class="card td-mail"><div><b>Backup</b><p class="muted">${lastBk ? `Last backup downloaded ${bkDays === 0 ? "today" : bkDays + " day" + (bkDays === 1 ? "" : "s") + " ago"}.` : "You have not downloaded a backup yet."} Switch on the automatic weekly backup so a copy exists outside Supabase.${bkDays === null || bkDays > 30 ? " <b>A new backup is due.</b>" : ""}</p></div><a class="b b-orange" href="#/backup">Set up backup</a></div>`}`;
    view.addEventListener("click", (e) => {
      const a = e.target.closest("[data-open]"); if (a) { window.VOSB_PR_OPEN = a.dataset.open === "drafts" ? { mode: "drafts" } : a.dataset.open === "cust" ? { q: a.dataset.q || "" } : a.dataset.open === "due" ? { filter: "due" } : null; }
      const m = e.target.closest("#td-mail"); if (!m) return;
      busy(m, async () => {
        const { data, error } = await sb.functions.invoke("admin-digest", { body: {} });
        let r = data; if (error && !r) { try { r = await error.context.json(); } catch (x) { r = { ok: false, error: errMsg(error) }; } }
        if (r && r.ok) toast("Sent to " + r.to + " ✓", "ok"); else toast((r && r.error) || "Could not send", "err");
      });
    });
  }

  /* ================= SEARCH ================= */
  async function viewSearch(view, q0) {
    view.innerHTML = head("Search") + `<div class="card"><input class="inp se-in" id="se-q" type="search" placeholder="Search a person, company, order no., TrxID, phone, e-mail or article title…" autocomplete="off" aria-label="Search everything" value="${esc(q0 || "")}"><p class="muted se-hint">Searches articles, companies, members, PR orders, payments, unsubmitted forms and subscribers.</p></div><div id="se-out"></div>`;
    const out = $("#se-out", view), inp = $("#se-q", view); let tm, seq = 0;
    const row = (href, a, b, open) => `<a class="se-row" href="${href}"${open ? ` data-open='${esc(JSON.stringify(open))}'` : ""}><b>${esc(a)}</b><span>${esc(b)}</span></a>`;
    const grp = (title, items) => items && items.length ? `<h3 class="td-h">${esc(title)} <span class="pill pr-none">${items.length}</span></h3><div class="card se-grp">${items.join("")}</div>` : "";
    const run = async () => {
      const q = inp.value.trim(); const my = ++seq;
      if (q.length < 2) { out.innerHTML = ""; return; }
      out.innerHTML = `<p class="muted">Searching…</p>`;
      try {
        const r = must(await sb.rpc("admin_search", { p_q: q })) || {}; if (my !== seq || !view.isConnected) return;
        const html = grp("Articles", (r.posts || []).map((x) => row("#/edit/" + x.id, x.title || "(untitled)", `${x.status}${x.publish_at ? " · " + fmtDT(x.publish_at) : ""}`)))
          + grp("Companies", (r.companies || []).map((x) => row("#/companies/" + x.id, x.name, `${x.status || ""}${x.category ? " · " + x.category : ""}`)))
          + grp("Members", (r.people || []).map((x) => row("#/users", x.full_name || x.email || "—", [x.email, x.phone].filter(Boolean).join(" · "))))
          + grp("PR orders", (r.orders || []).map((x) => row("#/pr", `${x.order_no} · ${x.service}`, [x.brand, x.name, x.status, x.pay_status, x.amount != null ? bdt(x.amount) : ""].filter(Boolean).join(" · "), { q: x.order_no })))
          + grp("Unsubmitted PR forms", (r.drafts || []).map((x) => row("#/pr", `${x.brand || x.name || "—"} · ${x.service}`, "not submitted", { mode: "drafts" })))
          + grp("Company listing payments", (r.payments || []).map((x) => row("#/payments", `${x.invoice_no} · ${bdt(x.amount)}`, [x.status, x.trx_id, x.user_email].filter(Boolean).join(" · "))))
          + grp("Subscribers", (r.subscribers || []).map((x) => row("#/subscribers", x.email, x.status)));
        out.innerHTML = html || `<div class="empty"><b>No results</b>Nothing matches “${esc(q)}”.</div>`;
      } catch (e) { if (my === seq) out.innerHTML = errCard(e); }
    };
    inp.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(run, 250); });
    view.addEventListener("click", (e) => { const a = e.target.closest("[data-open]"); if (a) { try { window.VOSB_PR_OPEN = JSON.parse(a.dataset.open); } catch (x) { /* none */ } } });
    inp.focus(); if (q0) run();
  }

  /* ================= ACTIVITY (change log) ================= */
  const TBL = { posts: "Article", pr_orders: "PR order", pr_plans: "Subscription plan", pr_subscriptions: "Subscription", pr_sub_periods: "Subscription month", pr_services: "PR service", pr_coupons: "Coupon", pr_campaigns: "Free campaign", pr_slot_groups: "PR schedule", pr_blackouts: "PR blocked day", companies: "Company", listing_payments: "Listing payment", company_valuations: "Valuation", company_investments: "Investment deal", company_interests: "Investor interest", valuation_requests: "Valuation request", company_delete_requests: "Delete request", ads: "Ad", admin_charges: "Charge", site_settings: "Setting", post_comments: "Article comment", company_reviews: "Review", company_comments: "Company comment", admin_crm: "Customer follow-up", admin_crm_notes: "Customer note", admin_team: "Team", pr_order_drafts: "Unsubmitted form" };
  async function viewActivity(view) {
    view.innerHTML = head("Activity log") + `<div class="msg info">Every change made from the admin — who did it, when, and what changed (old → new). Long texts such as article bodies only show “changed”. This list cannot be edited or deleted.</div>
      <div class="co-filters pr-filters"><select class="sel" id="ac-t" aria-label="What"><option value="">Everything</option>${Object.keys(TBL).map((k) => `<option value="${k}">${esc(TBL[k])}</option>`).join("")}</select>
        <select class="sel" id="ac-a" aria-label="Action"><option value="">All actions</option><option value="insert">Created</option><option value="update">Changed</option><option value="delete">Deleted</option></select>
        <input class="inp" id="ac-q" type="search" placeholder="Search name, order no., who…" aria-label="Search"></div>
      <div class="rows" id="ac-list"></div><p class="center"><button type="button" class="b b-line" id="ac-more" hidden>Load more</button></p>`;
    const list = $("#ac-list", view), more = $("#ac-more", view), PAGE = 60; let off = 0, busyF = false, shown = 0;
    const one = (r) => {
      const ch = r.changes && typeof r.changes === "object" ? Object.keys(r.changes).slice(0, 8).map((k) => { const v = r.changes[k]; return Array.isArray(v) ? `<span class="ac-ch"><i>${esc(k.replace(/_/g, " "))}</i><span class="ac-v">${esc(v[0] || "—")} <b>→</b> ${esc(v[1] || "—")}</span></span>` : `<span class="ac-ch"><i>${esc(k.replace(/_/g, " "))}</i><span class="ac-v">${esc(String(v))}</span></span>`; }).join("") : "";
      const act = r.action === "insert" ? ["verified", "Created"] : r.action === "delete" ? ["rejected", "Deleted"] : ["new", "Changed"];
      return `<div class="row ac-row"><div class="ti"><h3><span class="pill pr-${act[0]}">${act[1]}</span> ${esc(TBL[r.table_name] || r.table_name)} · ${esc(r.label || r.row_id || "")}</h3><div class="meta"><span>${esc(fmtDT(r.at))}</span><span>${esc(r.actor_email || "system")}</span></div>${ch ? `<div class="ac-chs">${ch}</div>` : ""}</div></div>`;
    };
    async function load(reset) {
      if (busyF) return; busyF = true; if (reset) { off = 0; shown = 0; list.innerHTML = `<p class="muted">Loading…</p>`; }
      try {
        let q = sb.from("admin_audit_log").select("*").order("at", { ascending: false }).order("id", { ascending: false }).range(off, off + PAGE - 1);
        const t = $("#ac-t", view).value, a = $("#ac-a", view).value, s = $("#ac-q", view).value.trim();
        if (t) q = q.eq("table_name", t); if (a) q = q.eq("action", a);
        if (s) { const e = s.replace(/[%_,()]/g, " "); q = q.or(`label.ilike.%${e}%,actor_email.ilike.%${e}%`); }
        const rows = must(await q) || [];
        if (reset) list.innerHTML = "";
        list.insertAdjacentHTML("beforeend", rows.map(one).join("")); shown += rows.length; off += rows.length;
        if (!shown) list.innerHTML = `<div class="empty"><b>No activity yet</b>Changes you make from now on will appear here.</div>`;
        more.hidden = rows.length < PAGE;
      } catch (e) { list.innerHTML = errCard(e); }
      busyF = false;
    }
    let tm; $("#ac-t", view).addEventListener("change", () => load(true)); $("#ac-a", view).addEventListener("change", () => load(true));
    $("#ac-q", view).addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(() => load(true), 300); });
    more.addEventListener("click", () => load(false));
    load(true);
  }

  /* ================= TEAM (editors) ================= */
  /* ================= TEAM =================
     Owner + team members. Two roles: Editor (articles + news inbox) and Support agent (Help desk conversations only). Everything is enforced by the
     database (is_editor / is_support), not just by hiding buttons here. Team changes and everything an editor edits land in the Activity log. */
  const TEAM_ROLES = {
    editor: { label: "Editor", can: "Write, edit and publish articles, upload article pictures, and read the News inbox.", cannot: "Payments, customers, members, companies, PR orders, settings, the Activity log, the Help desk — and they cannot delete articles." },
    support: { label: "Support agent", can: "Open the Help desk, read visitor questions and reply to them, mark them resolved or spam.", cannot: "Articles, payments, customers, companies, PR, settings — and they cannot delete chats or change the automatic answers." }
  };
  const relTime = (iso) => {
    if (!iso) return "";
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago"; const h = Math.floor(m / 60); if (h < 24) return h + " hour" + (h === 1 ? "" : "s") + " ago";
    const d = Math.floor(h / 24); return d + " day" + (d === 1 ? "" : "s") + " ago";
  };
  async function viewTeam(view) {
    view.innerHTML = head("Team") + loading();
    let rows, me = "";
    try { rows = must(await sb.rpc("admin_team_list")) || []; const g = await sb.auth.getSession(); me = (g && g.data && g.data.session && g.data.session.user && g.data.session.user.email) || ""; } catch (e) { view.innerHTML = head("Team") + errCard(e); return; }
    if (!view.isConnected) return;
    let pick = "editor", lastNoAccount = "";
    const invite = (email, role) => `Hi! I added you to the Voice of Startup Bangladesh team as ${TEAM_ROLES[role].label}.\n\n1) Create a free account on https://www.voiceofstartup.bd/account using this e-mail${email ? " (" + email + ")" : ""}.\n2) Then sign in to the team area at https://www.voiceofstartup.bd/admin with the same e-mail and password.\n\nWhat you can do: ${TEAM_ROLES[role].can}`;
    const reload = async () => { rows = must(await sb.rpc("admin_team_list")) || []; draw(); };
    const roleOpts = (cur) => Object.keys(TEAM_ROLES).map((k) => `<option value="${k}"${k === cur ? " selected" : ""}>${esc(TEAM_ROLES[k].label)}</option>`).join("");
    const draw = () => {
      const act = rows.filter((r) => r.active), gone = rows.filter((r) => !r.active);
      const stale = (r) => r.active && (!r.last_sign_in_at || Date.now() - new Date(r.last_sign_in_at).getTime() > 30 * 864e5);
      const row = (r) => `<div class="row ac-row"><div class="ti"><h3>${esc(r.name || r.email)} <span class="pill pr-${r.active ? "verified" : "cancelled"}">${r.active ? esc((TEAM_ROLES[r.role] || {}).label || r.role) : "Removed"}</span>${stale(r) ? ` <span class="pill pr-pending" title="Not signed in for 30+ days">Inactive</span>` : ""}</h3>
          <div class="meta">${r.name ? `<span>${esc(r.email)}</span>` : ""}<span>Added ${esc(fmtDT(r.added_at))}</span>${r.added_by ? `<span>by ${esc(r.added_by)}</span>` : ""}</div>
          <div class="meta"><span>Last sign-in: <b>${r.last_sign_in_at ? esc(relTime(r.last_sign_in_at)) : "never"}</b></span><span>Last action: <b>${r.last_action_at ? esc(relTime(r.last_action_at)) : "none yet"}</b></span><span><b>${fmtN(r.actions_30d || 0)}</b> action${Number(r.actions_30d) === 1 ? "" : "s"} in 30 days</span></div>
          ${stale(r) ? `<p class="muted" style="margin:4px 0 0">Has not signed in for a month — remove their access if they no longer need it.</p>` : ""}</div>
        <div class="acts">${r.active ? `<select class="inp" data-role="${esc(r.user_id)}" aria-label="Role of ${esc(r.email)}" style="width:auto">${roleOpts(r.role)}</select><button type="button" class="b b-line b-sm" data-rm="${esc(r.user_id)}" data-em="${esc(r.email)}">Remove access</button>` : `<button type="button" class="b b-line b-sm" data-back="${esc(r.email)}" data-brole="${esc(r.role)}">Add back</button>`}</div></div>`;
      view.innerHTML = head("Team") + `
        <div class="msg info"><b>Who can do what.</b> Everything below is checked by the database itself, so a team member can never open more than their role allows. Access stops the moment you press Remove, and everything team members change is written to the <a href="#/activity">Activity log</a>.</div>
        <div class="card"><h2>Add a team member</h2>
          <form id="tm-f" class="tm-f"><input class="inp" type="email" id="tm-e" placeholder="Their e-mail address" required autocomplete="off" aria-label="E-mail"><select class="inp" id="tm-r" aria-label="Role" style="width:auto">${roleOpts(pick)}</select><button class="b b-orange" type="submit">Add</button></form>
          <p class="muted" id="tm-what" style="margin-top:8px"><b>${esc(TEAM_ROLES[pick].label)}</b> can: ${esc(TEAM_ROLES[pick].can)}<br><b>Cannot:</b> ${esc(TEAM_ROLES[pick].cannot)}</p>
          <p class="muted">The person must first create a free account on the website with that e-mail. ${lastNoAccount ? `<span style="color:var(--red)"><b>${esc(lastNoAccount)}</b> has no account yet.</span>` : ""}</p>
          <p><button type="button" class="b b-line b-sm" id="tm-inv">Copy an invite message to send them</button></p></div>
        <h2 class="td-h">Team <span class="pill pr-none">${act.length + 1}</span></h2>
        <div class="rows"><div class="row ac-row"><div class="ti"><h3>${esc(me || "You")} <span class="pill pr-live">Owner</span></h3><div class="meta"><span>You — full access to everything</span></div></div><div class="acts"></div></div>
        ${act.map(row).join("")}</div>
        ${gone.length ? `<h2 class="td-h">Removed <span class="pill pr-none">${gone.length}</span></h2><div class="rows">${gone.map(row).join("")}</div>` : ""}
        ${!act.length ? `<p class="muted">No team members yet. Add an editor to help write articles, or a support agent to answer visitors.</p>` : ""}`;
      const sel = $("#tm-r", view); sel.addEventListener("change", () => { pick = sel.value; const w = $("#tm-what", view); w.innerHTML = `<b>${esc(TEAM_ROLES[pick].label)}</b> can: ${esc(TEAM_ROLES[pick].can)}<br><b>Cannot:</b> ${esc(TEAM_ROLES[pick].cannot)}`; });
      $("#tm-inv", view).addEventListener("click", () => { copyText(invite($("#tm-e", view).value.trim(), $("#tm-r", view).value)); toast("Invite message copied — paste it into WhatsApp or e-mail", "ok"); });
      $("#tm-f", view).addEventListener("submit", (e) => {
        e.preventDefault(); const b = e.target.querySelector("button"), em = $("#tm-e", view).value.trim(), role = $("#tm-r", view).value; pick = role;
        busy(b, async () => {
          try { must(await sb.rpc("admin_team_add_role", { p_email: em, p_role: role })); lastNoAccount = ""; toast(TEAM_ROLES[role].label + " added ✓", "ok"); await reload(); }
          catch (x) { if (/No account/i.test(errMsg(x))) { lastNoAccount = em; draw(); toast("No account with that e-mail yet — copy the invite message and send it to them", "err"); } else throw x; }
        });
      });
      $$("[data-role]", view).forEach((el) => el.addEventListener("change", () => busy(el, async () => { must(await sb.rpc("admin_team_set_role", { p_uid: el.dataset.role, p_role: el.value })); toast("Role changed ✓", "ok"); await reload(); })));
      $$("[data-rm]", view).forEach((b) => b.addEventListener("click", () => busy(b, async () => {
        if (!(await modal({ title: "Remove access?", body: `${b.dataset.em} will no longer be able to open the admin. You can add them back any time.`, ok: "Remove access", danger: true }))) return;
        must(await sb.rpc("admin_team_remove", { p_uid: b.dataset.rm })); toast("Access removed", "ok"); await reload();
      })));
      $$("[data-back]", view).forEach((b) => b.addEventListener("click", () => busy(b, async () => { must(await sb.rpc("admin_team_add_role", { p_email: b.dataset.back, p_role: b.dataset.brole || "editor" })); toast("Added back ✓", "ok"); await reload(); })));
    };
    draw();
  }

  /* ================= BACKUP ================= */
  const BK = ["posts", "post_comments", "companies", "company_private", "company_financials", "company_valuations", "company_investments", "company_interests", "company_reviews", "company_comments", "company_documents", "listing_payments", "valuation_requests", "company_delete_requests", "pr_services", "pr_campaigns", "pr_coupons", "pr_slot_groups", "pr_blackouts", "pr_bookings", "pr_orders", "pr_order_private", "pr_order_drafts", "pr_plans", "pr_subscriptions", "pr_sub_periods", "profiles", "subscribers", "ads", "admin_charges", "site_settings", "admin_crm", "admin_crm_notes", "admin_team", "admin_audit_log"];
  const RAW = "https://raw.githubusercontent.com/rakibeslam8/voiceofstartup.bd/backups/";
  const GH_RUN = "https://github.com/rakibeslam8/voiceofstartup.bd/actions/workflows/backup.yml";
  const GH_SECRET = "https://github.com/rakibeslam8/voiceofstartup.bd/settings/secrets/actions/new";
  async function bkCfg() { try { return must(await sb.from("backup_config").select("*").eq("id", 1).maybeSingle()); } catch (e) { return null; } }
  async function bkIndex() { try { const r = await fetch(RAW + "index.json?t=" + Date.now()); if (!r.ok) return []; const ix = await r.json(), a = ix.backups || []; a.files = ix.files || []; return a; } catch (e) { return null; } }
  const ago = (iso) => { if (!iso) return "never"; const d = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return d <= 0 ? "today" : d + " day" + (d === 1 ? "" : "s") + " ago"; };
  const fsize = (b) => b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB";

  function autoCard(cfg, idx) {
    const keyOn = !!(cfg && cfg.key_id), saved = Array.isArray(idx) ? idx : [], newest = saved[0];
    const stale = newest ? (Date.now() - new Date(newest.created).getTime()) / 864e5 > 9 : false;
    const steps = [
      [keyOn, "Create your backup key", keyOn ? `Key <b>${esc(cfg.key_id)}</b> made ${esc(fmtDT(cfg.key_set_at))}.` : "Makes a lock for your backups. You keep the only key (a small file)."],
      [saved.length > 0, "Add the secret code on GitHub", saved.length ? "Done — backups are arriving." : "One time: copy the code below into GitHub so the weekly job may ask Supabase for the data."],
      [saved.length > 0, "Run the first backup", saved.length ? `Latest copy: <b>${esc(fmtDT(newest.created))}</b> (${ago(newest.created)}).` : "Press “Run workflow” on GitHub once. After that it runs by itself every Sunday."]];
    return `<div class="card" id="bk-auto"><h2 style="margin:0 0 6px">Automatic weekly backup</h2>
      <p class="muted">Every Sunday a locked (encrypted) copy of your data is saved on GitHub — separate from Supabase. If Supabase is ever lost or hacked, open <a href="/restore" target="_blank" rel="noopener"><b>voiceofstartup.bd/restore</b></a> — <b>no login needed</b> — choose the key file and download everything. The newest 12 copies are kept.</p>
      ${stale ? `<div class="msg warn">The newest backup is older than 9 days. Open the GitHub “Run workflow” page below and check for an error.</div>` : ""}
      <ol class="bk-steps">${steps.map((x) => `<li class="${x[0] ? "done" : ""}"><b>${x[0] ? "✓ " : ""}${esc(x[1])}</b><br><span class="muted">${x[2]}</span></li>`).join("")}</ol>
      <div id="bk-key-box">${keyOn ? "" : `<button type="button" class="b b-orange" id="bk-key">🔑 Create backup key</button>`}</div>
      ${keyOn ? `<div class="bk-row"><button type="button" class="b b-line" id="bk-tok">Show GitHub secret code</button><a class="b b-line" href="${GH_SECRET}" target="_blank" rel="noopener">Open GitHub secret page ↗</a><a class="b b-line" href="${GH_RUN}" target="_blank" rel="noopener">Run backup now (GitHub) ↗</a><a class="b b-line" href="/restore" target="_blank" rel="noopener">Open restore page ↗</a></div><div id="bk-tok-box"></div>` : ""}
      ${keyOn && saved.length ? `<p class="muted">Pictures &amp; files: ${saved.files && saved.files[0] ? (() => { const lp = saved.files.filter((x) => x.created === saved.files[0].created); return `latest copy ${esc(fmtDT(saved.files[0].created))} — ${fmtN(lp.reduce((t, x) => t + (x.count || 0), 0))} files, ${esc(fsize(lp.reduce((t, x) => t + (x.bytes || 0), 0)))}${lp.length > 1 ? ` (${lp.length} parts)` : ""}`; })() : "<b>not saved yet</b> (it is created with the next weekly run)"}</p>` : ""}
      ${keyOn && cfg.last_run_at ? `<p class="muted">Supabase last prepared a backup ${esc(ago(cfg.last_run_at))} — ${fmtN(cfg.last_rows || 0)} rows, ${esc(fsize(Number(cfg.last_bytes || 0)))} · status: ${esc(cfg.last_status || "")}</p>` : ""}
      ${Array.isArray(idx) && saved.length ? `<details><summary>Saved copies on GitHub (${saved.length})</summary><div class="tw"><table class="tbl"><thead><tr><th>Saved</th><th>Rows</th><th>Size</th><th>Key</th></tr></thead><tbody>${saved.map((b) => `<tr><td>${esc(fmtDT(b.created))}</td><td>${fmtN(b.rows || 0)}</td><td>${esc(fsize(b.bytes || 0))}</td><td>${esc(b.kid || "")}</td></tr>`).join("")}</tbody></table></div></details>` : idx === null ? `<p class="muted">Could not reach GitHub to list the saved copies right now.</p>` : ""}
      ${keyOn ? `<details><summary>Replace the key</summary><p class="muted">Only if the old key file is lost or leaked. Older copies still need the OLD key file; new copies use the new key.</p><button type="button" class="b b-line b-sm" id="bk-newkey">Create a new key</button></details>` : ""}
      <p class="muted"><b>What is saved:</b> all your data, member accounts (passwords only as unreadable one-way codes) and every uploaded picture and file (separate ZIP parts each week, newest 2 weeks kept). <b>Keep the key file in two safe places</b> (for example your Google Drive and a USB stick) — without it the backups cannot be opened by anyone.</p></div>`;
  }
  function bindAuto(view) {
    const makeKey = (btn) => busy(btn, async () => {
      if (!window.VOSB_BK || !(window.crypto && crypto.subtle)) throw new Error("This browser cannot create a key. Use a current Chrome/Edge/Safari.");
      toast("Creating the key… a few seconds", "ok");
      const k = await window.VOSB_BK.makeKeyPair();
      window.VOSB_BK.save(`vosb-backup-KEY-${k.kid}.json`, JSON.stringify(k.keyFile, null, 1), "application/json");
      const box = $("#bk-key-box", view);
      box.innerHTML = `<div class="msg warn"><b>Your key file was just downloaded</b> (vosb-backup-KEY-${esc(k.kid)}.json). Save it in two safe places now — it is shown only this once.</div>
        <label class="bk-ck"><input type="checkbox" id="bk-ok"> I saved the key file safely (outside this browser).</label><br><button type="button" class="b b-orange" id="bk-on" disabled>Turn on automatic backups</button>`;
      $("#bk-ok", view).addEventListener("change", (e) => { $("#bk-on", view).disabled = !e.target.checked; });
      $("#bk-on", view).addEventListener("click", (e) => busy(e.currentTarget, async () => { must(await sb.rpc("admin_backup_set_key", { p_jwk: k.publicJwk, p_kid: k.kid })); toast("Backup key saved ✓", "ok"); viewBackup(view); }));
    });
    const kb = $("#bk-key", view); if (kb) kb.addEventListener("click", (e) => makeKey(e.currentTarget));
    const nk = $("#bk-newkey", view); if (nk) nk.addEventListener("click", (e) => { if (!confirm("Create a NEW key? Copies made from now on need the new key file; old copies still need the old one.")) return; $("#bk-key-box", view).innerHTML = ""; makeKey(e.currentTarget); });
    const tk = $("#bk-tok", view);
    if (tk) tk.addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const t = must(await sb.rpc("admin_backup_token")); if (!t) throw new Error("No secret code found.");
      $("#bk-tok-box", view).innerHTML = `<div class="msg info"><p>On the GitHub page: <b>Name</b> = <code>BACKUP_TOKEN</code>, <b>Secret</b> = the code below, then “Add secret”.</p><div class="bk-tokrow"><input class="inp" id="bk-tokv" readonly value="${esc(t)}" aria-label="Secret code"><button type="button" class="b b-orange b-sm" id="bk-cp">Copy</button></div><p class="muted">Keep it private. Anyone with this code can ask for an (encrypted, unreadable) copy; they still cannot open it without your key file.</p></div>`;
      $("#bk-cp", view).addEventListener("click", () => { copyText(t); toast("Copied ✓", "ok"); });
    }));
  }

  async function viewBackup(view) {
    const last = Number(lget("vosb-last-backup") || 0);
    view.innerHTML = head("Backup") + loading();
    const [cfg, idx] = await Promise.all([bkCfg(), bkIndex()]);
    if (!view.isConnected) return;
    view.innerHTML = head("Backup") + autoCard(cfg, idx) + `<div class="card"><h2 style="margin:0 0 6px">Download a copy now (this device)</h2><p class="muted">One readable JSON file with your important data (no pictures, no passwords — the weekly backup above has those) (articles, companies, orders, payments, customers, members, subscribers, settings, notes and the activity log). Keep it private — it contains personal details and payment records.</p>
      <p>${last ? `Last downloaded here: <b>${esc(fmtDT(new Date(last).toISOString()))}</b>` : "Nothing downloaded from this browser yet."}</p><button type="button" class="b b-line" id="bk-go">⬇ Download full backup (JSON)</button><div id="bk-log" class="bk-log" aria-live="polite"></div></div>`;
    bindAuto(view);
    $("#bk-go", view).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const log = $("#bk-log", view); log.innerHTML = ""; const out = { app: "Voice of Startup Bangladesh", made_at: new Date().toISOString(), made_by: "admin", tables: {}, errors: {} };
      for (const t of BK) {
        log.insertAdjacentHTML("beforeend", `<div data-t="${t}">${esc(t)} …</div>`);
        try { const rows = must(await fetchAll(() => sb.from(t).select("*").order("created_at", { ascending: true, nullsFirst: true }))) || []; out.tables[t] = rows; $(`[data-t="${t}"]`, log).textContent = `✓ ${t} — ${rows.length} rows`; }
        catch (er) {
          try { const rows = must(await fetchAll(() => sb.from(t).select("*"))) || []; out.tables[t] = rows; $(`[data-t="${t}"]`, log).textContent = `✓ ${t} — ${rows.length} rows`; }
          catch (er2) { out.errors[t] = errMsg(er2); $(`[data-t="${t}"]`, log).textContent = `⚠ ${t} — skipped (${errMsg(er2)})`; }
        }
      }
      const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `vosb-backup-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
      lset("vosb-last-backup", String(Date.now()));
      const n = Object.values(out.tables).reduce((s, r) => s + r.length, 0), bad = Object.keys(out.errors).length;
      toast(`Backup downloaded — ${fmtN(n)} rows${bad ? `, ${bad} table(s) skipped` : ""}`, bad ? "err" : "ok");
    }));
  }


  /* ================= NEWS INBOX (owner + editors) =================
     Stories collected every 30 minutes by the edge function news-collect from the publisher's public sitemaps.
     Only headline, link, section, time and picture link are stored. Nothing is published from here. */
  const inb = { status: "new", section: "all", q: "", n: 50, ready: false };
  const SECN = { business: "Business", chakri: "Jobs", lifestyle: "Lifestyle" };
  const rel = (iso) => { if (!iso) return "never"; const m = Math.floor((Date.now() - new Date(iso).getTime()) / 6e4); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.floor(m / 60) + " h ago" : Math.floor(m / 1440) + " day(s) ago"; };
  async function inboxCount() { try { const r = await sb.from("news_inbox").select("id", { count: "exact", head: true }).eq("status", "new"); return r.error ? 0 : (r.count || 0); } catch (e) { return 0; } }

  async function viewInbox(view) {
    view.innerHTML = head("News inbox") + loading();
    let src, run, role;
    try {
      [src, run, role] = await Promise.all([sb.from("news_sources").select("*").order("section"), sb.from("news_run").select("*").eq("id", 1).maybeSingle(), sb.rpc("my_admin_role")]);
      src = must(src) || []; run = must(run) || {}; role = must(role);
    } catch (e) { view.innerHTML = head("News inbox") + errCard(e); return; }
    if (!view.isConnected) return;
    const isOwner = role === "owner";
    const secName = (k) => { const r = src.find((x) => x.section === k); return (r && r.label_en) || SECN[k] || k; };
    let rows = [], total = 0, counts = { new: 0, duplicate: 0, used: 0, skipped: 0 }; const sel = new Set();

    view.innerHTML = head("News inbox", `<div class="ib-headbtns"><button type="button" class="b b-line b-sm" id="ib-csv">⬇ CSV</button><button type="button" class="b b-orange b-sm" id="ib-check">🔄 Check now</button></div>`) + `
      <div id="ib-run"></div>
      <div class="card ib-auto" id="ib-auto"></div>
      <div class="card ib-tr" id="ib-tr"></div>
      <div class="card ib-note"><b>How this works.</b> Every 30 minutes the site checks the chosen sections and lists each new story here — headline, link and time only. Unless <b>Auto-publish</b> above is switched on, nothing is published by itself. Stories marked <b>✅ Ready</b> have already been imported for you (title, summary, cover, text, pictures): press <b>Review &amp; publish</b>, read it, rewrite it in your own words, check the pictures and publish. The source link is kept. Stories that match an article you already have are flagged, and exact repeats are moved to <b>Duplicates</b> by themselves. Only publish what you have the right to publish.</div>
      <div class="ib-ctl"><div class="seg" id="ib-st"></div><div class="ib-chips" id="ib-sec"></div></div>
      <div class="ib-ctl"><input class="inp" id="ib-q" type="search" placeholder="Search headlines…" aria-label="Search headlines" value="${esc(inb.q)}" autocomplete="off"><label class="ib-sw"><input type="checkbox" id="ib-rd" ${inb.ready ? "checked" : ""}> Ready drafts only</label></div>
      <div id="ib-bulk"></div><div id="ib-list"></div><div id="ib-more"></div>
      ${isOwner ? `<div class="card" id="ib-src"></div>` : ""}`;

    const drawRun = () => {
      const old = run.last_run_at ? Date.now() - new Date(run.last_run_at).getTime() > 3 * 3600e3 : true;
      $("#ib-run", view).innerHTML = !run.last_run_at ? `<div class="msg info">Not checked yet — the first check runs within 30 minutes, or press “Check now”.</div>`
        : run.last_ok === false ? `<div class="msg err">The last check had a problem (${esc(rel(run.last_run_at))}): ${esc(run.last_note || "")}. It tries again every 30 minutes.</div>`
        : old ? `<div class="msg err">The automatic check has not run for over 3 hours (last: ${esc(rel(run.last_run_at))}). Press “Check now”; if it keeps happening, tell the developer.</div>`
        : `<p class="muted ib-last">Last checked <b>${esc(rel(run.last_run_at))}</b> · ${esc(run.last_note || "")}</p>`;
    };
    let au = { day: 0, total: 0 };
    const drawAuto = () => {
      const box = $("#ib-auto", view); if (!box) return;
      const on = !!run.auto_publish, mx = run.auto_max_per_day || 40;
      const limits = [10, 20, 40, 80, 150, 300, 500, 800, 1000].concat([mx]).filter((v, i, a) => a.indexOf(v) === i).sort((a, b) => a - b);
      box.className = "card ib-auto" + (on ? " on" : "");
      box.innerHTML = `<h2 class="ib-aut-t">🤖 Auto-publish <span class="pill ${on ? "pr-verified" : "pr-pending"}">${on ? "ON" : "OFF"}</span></h2>
        <p class="ib-aut-p">${on
          ? `Publishing every story found since <b>${esc(fmtDT(run.auto_since))}</b>, one after another, as an article — automatically, about a minute after its draft is ready — pictures copied, other language translated, topic chosen, source link kept. Nobody has to press anything. <b>Duplicates and “similar” stories are not published</b> — they stay in New for you. Every 5th article is marked <b>★ top story</b> on the homepage (when it has a cover picture). They are announced by push in one notification at the set times (Push notifications page).`
          : `Off — every story waits until a person presses <b>Review &amp; publish</b>. Switch it on and each new ready story is published by itself, without waiting for an admin. Only stories found <b>after</b> you switch it on are published; the stories already waiting are never touched.`}</p>
        <div class="ib-aut-panel">
          ${isOwner ? `<label class="ib-aut-row ib-aut-sw" for="au-sw"><span class="ib-aut-lbl">Auto-publish<small>${on ? "Publishing new stories now" : "Switched off"}</small></span><input type="checkbox" id="au-sw" ${on ? "checked" : ""} aria-label="Auto-publish"></label>` : `<div class="ib-aut-row"><span class="ib-aut-lbl">Auto-publish<small>${on ? "On" : "Off"} — only the owner can change this</small></span></div>`}
          ${on ? `<div class="ib-aut-stats"><div><b>${fmtN(au.day)}</b><span>Last 24 hours</span></div><div><b>${fmtN(au.total)}</b><span>In total</span></div></div>
          <div class="ib-aut-row"><label class="ib-aut-lbl" for="au-max">Daily limit<small>Stops after this many articles in 24 hours</small></label>${isOwner ? `<select class="sel" id="au-max" aria-label="Daily limit">${limits.map((v) => `<option value="${v}"${v === mx ? " selected" : ""}>${v}</option>`).join("")}</select>` : `<b>${fmtN(mx)}</b>`}</div>
          ${run.auto_last_at ? `<div class="ib-aut-last">Last: ${esc(rel(run.auto_last_at))} — ${esc(run.auto_last_note || "")}</div>` : `<div class="ib-aut-last">Nothing published yet — waiting for new stories to arrive.</div>`}` : ""}
        </div>`;
    };
    const loadAuto = async () => {
      try {
        const base = () => sb.from("news_inbox").select("id", { count: "exact", head: true }).not("auto_post_id", "is", null);
        const [a, b, r] = await Promise.all([base().gte("auto_at", new Date(Date.now() - 864e5).toISOString()), base(), sb.from("news_run").select("*").eq("id", 1).maybeSingle()]);
        au = { day: a.count || 0, total: b.count || 0 }; if (r.data) run = r.data;
      } catch (e) { /* keep what we have */ }
      drawAuto();
    };
    /* Translation: every auto-published article gets its other language (Bangla <-> English) from the GitHub worker; this card shows how it is going */
    let tr = null, trErr = "";
    const GH = "https://github.com/rakibeslam8/voiceofstartup.bd";
    const drawTr = () => {
      const box = $("#ib-tr", view); if (!box) return;
      if (!tr) { box.innerHTML = `<h2 class="ib-aut-t">🌐 Translation <span class="pill pr-pending">…</span></h2><p class="ib-aut-p">${trErr ? esc(trErr) : "Loading…"}</p>`; return; }
      const age = tr.last_run_at ? Date.now() - new Date(tr.last_run_at).getTime() : Infinity;
      const never = !tr.last_run_at, stale = !never && age > 60 * 60e3, bad = tr.failed > 0;
      const pill = never ? ["pr-pending", "NOT SET UP"] : stale ? ["pr-pending", "NOT RUNNING"] : bad ? ["pr-pending", "NEEDS A LOOK"] : ["pr-verified", "WORKING"];
      box.className = "card ib-tr" + (pill[0] === "pr-verified" ? " ok" : "");
      const lead = never
        ? `Every auto-published article is saved at once in its own language; the other language (Bangla ↔ English) is added automatically a few minutes later by a small helper that runs on GitHub — no paid service, no key. <b>It has not run yet — finish the 2-minute setup below.</b>`
        : stale ? `The helper has not reported for <b>${esc(rel(tr.last_run_at))}</b>. Open GitHub → Actions → “Translate auto-published articles” and look for a red mark, or press <b>Run workflow</b>.`
        : `Every auto-published article is saved at once; the other language is added automatically a few minutes later (checked every few minutes). Readers who choose English or Bangla get a full article.`;
      box.innerHTML = `<h2 class="ib-aut-t">🌐 Translation <span class="pill ${pill[0]}">${pill[1]}</span></h2>
        <p class="ib-aut-p">${lead}</p>
        <div class="ib-aut-panel">
          <div class="ib-aut-stats ib-tr-stats"><div><b>${fmtN(tr.waiting || 0)}${tr.capped ? "+" : ""}</b><span>Waiting for translation</span></div><div><b>${fmtN(tr.failed || 0)}</b><span>Could not be translated yet</span></div></div>
          <div class="ib-aut-row"><span class="ib-aut-lbl">Last run<small>${tr.last_run_at ? esc(rel(tr.last_run_at)) + " — " + fmtN(tr.last_done || 0) + " translated, " + fmtN(tr.last_failed || 0) + " failed" : "Never"}</small></span><span class="ib-tr-btns"><button type="button" class="b b-line b-sm" id="tr-refresh">↻ Refresh</button>${tr.failed > 0 ? `<button type="button" class="b b-orange b-sm" id="tr-retry">Try failed again</button>` : ""}</span></div>
          ${tr.last_note ? `<div class="ib-aut-last">${esc(tr.last_note)}</div>` : ""}
        </div>
        ${isOwner ? `<details class="ib-tr-setup"${never || stale ? " open" : ""}><summary>Setup (one time) — GitHub key</summary>
          <ol class="ib-tr-steps">
            <li>Press <b>Show &amp; copy key</b> below.</li>
            <li>Open <a href="${GH}/settings/secrets/actions/new" target="_blank" rel="noopener">GitHub → New repository secret</a>. Name: <code>TRANSLATE_TOKEN</code> · Secret: paste the key · Add secret.</li>
            <li>Open <a href="${GH}/actions/workflows/translate.yml" target="_blank" rel="noopener">Actions → Translate auto-published articles</a> → <b>Run workflow</b>. After that it keeps running by itself, about every 5 minutes.</li>
          </ol>
          <div class="ib-tr-key"><button type="button" class="b b-line b-sm" id="tr-tok">🔑 Show &amp; copy key</button><code id="tr-tokv" hidden></code></div>
          <p class="muted ib-tr-warn">Keep the key private — it only lets the helper hand translations to this site. The page you are reading is the only place that shows it.</p>
        </details>` : ""}`;
    };
    const loadTr = async () => {
      try { tr = must(await sb.rpc("admin_translate_status")) || {}; trErr = ""; } catch (e) { tr = null; trErr = "Could not load the translation status (" + errMsg(e) + ")."; }
      drawTr();
    };
    view.addEventListener("click", (e) => {
      if (e.target.closest("#tr-refresh")) { const b = e.target.closest("#tr-refresh"); return busy(b, loadTr); }
      if (e.target.closest("#tr-retry")) { const b = e.target.closest("#tr-retry"); return busy(b, async () => { const n = must(await sb.rpc("admin_translate_retry")); toast(`${n || 0} article${n === 1 ? "" : "s"} will be tried again at the next run`, "ok"); await loadTr(); }); }
      if (e.target.closest("#tr-tok")) { const b = e.target.closest("#tr-tok"); return busy(b, async () => {
        const t = must(await sb.rpc("admin_translate_token")); const v = $("#tr-tokv", view); if (v && t) { v.hidden = false; v.textContent = t; }
        let ok = false; try { ok = await copyText(t); } catch (x) { /* shown on screen anyway */ }
        toast(ok === false ? "Key shown — select and copy it" : "Key copied ✓ — paste it into GitHub", "ok");
      }); }
    });
    const TOPICS = (window.VOSB && window.VOSB.categories) || [];
    const topicOpts = (cur) => `<option value="">(no default topic)</option>` + TOPICS.map((c) => `<option value="${esc(c.id)}"${c.id === cur ? " selected" : ""}>${c.icon} ${esc(c.en)}</option>`).join("");
    const METH = { quintype: "section sitemap", feed: "RSS feed", sitemap: "sitemap" };
    const srcState = (r) => r.last_error ? `<span class="ib-bad">⚠ ${esc(r.last_error)}</span>` : r.last_checked_at ? `<span class="muted">checked ${esc(rel(r.last_checked_at))} · ${fmtN(r.last_found || 0)} stor${r.last_found === 1 ? "y" : "ies"} seen</span>` : `<span class="muted">not checked yet</span>`;
    const drawSrc = () => {
      if (!isOwner) return;
      $("#ib-src", view).innerHTML = `<h2 style="margin:0 0 6px">News sources</h2>
        <p class="muted" style="margin:0 0 10px">Every source below is checked every 30 minutes. Switch one off to stop collecting it (stories already collected stay in the list). <b>Default topic</b> is used when a story gives no clear hint; the system still picks the best topic for each story by itself.</p>
        <div class="ib-slist">${src.map((r) => `<div class="ib-srow${r.active ? "" : " off"}"><label class="ib-sw"><input type="checkbox" data-src="${esc(r.id)}" ${r.active ? "checked" : ""}> <b>${esc(r.label_en || r.section)}</b></label>
          <span class="muted ib-surl">${esc(r.host || r.site)}${esc(r.method === "quintype" ? "/" + r.section : r.path_prefix || "")} · ${esc(METH[r.method] || r.method)}</span>
          <select class="sel ib-stopic" data-stopic="${esc(r.id)}" aria-label="Default topic for ${esc(r.label_en || r.section)}">${topicOpts(r.topic)}</select>${srcState(r)}</div>`).join("")}</div>
        <h3 style="margin:18px 0 4px">Add a news source</h3>
        <p class="muted" style="margin:0 0 8px">Paste the address of a news website or of one of its sections, for example <code>https://www.example.com/business</code>. The system finds out by itself how to read it (RSS feed or sitemap), shows you a preview, and from then on collects its new stories and prepares ready drafts just like the Prothom Alo sections. Only public pages are read, and a website's robots.txt is respected.</p>
        <div class="ib-add"><input class="inp" id="sa-url" type="url" inputmode="url" autocomplete="off" autocapitalize="off" placeholder="https://…" aria-label="News website or section address"><button type="button" class="b b-orange b-sm" id="sa-check">Check this website</button></div>
        <div id="sa-out" aria-live="polite"></div>`;
    };
    let saRes = null;
    const drawSa = () => {
      const box = $("#sa-out", view); if (!box) return;
      if (!saRes) { box.innerHTML = ""; return; }
      if (!saRes.ok) { box.innerHTML = `<div class="msg err">${esc(saRes.error || "This website could not be checked.")}</div>`; return; }
      const o = saRes.options || [];
      box.innerHTML = `<div class="ib-sa"><p style="margin:0 0 8px"><b>${esc(saRes.host)}${esc(saRes.path_prefix || "")}</b> can be read automatically.</p>
        ${o.map((x, i) => `<label class="ib-opt"><input type="radio" name="sa-opt" value="${i}" ${i === 0 ? "checked" : ""}> <span><b>${esc(METH[x.method] || x.method)}</b> — ${fmtN(x.count)} recent stor${x.count === 1 ? "y" : "ies"}${x.path_prefix ? ` under <code>${esc(x.path_prefix)}</code>` : ""}<br><span class="muted">${esc(x.note || "")}</span>
          ${x.trial ? `<br>${x.trial.ok ? `<span class="ib-good">✓ The article text can be read automatically (about ${fmtN(x.trial.words)} words, ${fmtN(x.trial.pictures)} picture${x.trial.pictures === 1 ? "" : "s"} in a test story).</span>` : `<span class="ib-bad">⚠ Headlines and links will be collected, but the article text could not be read in a test${x.trial.note ? " (" + esc(x.trial.note) + ")" : ""}. Ready drafts may be empty; you can still paste the text yourself.</span>`}` : ""}
          <ul class="ib-samp">${(x.sample || []).map((t) => `<li><a href="${esc(t.url)}" target="_blank" rel="noopener noreferrer">${esc(t.title)}</a></li>`).join("")}</ul></span></label>`).join("")}
        <div class="ib-add2"><label class="fld"><span>Name shown in the inbox</span><input class="inp" id="sa-label" maxlength="80" value="${esc(saRes.label_en || "")}"></label>
          <label class="fld"><span>Default topic</span><select class="sel" id="sa-topic">${topicOpts(saRes.topic)}</select></label></div>
        <p class="muted" style="margin:6px 0 10px">${saRes.topic_fit === "weak" ? "The topic could not be guessed from the sample — please choose one." : "Default topic suggested from the sample headlines."} Each story still gets its own best-fitting topic automatically.</p>
        <button type="button" class="b b-orange" id="sa-add">Add this source</button></div>`;
    };
    const drawCtl = () => {
      $("#ib-st", view).innerHTML = [["new", "New"], ["duplicate", "Duplicates"], ["used", "Used"], ["skipped", "Skipped"]].map(([k, l]) => `<button type="button" data-st="${k}" class="${inb.status === k ? "on" : ""}">${l} <span class="ib-n">${fmtN(counts[k] || 0)}</span></button>`).join("");
      $("#ib-sec", view).innerHTML = [["all", "All sections"], ...src.map((r) => [r.section, r.label_en || r.section])].map(([k, l]) => `<button type="button" data-sec="${esc(k)}" class="ib-chip${inb.section === k ? " on" : ""}">${esc(l)}</button>`).join("");
    };
    const drawBulk = () => {
      const n = sel.size; const box = $("#ib-bulk", view);
      box.innerHTML = n ? `<div class="ib-bulk"><b>${n} selected</b>${inb.status !== "skipped" ? `<button type="button" class="b b-line b-sm" data-ib="bulk-skipped">Skip</button>` : ""}${inb.status !== "used" ? `<button type="button" class="b b-line b-sm" data-ib="bulk-used">Mark used</button>` : ""}${inb.status !== "new" ? `<button type="button" class="b b-line b-sm" data-ib="bulk-new">Move back to New</button>` : ""}<button type="button" class="b b-line b-sm" data-ib="clear">Clear</button></div>` : "";
    };
    const dupLine = (r) => !r.dup_kind || !r.dup_post_id ? "" : r.dup_kind === "same_link"
      ? `<div class="ib-dup same">Already on your site: <a href="#/edit/${esc(r.dup_post_id)}">${esc(r.dup_title || "open article")}</a></div>`
      : `<div class="ib-dup">⚠ Similar to your article: <a href="#/edit/${esc(r.dup_post_id)}">${esc(r.dup_title || "open article")}</a> <span class="muted">(${Math.round(Number(r.dup_score || 0) * 100)}% match)</span></div>`;
    const autoLine = (r) => r.auto_post_id ? `<div class="ib-dup same">🤖 Published automatically — <a href="#/edit/${esc(r.auto_post_id)}">open the article</a>${r.auto_note ? ` <span class="muted">(${esc(r.auto_note)})</span>` : ""}</div>`
      : r.auto_note && r.status === "new" ? `<div class="ib-dup">⚠ ${esc(r.auto_note)} <span class="muted">You can still use Review &amp; publish.</span></div>` : "";
    const prepPill = (r) => r.status === "duplicate" ? `<span class="pill pr-cancelled">Duplicate</span>` : r.draft_ready ? `<span class="pill pr-verified">✅ Ready</span>`
      : r.prep_note && /^Could not/.test(r.prep_note) ? `<span class="pill pr-rejected" title="${esc(r.prep_note)}">Could not prepare</span>` : r.status === "new" ? `<span class="pill pr-pending">Preparing…</span>` : "";
    const row = (r) => `<div class="ib-row${r.status === "duplicate" ? " dupe" : ""}" data-id="${esc(r.id)}">
      <label class="ib-ck"><input type="checkbox" data-sel="${esc(r.id)}" ${sel.has(r.id) ? "checked" : ""} aria-label="Select this story"></label>
      ${r.image_url ? `<img class="ib-img" src="${esc(r.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.style.visibility='hidden'">` : `<div class="ib-img"></div>`}
      <div class="ib-main"><a class="ib-t" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.title || "(headline still loading — open the link)")}</a>
        <div class="ib-meta">${prepPill(r)}<span class="pill pr-confirmed">${esc(secName(r.section))}</span>${r.subsection ? `<span class="muted">${esc(r.subsection)}</span>` : ""}${r.published_at ? `<span class="muted">${esc(fmtDT(r.published_at))}</span>` : ""}${r.handled_by ? `<span class="muted">· ${esc(r.status)} by ${esc(r.handled_by)}</span>` : ""}</div>${dupLine(r)}${autoLine(r)}</div>
      <div class="ib-act">${r.status === "new" || r.status === "skipped" ? `<button type="button" class="b b-orange b-sm" data-ib="write">✍ Review &amp; publish</button>` : ""}${r.status === "new" ? `<button type="button" class="b b-line b-sm" data-ib="skip">Skip</button>` : r.status === "duplicate" ? `<button type="button" class="b b-line b-sm" data-ib="back">Not a duplicate — move to New</button>` : `<button type="button" class="b b-line b-sm" data-ib="back">Move back to New</button>`}</div></div>`;
    const drawList = () => {
      $("#ib-list", view).innerHTML = rows.length ? `<label class="ib-all"><input type="checkbox" id="ib-all" ${rows.every((r) => sel.has(r.id)) ? "checked" : ""}> Select all shown</label>` + rows.map(row).join("")
        : `<div class="card"><p class="muted" style="margin:0">${inb.q ? "No story matches this search." : inb.ready ? "No ready draft in this list yet — they are prepared one by one, about one a minute." : inb.status === "new" ? "Nothing new to review. 🎉 New stories appear here automatically." : "Nothing here."}</p></div>`;
      $("#ib-more", view).innerHTML = total > rows.length ? `<div style="text-align:center;margin:12px 0"><button type="button" class="b b-line" data-ib="more">Show more (${fmtN(total - rows.length)} left)</button></div>` : "";
      drawBulk();
    };
    async function load() {
      const filt = (r) => { r = inb.section !== "all" ? r.eq("section", inb.section) : r; r = inb.ready ? r.eq("draft_ready", true) : r; const t = inb.q.trim().replace(/[%_,()\\]/g, " ").trim(); return t ? r.ilike("title", "%" + t + "%") : r; };
      const cnt = (st) => filt(sb.from("news_inbox").select("id", { count: "exact", head: true }).eq("status", st));
      try {
        const [m, a, b, c, d] = await Promise.all([
          filt(sb.from("news_inbox").select("id,section,subsection,url,title,image_url,published_at,status,handled_by,draft_ready,prep_note,dup_kind,dup_title,dup_post_id,dup_score,auto_post_id,auto_note", { count: "exact" }).eq("status", inb.status)).order("published_at", { ascending: false, nullsFirst: false }).range(0, inb.n - 1),
          cnt("new"), cnt("used"), cnt("skipped"), cnt("duplicate")]);
        if (m.error) throw new Error(errMsg(m.error));
        rows = m.data || []; total = m.count || rows.length; counts = { new: a.count || 0, used: b.count || 0, skipped: c.count || 0, duplicate: d.count || 0 };
      } catch (e) { toast(errMsg(e), "err"); }
      if (!view.isConnected) return;
      [...sel].forEach((id) => { if (!rows.some((r) => r.id === id)) sel.delete(id); });
      drawCtl(); drawList();
      inboxCount().then((n) => $$("[data-badge='inbox']").forEach((x) => { x.hidden = !n; x.textContent = n > 99 ? "99+" : String(n); }));
    }
    const setStatus = (ids, st) => busy(null, async () => { must(await sb.rpc("news_inbox_set", { p_ids: ids, p_status: st })); ids.forEach((i) => sel.delete(i)); await load(); });

    drawRun(); drawAuto(); drawTr(); drawSrc(); drawCtl(); loadAuto(); loadTr(); await load();

    view.addEventListener("click", (e) => {
      const st = e.target.closest("[data-st]"); if (st) { inb.status = st.dataset.st; inb.n = 50; sel.clear(); return load(); }
      const sc = e.target.closest("[data-sec]"); if (sc) { inb.section = sc.dataset.sec; inb.n = 50; sel.clear(); return load(); }
      if (e.target.closest("#ib-check")) { const b = e.target.closest("#ib-check"); return busy(b, async () => {
        b.textContent = "Checking…";
        const { data, error } = await sb.functions.invoke("news-collect", { body: {} });
        let r = data; if (error && !r) { try { r = await error.context.json(); } catch (x) { r = { ok: false, error: errMsg(error) }; } }
        b.textContent = "🔄 Check now";
        if (!r || !r.ok) throw new Error(r && r.error === "Not allowed" ? "Your sign-in has expired. Sign out, sign in again, then press Check now." : (r && r.error) || "The check did not answer. Try again in a minute.");
        toast(r.skipped ? "Already checked a moment ago" : `Checked — ${r.added || 0} new ${r.added === 1 ? "story" : "stories"}`, "ok");
        const rr = await sb.from("news_run").select("*").eq("id", 1).maybeSingle(); if (rr.data) run = rr.data; drawRun(); await load();
      }).finally(() => { b.textContent = "🔄 Check now"; }); }
      if (e.target.closest("#sa-check")) { const b = e.target.closest("#sa-check"); return busy(b, async () => {
        const url = ($("#sa-url", view).value || "").trim(); if (!url) throw new Error("Paste a website or section address first.");
        b.textContent = "Checking… up to a minute"; saRes = null; $("#sa-out", view).innerHTML = `<p class="muted">Looking for the website's feed or sitemap and reading a test story…</p>`;
        const { data, error } = await sb.functions.invoke("news-source-check", { body: { url } });
        let r = data; if (error && !r) { try { r = await error.context.json(); } catch (x) { r = { ok: false, error: errMsg(error) }; } }
        saRes = r || { ok: false, error: "The check did not answer. Try again." }; drawSa();
      }).finally(() => { b.textContent = "Check this website"; }); }
      if (e.target.closest("#sa-add")) { const b = e.target.closest("#sa-add"); return busy(b, async () => {
        if (!saRes || !saRes.ok) return;
        const pick = $("input[name=sa-opt]:checked", view); const x = (saRes.options || [])[pick ? Number(pick.value) : 0]; if (!x) throw new Error("Choose how to read this website.");
        const label = ($("#sa-label", view).value || "").trim() || saRes.label_en || saRes.host;
        must(await sb.rpc("news_source_add", { p_host: saRes.host, p_method: x.method, p_feed_url: x.feed_url, p_path_prefix: x.path_prefix || "", p_label_en: label, p_label_bn: null, p_topic: $("#sa-topic", view).value || null }));
        src = must(await sb.from("news_sources").select("*").order("section")) || [];
        saRes = null; drawSrc(); drawCtl(); toast("Source added ✓ — collecting its stories now", "ok");
        try { const { data: d2, error: e2 } = await sb.functions.invoke("news-collect", { body: {} }); let r2 = d2; if (e2 && !r2) { try { r2 = await e2.context.json(); } catch (x2) { r2 = null; } }
          if (r2 && r2.ok && !r2.skipped) toast(`${r2.added || 0} new ${r2.added === 1 ? "story" : "stories"} found`, "ok"); } catch (x3) { /* the schedule will collect them */ }
        const rr = await sb.from("news_run").select("*").eq("id", 1).maybeSingle(); if (rr.data) run = rr.data; drawRun();
        src = must(await sb.from("news_sources").select("*").order("section")) || src; drawSrc(); await load();
      }); }
      if (e.target.closest("#ib-csv")) {
        const q = (v) => { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
        const head = ["Headline", "Section", "Subsection", "Published (Dhaka)", "Status", "Link"];
        const out = [head.map(q).join(",")].concat(rows.map((r) => [r.title, secName(r.section), r.subsection, r.published_at ? fmtDT(r.published_at) : "", r.status, r.url].map(q).join(",")));
        const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + out.join("\r\n")], { type: "text/csv;charset=utf-8" })); a.download = `news-inbox-${inb.status}-${dhaka()}.csv`; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); return;
      }
      const b = e.target.closest("[data-ib]"); if (!b) return;
      const rowEl = b.closest(".ib-row"), id = rowEl && rowEl.dataset.id, a = b.dataset.ib;
      if (a === "more") { inb.n += 50; return load(); }
      if (a === "clear") { sel.clear(); drawList(); return; }
      if (a === "skip") return setStatus([id], "skipped");
      if (a === "back") return setStatus([id], "new");
      if (a === "write") { const r = rows.find((x) => x.id === id); if (!r) return; return busy(b, async () => {
        let ready = !!r.draft_ready;
        if (!ready) {   /* not prepared yet (or the background run failed): prepare this one right now */
          b.textContent = "Preparing…";
          try { const { data, error } = await sb.functions.invoke("news-prepare", { body: { id } }); let o = data; if (error && !o) { try { o = await error.context.json(); } catch (x) { o = null; } } ready = !!(o && o.ready); } catch (x) { ready = false; }
          b.textContent = "✍ Review & publish";
        }
        try { sessionStorage.removeItem("vosb-imp-url"); sessionStorage.removeItem("vosb-imp-draft"); sessionStorage.setItem(ready ? "vosb-imp-draft" : "vosb-imp-url", ready ? id : r.url); }
        catch (x) { /* storage blocked: copy the link instead */ copyText(r.url); toast("Link copied — paste it into “Import from a link”", "ok"); }
        if (r.status === "new") await sb.rpc("news_inbox_set", { p_ids: [id], p_status: "used" });
        if (!ready) toast("The ready draft could not be made, so the link is filled in — press “Import article”.", "ok");
        location.hash = "#/edit/new";
      }); }
      if (a.indexOf("bulk-") === 0) { const st = a.slice(5), ids = [...sel]; if (!ids.length) return;
        if (st === "skipped" && ids.length > 5) return modal({ title: "Skip " + ids.length + " stories?", body: "They move to the Skipped list. You can bring them back any time.", ok: "Skip them" }).then((ok) => { if (ok) setStatus(ids, st); });
        return setStatus(ids, st); }
    });
    view.addEventListener("change", (e) => {
      const c = e.target.closest("[data-sel]"); if (c) { c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); const all = $("#ib-all", view); if (all) all.checked = rows.length > 0 && rows.every((r) => sel.has(r.id)); return drawBulk(); }
      if (e.target.id === "ib-all") { rows.forEach((r) => (e.target.checked ? sel.add(r.id) : sel.delete(r.id))); $$("[data-sel]", view).forEach((x) => { x.checked = e.target.checked; }); return drawBulk(); }
      if (e.target.id === "au-sw") { const sw = e.target, want = sw.checked; (async () => {
        if (want && !(await modal({ title: "Publish new stories automatically?", body: "From now on, every new story that gets a ready draft is published on your website by itself, about a minute later, without anyone reading or rewriting it. Its text and pictures come from the source website, with the source link kept. Duplicates and similar stories are skipped, readers get one push notification at each set time (not one per article; see the Push notifications page), and the daily limit applies. You can switch it off at any time and it stops at once. Only continue if you are allowed to publish content from your sources.", ok: "Turn on auto-publish" }))) { sw.checked = false; return; }
        busy(sw, async () => { try { must(await sb.rpc("news_auto_set", { p_on: want, p_max: null })); toast(want ? "Auto-publish is ON — new stories are published automatically" : "Auto-publish is OFF", "ok"); } catch (er) { sw.checked = !want; throw er; } await loadAuto(); });
      })(); return; }
      if (e.target.id === "au-max") { const sel2 = e.target; return busy(sel2, async () => { must(await sb.rpc("news_auto_set", { p_on: !!run.auto_publish, p_max: Number(sel2.value) })); toast("Daily limit saved", "ok"); await loadAuto(); }); }
      if (e.target.id === "ib-rd") { inb.ready = e.target.checked; inb.n = 50; sel.clear(); return load(); }
      const tp = e.target.closest("[data-stopic]"); if (tp) { const r = src.find((x) => x.id === tp.dataset.stopic); const was = r ? r.topic || "" : ""; return busy(tp, async () => { try { must(await sb.rpc("news_source_edit", { p_id: tp.dataset.stopic, p_label_en: null, p_topic: tp.value || null })); if (r) r.topic = tp.value || null; toast("Default topic saved", "ok"); } catch (er) { tp.value = was; throw er; } }); }
      const sw = e.target.closest("[data-src]"); if (sw) { const was = !sw.checked; busy(sw, async () => { try { must(await sb.rpc("news_source_set", { p_id: sw.dataset.src, p_active: sw.checked })); const r = src.find((x) => x.id === sw.dataset.src); if (r) r.active = sw.checked; toast(sw.checked ? "Section switched on" : "Section switched off", "ok"); } catch (er) { sw.checked = was; throw er; } }); }
    });
    let qt; view.addEventListener("input", (e) => { if (e.target.id !== "ib-q") return; clearTimeout(qt); qt = setTimeout(() => { inb.q = e.target.value; inb.n = 50; load(); }, 350); });
  }

  function render(h, view) {
    if (h === "today") return viewToday(view);
    if (h === "search" || h.indexOf("search/") === 0) return viewSearch(view, decodeURIComponent(h.slice(7)));
    if (h === "activity") return viewActivity(view);
    if (h === "team") return viewTeam(view);
    if (h === "backup") return viewBackup(view);
    if (h === "inbox") return viewInbox(view);
    if (h === "limits") return viewLimits(view);
  }
  async function todayCount() { try { const t = must(await sb.rpc("admin_today")) || {}; return ["pr_payments", "listing_payments", "quotes", "new_orders", "applications", "valuations", "delete_requests", "investor_new", "deals", "followups_due", "comp_review", "comp_payments", "comp_changes", "comp_held", "comp_mail_failed"].reduce((n, k) => n + Number(t[k] || 0), 0); } catch (e) { return 0; } }
  return { handles, render, crmLoad, crmPanel: panel, crmBadge: badge, bindCrm, todayCount, inboxCount };
};
