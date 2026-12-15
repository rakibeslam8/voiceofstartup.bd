/* Voice of Startup Bangladesh — admin: National Startup Competition control centre.
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_COMP(context) once and delegates these routes:
     comp (all batches) · comp/settings (certificate signatory, default form + judging criteria) ·
     comp/<batch id>[/overview|form|apps|voting|judging|results|certs]
   Security: this file is only a UI. Every read/write is checked by the database: batches, form fields and criteria are written directly
   (row-level security allows only the admin); applications, payments, votes, marks, results and certificates change ONLY through the
   admin_comp_* functions, which check is_admin() themselves. Nothing is hard-deleted: fields/criteria are hidden, votes are voided,
   certificates are revoked — all can be restored. */
window.VOSB_ADMIN_COMP = function (X) {
  "use strict";
  const { sb, esc, toast, modal, copyText, fmtDT, fmtD, fmtN, $, $$, fetchAll: fetchAllRaw } = X;

  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const fetchAll = async (make) => must(await fetchAllRaw(make)) || [];   // the admin helper returns {data, error}: unwrap it, throw on error
  const rpc = async (name, args) => must(await sb.rpc(name, args || {}));
  const bdt = (n) => (n === null || n === undefined || n === "" ? "—" : "৳" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 }));
  const num = (v) => { v = String(v == null ? "" : v).replace(/[,\s]/g, ""); if (v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : NaN; };
  const toLocal = (iso) => (iso ? new Date(new Date(iso).getTime() + 6 * 3600e3).toISOString().slice(0, 16) : "");      // Bangladesh time (UTC+6) for <input type=datetime-local>
  const fromLocal = (s) => (s ? new Date(s + ":00+06:00").toISOString() : null);
  const dOnly = (iso) => (iso ? String(iso).slice(0, 10) : "");
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const safeHref = (u) => { u = String(u == null ? "" : u).trim(); return /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : "#"; };
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  const csvCell = (v) => { v = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  function downloadCsv(name, rows) {
    const blob = new Blob(["﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const u = URL.createObjectURL(blob), a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
  }

  const STAGES = [["draft", "Draft", "Hidden — only you see it."], ["announced", "Announced", "Public sees the batch and dates, but cannot apply yet."], ["applying", "Applications open", "Founders can apply (within the apply dates)."],
    ["reviewing", "Preliminary selection", "Round 1. Applications closed. You review and approve, then choose who goes to the final (Applications tab → Preliminary selection). Decisions are saved quietly; the applicants are told when you press “Publish preliminary results” in the Updates tab (automatic from Final · Voting)."], ["voting", "Final · Voting", "Round 2. Only startups selected for the final go public; people can vote (within the vote dates)."],
    ["pitching", "Final · Pitch round", "Voting closed for new votes; you hold the pitches and enter marks for the finalists. Marks become visible if “marks public” is on."],
    ["results", "Results", "Winners shown. Certificates are created automatically for every approved founder and team member — also those not selected for the final (participation certificate)."], ["closed", "Closed", "Finished. Everything stays visible; nothing new."]];
  const STG_L = Object.fromEntries(STAGES.map((s) => [s[0], s[1]]));
  const SEASONS = { spring: ["Spring", "স্প্রিং", "SP", "🌱"], summer: ["Summer", "সামার", "SU", "☀️"], fall: ["Fall", "ফল", "FA", "🍂"] };
  const TIERS = { alpha: ["Alpha", "আলফা", "A"], bravo: ["Bravo", "ব্রাভো", "B"] };
  const APP_ST = { draft: "Draft", submitted: "Submitted", under_review: "Under review", changes_requested: "Changes asked", approved: "Approved", waitlist: "Waiting list", rejected: "Rejected", withdrawn: "Withdrawn" };
  const PRE_ST = { pending: "Preliminary: to decide", selected: "Selected for final ⭐", not_selected: "Not selected" }, PRE_CLS = { pending: "cm-wait", selected: "cm-ok", not_selected: "cm-off" };
  const APP_CLS = { draft: "cm-off", submitted: "cm-wait", under_review: "cm-wait", changes_requested: "cm-warn", approved: "cm-ok", waitlist: "cm-warn", rejected: "cm-bad", withdrawn: "cm-off" };
  const PAY_ST = { none: "Unpaid", pending: "Check payment", verified: "Paid", rejected: "Payment rejected", waived: "Fee waived" };
  const PAY_CLS = { none: "cm-off", pending: "cm-wait", verified: "cm-ok", rejected: "cm-bad", waived: "cm-ok" };
  const RES_L = { pending: "Not decided", participant: "Participant", finalist: "Finalist", winner: "Winner" };
  const PRIZES = [["media", "Media coverage"], ["seed_funding", "Seed funding"], ["direct_funding", "Direct funding"], ["mixed", "Funding + media"], ["other", "Other support"]];
  const FTYPES = [["text", "Short text"], ["textarea", "Long text"], ["select", "Dropdown (one choice)"], ["radio", "Buttons (one choice)"], ["multiselect", "Tick boxes (many choices)"], ["checkbox", "Yes / agree box"], ["number", "Number"], ["url", "Web link"], ["email", "Email"], ["phone", "Phone number"], ["date", "Date"], ["image", "Image upload"], ["team", "Team members list"], ["division", "Division (Bangladesh)"], ["district", "District (Bangladesh)"]];
  const FSECT = [["startup", "Your startup"], ["founder", "Founder & contact"], ["traction", "Business & progress"], ["extra", "More"]];
  const pill = (cls, t) => `<span class="pill ${esc(cls)}">${esc(t)}</span>`;
  const head = (title, extra) => `<div class="page-h"><h1>${esc(title)}</h1>${extra || ""}</div>`;
  const dhakaToday = () => new Date(Date.now() + 6 * 3600e3).toISOString().slice(0, 10);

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
  function dialog({ title, html, ok = "Save", wide = false, onSave, onOpen, noSave = false }) {
    return new Promise((resolve) => {
      const bg = document.createElement("div");
      bg.className = "modal-bg";
      bg.innerHTML = `<form class="modal pr-modal${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}" novalidate><div class="pr-mh"><h2>${esc(title)}</h2><button type="button" class="pr-mx" data-x="0" aria-label="Close">✕</button></div><div class="pr-mbody">${html}</div>
        <div class="msg err" hidden></div>
        <div class="acts"><button type="button" class="b b-line" data-x="0">${noSave ? "Close" : "Cancel"}</button>${noSave ? "" : `<button type="submit" class="b b-orange">${esc(ok)}</button>`}</div></form>`;
      const done = (v) => { bg.remove(); document.removeEventListener("keydown", key); resolve(v); };
      const key = (e) => { if (e.key === "Escape") done(false); };
      bg.addEventListener("mousedown", (e) => { if (e.target === bg) bg._down = true; });
      bg.addEventListener("click", (e) => { if ((e.target === bg && bg._down) || e.target.closest("[data-x='0']")) done(false); bg._down = false; const c = e.target.closest("[data-copyv]"); if (c) copyText(c.dataset.copyv).then(() => toast("Copied", "ok")); });
      bg.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (noSave) return;
        const m = bg.querySelector(".msg"), sbtn = bg.querySelector("[type=submit]");
        m.hidden = true; sbtn.disabled = true;
        try { await onSave(bg); done(true); } catch (er) { m.hidden = false; m.textContent = errMsg(er); sbtn.disabled = false; }
      });
      document.addEventListener("keydown", key);
      document.body.appendChild(bg);
      if (onOpen) onOpen(bg, done);
      const first = bg.querySelector("input:not([type=hidden]):not([disabled]):not([type=checkbox]),select,textarea"); if (first && !noSave) first.focus();
    });
  }
  const val = (bg, id) => { const el = bg.querySelector("#" + id); return el ? (el.type === "checkbox" ? el.checked : el.value.trim()) : ""; };
  const fld = (id, label, inner, hint) => `<div class="fld"><label for="${id}">${esc(label)}${hint ? ` <span class="hint">${hint}</span>` : ""}</label>${inner}</div>`;
  const inp = (id, v, extra) => `<input class="inp" id="${id}" value="${esc(v == null ? "" : v)}" ${extra || ""}>`;
  const txt = (id, v, rows, max) => `<textarea class="txt" id="${id}" rows="${rows || 3}" maxlength="${max || 1000}">${esc(v == null ? "" : v)}</textarea>`;
  const sel = (id, opts, cur) => `<select class="sel" id="${id}">${opts.map(([v, t]) => `<option value="${esc(v)}"${String(cur) === String(v) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`;
  const chk = (id, label, on) => `<label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="${id}"${on ? " checked" : ""}> ${esc(label)}</label>`;
  const two = (a, b) => `<div class="cm-two">${a}${b}</div>`;

  /* phones: keep the active sub-tab in view (the tab bar scrolls sideways) */
  (function () {
    if (!window.MutationObserver) return;
    new MutationObserver(() => { const t = document.querySelector("#view .co-tabs a.on"); if (t && !t.dataset.sc) { t.dataset.sc = "1"; try { t.scrollIntoView({ inline: "nearest", block: "nearest" }); } catch (e) { /* old browser */ } } }).observe(document.body, { childList: true, subtree: true });
  })();

  /* ---------------- shared data ---------------- */
  let batchCache = null;
  async function loadBatches(force) {
    if (!force && batchCache) return batchCache;
    batchCache = must(await sb.from("comp_batches").select("*").order("starts_on", { ascending: true })) || [];
    return batchCache;
  }
  const batchRow = async (id) => { const l = await loadBatches(true); return l.find((b) => b.id === id) || null; };

  /* ---------------- sub-tabs ---------------- */
  const BTABS = [["overview", "Overview"], ["updates", "Updates"], ["form", "Application form"], ["apps", "Applications"], ["voting", "Voting"], ["judging", "Judging"], ["results", "Results"], ["certs", "Certificates"]];
  const tabsBar = (id, active, counts) => `<div class="co-tabs" role="tablist" aria-label="Competition">
    <a href="#/comp" role="tab">← All batches</a>${BTABS.map(([k, t]) => `<a href="#/comp/${esc(id)}/${k}" role="tab" class="${k === active ? "on" : ""}" ${k === active ? 'aria-selected="true"' : ""}>${esc(t)}${counts && counts[k] ? `<i>${esc(counts[k])}</i>` : ""}</a>`).join("")}</div>`;
  const TOPT = [["batches", "#/comp", "Batches"], ["customers", "#/comp/customers", "Customers"], ["payments", "#/comp/payments", "Payments & revenue"], ["coupons", "#/comp/coupons", "Coupons"], ["settings", "#/comp/settings", "Settings & defaults"], ["trash", "#/comp/trash", "Trash"]];   // Trash is always the LAST tab
  const topTabs = (active) => `<div class="co-tabs" role="tablist" aria-label="Competition">${TOPT.map(([k, h, t]) => `<a href="${h}" role="tab" class="${active === k ? "on" : ""}" ${active === k ? 'aria-selected="true"' : ""}>${esc(t)}</a>`).join("")}</div>`;

  /* ---------------- attention badge (applications waiting + payments to check) ---------------- */
  let attn = null, attnAt = 0;
  async function attention(force) {
    if (!force && attn !== null && Date.now() - attnAt < 8000) return attn;
    try {
      const [a, p] = await Promise.all([sb.from("comp_applications").select("id", { count: "exact", head: true }).in("status", ["submitted", "under_review"]), sb.from("comp_applications").select("id", { count: "exact", head: true }).eq("pay_status", "pending").in("status", ["submitted", "under_review", "changes_requested", "approved", "waitlist"])]);
      attn = { review: a.count || 0, pay: p.count || 0 }; attn.total = attn.review + attn.pay; attnAt = Date.now();
    } catch (e) { /* keep last numbers */ }
    return attn;
  }
  async function refreshBadges(force) {
    const a = await attention(force), n = a ? a.total : 0;
    $$("[data-badge='comp']").forEach((b) => { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); });
  }

  /* ================================================================= BATCHES LIST ================================================================= */
  const stagePill = (b) => pill(b.stage === "applying" || b.stage === "voting" ? "live" : b.stage === "draft" ? "draft" : b.stage === "results" ? "live" : "sched", STG_L[b.stage] || b.stage);
  async function viewBatches(view) {
    bind(view);
    view.innerHTML = head("Competition", `<span class="acts"><button type="button" class="b b-line" data-a="extra">⚡ Extra / urgent batch</button><button type="button" class="b b-orange" data-a="new">➕ New batch</button></span>`) + topTabs("batches") + loadingCard();
    let list, stats = {};
    try {
      list = await loadBatches(true);
      await Promise.all(list.map(async (b) => { try { stats[b.id] = await rpc("admin_comp_stats", { p_batch: b.id }); } catch (e) { stats[b.id] = {}; } }));
    } catch (e) { view.innerHTML = head("Competition") + topTabs("batches") + errorCard(e); return; }
    if (!view.isConnected) return;
    refreshBadges(true);
    const trash = list.filter((b) => b.deleted_at); list = list.filter((b) => !b.deleted_at);
    const sample = list.filter((b) => b.is_sample); list = list.filter((b) => !b.is_sample);
    const yr = {}; list.forEach((b) => (yr[b.year] = yr[b.year] || []).push(b));
    const rowHtml = (b) => { const s = stats[b.id] || {}, by = s.by_status || {}, tr = !!b.deleted_at;
        return `<div class="row pr-row${tr ? " cm-trashed" : ""}"><div class="th co-logo">${b.is_sample ? "🧪" : SEASONS[b.season] ? SEASONS[b.season][3] : "🏆"}</div><div class="ti"><h3>${esc(b.name_en)} <small class="muted">· ${esc(b.code)}</small></h3>
          <div class="meta">${b.is_sample ? pill("sched", "SAMPLE — practice only") : ""}${b.kind === "extra" ? pill("sched", "⚡ Extra batch") : ""}${tr ? pill("draft", "In Trash · " + fmtD(b.deleted_at)) : stagePill(b)}${tr || b.is_sample ? "" : b.published ? pill("live", "Published") : pill("draft", "Not published")}<span>${esc(fmtD(b.starts_on + "T12:00:00+06:00"))} – ${esc(fmtD(b.ends_on + "T12:00:00+06:00"))}</span>${b.is_sample ? "" : `<span>${Number(b.entry_fee) > 0 ? esc(bdt(b.entry_fee)) + " entry" : "Free entry"}</span><span>🏆 ${esc(b.winners_count)} winners</span>`}</div>
          <div class="meta"><span>🚀 ${fmtN(tot(s))} applied</span><span>✅ ${fmtN(by.approved || 0)} approved</span>${!tr && (by.submitted || by.under_review) ? `<span class="cm-hot">🔎 ${fmtN((by.submitted || 0) + (by.under_review || 0))} to review</span>` : ""}${!tr && s.pay_pending ? `<span class="cm-hot">💳 ${fmtN(s.pay_pending)} payments to check</span>` : ""}<span>🗳 ${fmtN(s.votes || 0)} votes</span></div></div>
          <div class="acts">${tr ? `<button type="button" class="b b-orange b-sm" data-a="restore" data-id="${esc(b.id)}">♻️ Restore</button>` : `<a class="b b-orange b-sm" href="#/comp/${esc(b.id)}/overview">Open</a><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(b.id)}">Edit</button>${b.is_sample ? "" : `<button type="button" class="b b-line b-sm" data-a="dup" data-id="${esc(b.id)}" title="Make a new urgent / extra batch copying this one">⚡ Copy as new</button>`}${b.is_sample ? "" : `<a class="b b-line b-sm" href="/competition#/b/${esc(b.slug)}" target="_blank" rel="noopener">View page</a>`}<button type="button" class="b b-ghost b-sm" data-a="trash" data-id="${esc(b.id)}">🗑 Delete</button>`}</div></div>`; };
    const tot = (s, k) => (s && s.by_status ? Object.entries(s.by_status).filter(([st]) => !["draft", "withdrawn"].includes(st)).reduce((a, [, c]) => a + c, 0) : 0);
    view.innerHTML = head("Competition", `<span class="acts"><button type="button" class="b b-line" data-a="extra">⚡ Extra / urgent batch</button><button type="button" class="b b-orange" data-a="new">➕ New batch</button></span>`) + topTabs("batches") + `
      <div class="msg info"><b>How it works:</b> six batches a year (Spring, Summer, Fall × Alpha &amp; Bravo). Need one more in a hurry, or a short one? Press <b>⚡ Extra / urgent batch</b> — it does not use up a yearly slot, you can pick any dates (even 7 days), and it can copy an earlier batch's form, text and fee. Each batch moves through <b>Draft → Announced → Applications → Review → Voting → Pitch → Results</b>. Open a batch to run it. New batches are <b>hidden</b> until you tick “Published”.</div>
      ${sample.length ? `<h2 class="cm-yr">🧪 Sample batch <small class="muted">— for learning, never public</small></h2><div class="rows">${sample.map(rowHtml).join("")}</div>` : ""}
      ${list.length ? Object.keys(yr).sort().map((y) => `<h2 class="cm-yr">${esc(y)}</h2><div class="rows">${yr[y].map(rowHtml).join("")}</div>`).join("")
        : `<div class="card empty"><b>No batches yet</b>Create the first batch with “New batch”.</div>`}
      ${trash.length ? `<p class="muted" style="margin-top:22px">🗑 ${fmtN(trash.length)} batch${trash.length === 1 ? "" : "es"} in the <a href="#/comp/trash">Trash</a> tab (last tab above) — nothing is erased; you can restore them there.</p>` : ""}`;
    const all = list.concat(sample, trash);
    view._h.trash = (btn) => busy(btn, async () => {
      const b = all.find((x) => x.id === btn.dataset.id); if (!b) return;
      if (!(await modal({ title: `Delete “${b.name_en}”?`, body: "The batch moves to Trash and is hidden from the public right away. Nothing is erased for good — you can restore it any time from Trash (last tab of Competition)." + (b.published ? "\n\nIt is published now, so it will disappear from the public site." : ""), ok: "Move to Trash", danger: true }))) return;
      await rpc("admin_comp_batch_trash", { p_batch: b.id, p_trash: true }); batchCache = null; toast("Moved to Trash ✓ — restore it any time from Trash (last tab of Competition).", "ok"); await viewBatches(view);
    });
    view._h.restore = (btn) => busy(btn, async () => {
      const b = all.find((x) => x.id === btn.dataset.id); if (!b) return;
      await rpc("admin_comp_batch_trash", { p_batch: b.id, p_trash: false }); batchCache = null; toast("Restored ✓ — it is not published; tick Published in Edit when ready.", "ok"); await viewBatches(view);
    });
    view._h.new = () => batchForm(null, all).then((ok) => ok && viewBatches(view));
    view._h.extra = () => batchForm(null, all, { extra: true }).then((ok) => ok && viewBatches(view));
    view._h.dup = (btn) => { const src = all.find((x) => x.id === btn.dataset.id); if (src) batchForm(null, all, { extra: true, from: src }).then((ok) => ok && viewBatches(view)); };
    view._h.edit = (b) => batchForm(all.find((x) => x.id === b.dataset.id), all).then((ok) => ok && viewBatches(view));
  }

  /* default dates for a new batch — the same pattern the seeded batches use */
  function defaultsFor(year, season, tier) {
    const m = { spring: tier === "alpha" ? [1, 2] : [3, 4], summer: tier === "alpha" ? [5, 6] : [7, 8], fall: tier === "alpha" ? [9, 10] : [11, 12] }[season];
    const pad = (n) => String(n).padStart(2, "0"), start = `${year}-${pad(m[0])}-01`, last = new Date(Date.UTC(year, m[1], 0)).getUTCDate(), end = `${year}-${pad(m[1])}-${pad(last)}`;
    const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    return { starts_on: start, ends_on: end, apply_start: start + "T00:00", apply_end: add(start, 14) + "T23:59", vote_start: add(start, 20) + "T00:00", vote_end: add(start, 35) + "T23:59", pitch_start: add(start, 38), pitch_end: add(start, 50), result_on: add(end, -3) };
  }
  /* timeline for an extra / urgent batch: N days from a start date — apply 35%, review gap, vote 30%, pitch, results */
  function extraDates(start, days) {
    const add = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
    days = Math.max(5, Math.min(365, Number(days) || 14));
    const aEnd = add(start, Math.max(1, Math.round(days * 0.35))), vStart = add(aEnd, Math.max(1, Math.round(days * 0.1))), vEnd = add(vStart, Math.max(1, Math.round(days * 0.3)));
    const pStart = add(vEnd, 1), pEnd = add(pStart, Math.max(1, Math.round(days * 0.1))), ends = add(pEnd, 1) > add(start, days) ? add(pEnd, 1) : add(start, days);
    return { starts_on: start, ends_on: ends, apply_start: start + "T00:00", apply_end: aEnd + "T23:59", vote_start: vStart + "T00:00", vote_end: vEnd + "T23:59", pitch_start: pStart, pitch_end: pEnd, result_on: ends };
  }
  const DEFAULT_PERK = [{ key: "media", icon: "📣", en: "Media Coverage", bn: "মিডিয়া কভারেজ", d_en: "30K+ new people get to know your startup through articles, graphic posts and video.", d_bn: "আর্টিকেল, গ্রাফিক পোস্ট ও ভিডিওর মাধ্যমে ৩০ হাজার+ নতুন মানুষ আপনার স্টার্টআপকে চিনবে।" }];
  function perkRows(perks) {
    return `<div id="bf-perks" class="cm-perks">${(perks || []).map((p, i) => perkRow(p, i)).join("")}</div><button type="button" class="b b-line b-sm" id="bf-addperk">＋ Add a winner perk</button>`;
  }
  const perkRow = (p) => `<div class="cm-perk" data-perk><div class="cm-two3"><input class="inp" data-pk="icon" value="${esc(p.icon || "🎁")}" maxlength="4" aria-label="Icon"><input class="inp" data-pk="en" value="${esc(p.en || "")}" maxlength="80" placeholder="Title (English)"><input class="inp" data-pk="bn" value="${esc(p.bn || "")}" maxlength="80" placeholder="শিরোনাম (বাংলা)"></div>
    <input class="inp" data-pk="d_en" value="${esc(p.d_en || "")}" maxlength="200" placeholder="Short description (English)"><input class="inp" data-pk="d_bn" value="${esc(p.d_bn || "")}" maxlength="200" placeholder="সংক্ষিপ্ত বিবরণ (বাংলা)"><input type="hidden" data-pk="key" value="${esc(p.key || "")}"><button type="button" class="b b-ghost b-sm cm-rm" data-rmperk>Remove</button></div>`;
  function readPerks(bg) {
    const out = [], seen = new Set();
    $$("[data-perk]", bg).forEach((r) => {
      const g = (k) => (r.querySelector(`[data-pk="${k}"]`) || {}).value || "";
      const en = g("en").trim(), bn = g("bn").trim(); if (!en && !bn) return;
      let key = g("key").trim() || slug(en || bn).slice(0, 28) || "perk"; if (!/^[a-z]/.test(key)) key = "p_" + key; let k2 = key, i = 2; while (seen.has(k2)) k2 = key.slice(0, 26) + "_" + i++; seen.add(k2);
      out.push({ key: k2, icon: g("icon").trim() || "🎁", en: en || bn, bn: bn || en, d_en: g("d_en").trim(), d_bn: g("d_bn").trim() });
    });
    return out;
  }

  function batchForm(b, all, opt) {
    opt = opt || {};
    const isNew = !b, ex = isNew && !!opt.extra, now = new Date(), tpl = opt.from || (all || []).filter((x) => !x.is_sample && !x.deleted_at && x.rules_en && x.kind !== "extra").slice(-1)[0] || {}, exStart = dhakaToday(), exD = ex ? extraDates(exStart, 14) : null, d = isNew ? Object.assign({ year: now.getFullYear() + (now.getMonth() > 8 ? 1 : 0), season: "spring", tier: "alpha", stage: "draft", published: false, entry_fee: 0, prize_kind: "media", winners_count: 10, votes_per_user: 5, judge_weight: 80, vote_weight: 20, scores_public: true, votes_public: true, perks: ex && opt.from ? opt.from.perks || [] : [], entry_fee: tpl.entry_fee != null && ex ? tpl.entry_fee : 0, summary_en: tpl.summary_en, summary_bn: tpl.summary_bn, about_en: tpl.about_en, about_bn: tpl.about_bn, rules_en: tpl.rules_en, rules_bn: tpl.rules_bn, prize_en: tpl.prize_en, prize_bn: tpl.prize_bn }, ex ? Object.assign({ prize_kind: tpl.prize_kind || "media", winners_count: tpl.winners_count || 10, votes_per_user: tpl.votes_per_user || 5, judge_weight: tpl.judge_weight != null ? tpl.judge_weight : 80, vote_weight: tpl.vote_weight != null ? tpl.vote_weight : 20, prize_amount: tpl.prize_amount, max_applications: null, name_en: "Special Batch", name_bn: "বিশেষ ব্যাচ" }, exD) : defaultsFor(now.getFullYear() + (now.getMonth() > 8 ? 1 : 0), "spring", "alpha")) : Object.assign({}, b, { apply_start: toLocal(b.apply_start), apply_end: toLocal(b.apply_end), vote_start: toLocal(b.vote_start), vote_end: toLocal(b.vote_end) });
    const yrs = []; for (let y = new Date().getFullYear(); y <= new Date().getFullYear() + 3; y++) yrs.push([y, String(y)]);
    return dialog({
      title: ex ? "⚡ Extra / urgent batch" : isNew ? "New batch" : "Edit batch — " + b.name_en, ok: isNew ? "Create batch" : "Save changes", wide: true,
      html: `${ex ? `<div class="msg info"><b>Extra / urgent batch.</b> It does <b>not</b> take one of the six yearly slots, so you can make as many as you need, any time. Pick a quick timeline below (or set your own dates), choose which earlier batch to copy the form and judging marks from, then press Create. It stays <b>hidden</b> until you tick “Published”.</div>
        <h3 class="cm-h3">Quick timeline</h3><div class="acts" id="bf-presets">${[[7, "⚡ 1 week"], [14, "2 weeks"], [30, "1 month"], [60, "2 months"]].map((x) => `<button type="button" class="b b-line b-sm" data-preset="${x[0]}">${x[1]}</button>`).join("")}</div>
        <p class="muted" style="font-size:.85rem;margin:6px 0 0">Starts from the “Batch starts” date below (today by default) and fills every date for you — applications, voting, pitches and results. You can still change any date.</p>
        ${fld("bf-from", "Copy the application form & judging marks from", sel("bf-from", [["", "Standard default form"]].concat((all || []).filter((x) => !x.deleted_at).map((x) => [x.id, x.name_en + " · " + x.code])), opt.from ? opt.from.id : (((all || []).filter((x) => !x.is_sample && !x.deleted_at && x.kind !== "extra").slice(-1)[0]) || {}).id || ""), "your own extra fields are copied too")}` : isNew ? `<div class="msg info">The summary, about text, rules and prize line are copied from your latest batch (two-round process) — change them if you want. Pick the year, season and Alpha/Bravo — the names, code, page address and dates are filled in for you. You can change anything before saving. The default application form and judging marks are copied into the new batch.</div>
        <div class="cm-three">${fld("bf-year", "Year", sel("bf-year", yrs, d.year))}${fld("bf-season", "Season", sel("bf-season", Object.entries(SEASONS).map(([k, v]) => [k, v[0] + " (" + (k === "spring" ? "Jan–Apr" : k === "summer" ? "May–Aug" : "Sep–Dec") + ")"]), d.season))}${fld("bf-tier", "Batch", sel("bf-tier", Object.entries(TIERS).map(([k, v]) => [k, v[0]]), d.tier))}</div>` : `<div class="meta cm-id"><span>Code <b>${esc(b.code)}</b></span><span>Address <b>/competition#/b/${esc(b.slug)}</b></span></div>`}
        <h3 class="cm-h3">Names &amp; text</h3>
        ${two(fld("bf-name_en", "Batch name (English)", inp("bf-name_en", d.name_en, 'maxlength="120"')), fld("bf-name_bn", "ব্যাচের নাম (বাংলা)", inp("bf-name_bn", d.name_bn, 'maxlength="120"')))}
        ${two(fld("bf-summary_en", "Short summary (English)", txt("bf-summary_en", d.summary_en, 2, 600), "shown under the title"), fld("bf-summary_bn", "সংক্ষিপ্ত বিবরণ (বাংলা)", txt("bf-summary_bn", d.summary_bn, 2, 600)))}
        ${two(fld("bf-about_en", "About this batch (English)", txt("bf-about_en", d.about_en, 5, 6000), "blank line = new paragraph"), fld("bf-about_bn", "এই ব্যাচ সম্পর্কে (বাংলা)", txt("bf-about_bn", d.about_bn, 5, 6000)))}
        ${two(fld("bf-rules_en", "Rules (English)", txt("bf-rules_en", d.rules_en, 5, 6000), "one rule per line"), fld("bf-rules_bn", "নিয়ম (বাংলা)", txt("bf-rules_bn", d.rules_bn, 5, 6000)))}
        <h3 class="cm-h3">Dates (Bangladesh time)</h3>
        ${two(fld("bf-starts_on", "Batch starts", inp("bf-starts_on", d.starts_on, 'type="date"')), fld("bf-ends_on", "Batch ends", inp("bf-ends_on", d.ends_on, 'type="date"')))}
        ${two(fld("bf-apply_start", "Applications open", inp("bf-apply_start", d.apply_start, 'type="datetime-local"')), fld("bf-apply_end", "Applications close", inp("bf-apply_end", d.apply_end, 'type="datetime-local"')))}
        ${two(fld("bf-vote_start", "Voting opens", inp("bf-vote_start", d.vote_start, 'type="datetime-local"')), fld("bf-vote_end", "Voting closes", inp("bf-vote_end", d.vote_end, 'type="datetime-local"')))}
        <div class="cm-three">${fld("bf-pitch_start", "Pitches start", inp("bf-pitch_start", d.pitch_start, 'type="date"'))}${fld("bf-pitch_end", "Pitches end", inp("bf-pitch_end", d.pitch_end, 'type="date"'))}${fld("bf-result_on", "Results on", inp("bf-result_on", d.result_on, 'type="date"'))}</div>
        <div class="msg info" style="margin-top:0">Dates only <b>limit</b> a stage — the stage itself is changed on the batch Overview page. Applications work only when the stage is “Applications open” <i>and</i> now is inside the dates.</div>
        <h3 class="cm-h3">Entry fee &amp; prize</h3>
        ${two(fld("bf-entry_fee", "Entry fee (৳)", inp("bf-entry_fee", d.entry_fee, 'inputmode="decimal"'), "0 = free"), fld("bf-prize_kind", "Prize type", sel("bf-prize_kind", PRIZES, d.prize_kind)))}
        ${two(fld("bf-prize_en", "Prize text (English)", inp("bf-prize_en", d.prize_en, 'maxlength="600"')), fld("bf-prize_bn", "পুরস্কার (বাংলা)", inp("bf-prize_bn", d.prize_bn, 'maxlength="600"')))}
        ${fld("bf-prize_amount", "Prize money (৳)", inp("bf-prize_amount", d.prize_amount, 'inputmode="decimal"'), "optional")}
        <h3 class="cm-h3">Winners, votes &amp; marks</h3>
        <div class="cm-three">${fld("bf-winners_count", "Number of winners", inp("bf-winners_count", d.winners_count, 'inputmode="numeric"'), "e.g. 10, 20, 30")}${fld("bf-votes_per_user", "Votes per person", inp("bf-votes_per_user", d.votes_per_user, 'inputmode="numeric"'))}${fld("bf-max_applications", "Max applications", inp("bf-max_applications", d.max_applications, 'inputmode="numeric"'), "blank = no limit")}</div>
        ${fld("bf-judge_weight", "Judges' marks count for (%)", inp("bf-judge_weight", d.judge_weight, 'inputmode="numeric"'), "the rest counts for public votes — now: <b id='bf-vw'>" + (100 - Number(d.judge_weight)) + "</b>% votes")}
        ${chk("bf-scores_public", "Show judges' marks to everyone", d.scores_public)}${chk("bf-votes_public", "Show vote counts to everyone", d.votes_public)}
        <h3 class="cm-h3">Winner perks <small class="muted">(shown on the page; you tick them off per winner later)</small></h3>${perkRows(isNew ? [] : d.perks)}
        ${isNew ? `<p class="muted" style="font-size:.85rem">A new batch starts with the 5 standard perks (media coverage, soft launch, certificate, company listing, prizes) — edit them later here.</p>` : ""}
        <h3 class="cm-h3">Visibility</h3>${!isNew && b.is_sample ? `<div class="msg info">This is the <b>Sample batch</b> — it can never be published. It is only for you to practise.</div>` : chk("bf-published", "Published (public can see this batch)", d.published)}
        <p class="muted" style="font-size:.85rem">The public sees a batch only when it is <b>Published</b> <i>and</i> its stage is not <b>Draft</b>. If you tick Published on a Draft batch, it is moved to <b>Announced</b> (“coming soon”) automatically. Later stages (Applications open → … → Closed) are moved on the batch Overview page.</p>`,
      onOpen: (bg) => {
        const g = (id) => bg.querySelector("#" + id);
        const jw = g("bf-judge_weight"); jw.addEventListener("input", () => { const n = num(jw.value); g("bf-vw").textContent = Number.isFinite(n) ? String(100 - n) : "?"; });
        bg.addEventListener("click", (e) => { if (e.target.closest("#bf-addperk")) { $("#bf-perks", bg).insertAdjacentHTML("beforeend", perkRow({})); } const rm = e.target.closest("[data-rmperk]"); if (rm) rm.closest("[data-perk]").remove(); });
        if (ex) {
          bg.addEventListener("click", (e) => { const pb = e.target.closest("[data-preset]"); if (!pb) return; const st0 = g("bf-starts_on").value || dhakaToday(), df = extraDates(st0, Number(pb.dataset.preset)); ["starts_on", "ends_on", "apply_start", "apply_end", "vote_start", "vote_end", "pitch_start", "pitch_end", "result_on"].forEach((k) => { g("bf-" + k).value = df[k]; }); });
        }
        if (isNew && !ex) {
          const auto = () => {
            const y = Number(g("bf-year").value), s = g("bf-season").value, t = g("bf-tier").value, df = defaultsFor(y, s, t);
            g("bf-name_en").value = `${SEASONS[s][0]} ${TIERS[t][0]} Batch`; g("bf-name_bn").value = `${SEASONS[s][1]} ${TIERS[t][1]} ব্যাচ`;
            ["starts_on", "ends_on", "apply_start", "apply_end", "vote_start", "vote_end", "pitch_start", "pitch_end", "result_on"].forEach((k) => { g("bf-" + k).value = df[k]; });
          };
          ["bf-year", "bf-season", "bf-tier"].forEach((id) => g(id).addEventListener("change", auto)); auto();
        }
      },
      onSave: async (bg) => {
        const g = (id) => val(bg, id), nn = (id, label, lo, hi) => { const v = num(g(id)); if (Number.isNaN(v) || v == null || v < lo || v > hi) throw new Error(`${label}: enter a number from ${lo} to ${hi}.`); return v; };
        const jw = nn("bf-judge_weight", "Judges' marks %", 0, 100), mx = g("bf-max_applications") === "" ? null : nn("bf-max_applications", "Max applications", 1, 100000);
        const row = { name_en: g("bf-name_en"), name_bn: g("bf-name_bn"), summary_en: g("bf-summary_en") || null, summary_bn: g("bf-summary_bn") || null, about_en: g("bf-about_en") || null, about_bn: g("bf-about_bn") || null, rules_en: g("bf-rules_en") || null, rules_bn: g("bf-rules_bn") || null,
          starts_on: g("bf-starts_on"), ends_on: g("bf-ends_on"), apply_start: fromLocal(g("bf-apply_start")), apply_end: fromLocal(g("bf-apply_end")), vote_start: fromLocal(g("bf-vote_start")), vote_end: fromLocal(g("bf-vote_end")),
          pitch_start: g("bf-pitch_start") || null, pitch_end: g("bf-pitch_end") || null, result_on: g("bf-result_on") || null,
          entry_fee: nn("bf-entry_fee", "Entry fee", 0, 100000), prize_kind: g("bf-prize_kind"), prize_en: g("bf-prize_en") || null, prize_bn: g("bf-prize_bn") || null, prize_amount: g("bf-prize_amount") === "" ? null : nn("bf-prize_amount", "Prize money", 0, 1e9),
          winners_count: nn("bf-winners_count", "Winners", 1, 500), votes_per_user: nn("bf-votes_per_user", "Votes per person", 1, 100), max_applications: mx, judge_weight: jw, vote_weight: 100 - jw,
          scores_public: g("bf-scores_public"), votes_public: g("bf-votes_public") };
        if (isNew || !b.is_sample) row.published = g("bf-published");
        if (!row.name_en || !row.name_bn) throw new Error("Write the batch name in English and Bangla.");
        if (!row.starts_on || !row.ends_on || row.ends_on < row.starts_on) throw new Error("Check the batch dates — it must end on or after the start.");
        if (row.apply_start && row.apply_end && row.apply_end < row.apply_start) throw new Error("Applications must close after they open.");
        if (row.vote_start && row.vote_end && row.vote_end < row.vote_start) throw new Error("Voting must close after it opens.");
        if (row.pitch_start && row.pitch_end && row.pitch_end < row.pitch_start) throw new Error("Pitches must end after they start.");
        let advanced = false;
        if (ex) {
          advanced = !!row.published;
          const y = Number(row.starts_on.slice(0, 4)), mo = Number(row.starts_on.slice(5, 7)), se = mo <= 4 ? "spring" : mo <= 8 ? "summer" : "fall", ymd = row.starts_on.replace(/-/g, ""), taken = (f, v) => all.some((x) => x[f] === v);
          if (!(y >= 2024 && y <= 2100)) throw new Error("Check the start date.");
          let sg = "special-" + ymd, n = 2; while (taken("slug", sg)) sg = "special-" + ymd + "-" + n++;
          let cd = "X" + ymd.slice(2), li = 0; while (taken("code", cd) && li < 24) cd = "X" + ymd.slice(2) + "ABCDEFGHIJKLMNOPQRSTUVWX"[li++];
          if (taken("code", cd)) throw new Error("Too many extra batches on this date — pick another start date.");
          const from = g("bf-from");
          Object.assign(row, { year: y, season: se, tier: "alpha", kind: "extra", slug: sg, code: cd, stage: row.published ? "announced" : "draft", perks: opt.from && opt.from.perks && opt.from.perks.length ? opt.from.perks : [] });
          if (!row.perks.length) delete row.perks;
          const ins = must(await sb.from("comp_batches").insert(row).select("id").single());
          let note = "";
          if (from && ins && ins.id) { try { const c = await rpc("admin_comp_clone_setup", { p_from: from, p_to: ins.id }); note = ` Form copied (${c.fields} questions, ${c.criteria} marks).`; } catch (e) { note = " (The form could not be copied: " + errMsg(e) + " — the standard form is in place.)"; } }
          toast("Extra batch created ✓" + note + (advanced ? " It is live as “Announced”." : " Open it to check the form and go live."), "ok");
        } else if (isNew) {
          const y = Number(g("bf-year")), s = g("bf-season"), t = g("bf-tier");
          advanced = !!row.published;
          Object.assign(row, { year: y, season: s, tier: t, slug: `${s}-${t}-${y}`, code: `${SEASONS[s][2]}${TIERS[t][2]}${String(y).slice(2)}`, stage: row.published ? "announced" : "draft" });
          const dup = all.find((x) => x.year === y && x.season === s && x.tier === t && x.kind !== "extra");
          if (dup) throw new Error(dup.deleted_at ? "This batch is in Trash — go back to the batch list and press Restore on it." : "This batch already exists.");
          must(await sb.from("comp_batches").insert(row)); toast(advanced ? "Batch created ✓ — it is live as “Announced” (coming soon). Open it to set up the form." : "Batch created ✓ — open it to set up the form and go live.", "ok");
        } else {
          row.perks = readPerks(bg);
          if (row.published && b.stage === "draft") { row.stage = "announced"; advanced = true; }
          must(await sb.from("comp_batches").update(row).eq("id", b.id)); toast(advanced ? "Saved ✓ — the batch was in Draft, so it is now “Announced” and visible to the public." : "Saved ✓", "ok");
        }
        batchCache = null;
      },
    });
  }

  /* ================================================================= OVERVIEW ================================================================= */
  async function viewOverview(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { view.innerHTML = head("Competition") + topTabs("batches") + `<div class="card empty"><b>Batch not found</b><a class="b b-orange" href="#/comp">All batches</a></div>`; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "overview") + loadingCard();
    let s, ups;
    try { [s, ups] = await Promise.all([rpc("admin_comp_stats", { p_batch: id }), sb.from("comp_events").select("*").eq("batch_id", id).is("application_id", null).order("created_at", { ascending: false }).limit(12).then(must)]); } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "overview") + errorCard(e); return; }
    if (!view.isConnected) return;
    const by = s.by_status || {}, si = STAGES.findIndex((x) => x[0] === b.stage);
    const applied = Object.entries(by).filter(([k]) => !["draft", "withdrawn"].includes(k)).reduce((a, [, c]) => a + c, 0);
    const warns = [], pre = s.prelim || {};
    if (b.published && b.stage === "draft") warns.push("This batch is <b>Published</b> but still in the <b>Draft</b> stage, so the public cannot see it yet. Move it to <b>Announced</b> below.");
    if (!b.published && !b.is_sample) warns.push("This batch is <b>not published</b> — the public cannot see it. Edit the batch and tick “Published” when ready.");
    if (b.stage === "applying" && b.apply_end && new Date(b.apply_end) < new Date()) warns.push("The stage is “Applications open” but the apply dates have passed, so nobody can apply. Move to Review.");
    if (b.stage === "voting" && b.vote_end && new Date(b.vote_end) < new Date()) warns.push("The stage is “Voting” but the vote end date has passed — votes are closed. Move to the Pitch round.");
    view.innerHTML = head(b.name_en, `<div class="acts"><button type="button" class="b b-line" data-a="edit">✏️ Edit batch</button>${b.is_sample ? "" : `<a class="b b-line" href="/competition#/b/${esc(b.slug)}" target="_blank" rel="noopener">View public page ↗</a>`}</div>`) + tabsBar(id, "overview") + `
      ${b.is_sample ? `<div class="msg info">🧪 <b>This is the Sample batch.</b> Practise here: approve, select for the final, judge and pick winners. It is never public, so nothing you do here reaches real people. You can delete it from the batch list when you no longer need it (it goes to Trash and can be restored).</div>` : ""}
      ${warns.map((w) => `<div class="msg err">${w}</div>`).join("")}
      <div class="card"><h2>Stage <small class="muted">— where this batch is now</small></h2>
        <ol class="cm-stages">${STAGES.map((x, i) => `<li class="${i < si ? "done" : i === si ? "now" : ""}"><span>${i < si ? "✓" : i + 1}</span><b>${esc(x[1])}</b></li>`).join("")}</ol>
        <p class="muted cm-stg-d"><b>${esc(STAGES[si][1])}:</b> ${esc(STAGES[si][2])}</p>
        <div class="cm-move">${fld("ov-stage", "Move this batch to", sel("ov-stage", STAGES.map((x) => [x[0], x[1]]), b.stage))}<button type="button" class="b b-orange" data-a="stage">Change stage</button></div></div>
      <div class="tiles six"><div class="tile"><small>Applied</small><b>${fmtN(applied)}</b></div><div class="tile g"><small>Approved</small><b>${fmtN(by.approved || 0)}</b></div><div class="tile r"><small>To review</small><b>${fmtN((by.submitted || 0) + (by.under_review || 0))}</b></div><div class="tile"><small>Waiting list</small><b>${fmtN(by.waitlist || 0)}</b></div><div class="tile r"><small>Payments to check</small><b>${fmtN(s.pay_pending || 0)}</b></div><div class="tile k"><small>Fees verified</small><b>${esc(bdt(s.pay_verified))}</b></div></div>
      <div class="tiles six"><div class="tile"><small>Votes</small><b>${fmtN(s.votes || 0)}</b></div><div class="tile"><small>Voters</small><b>${fmtN(s.voters || 0)}</b></div><div class="tile"><small>Votes removed</small><b>${fmtN(s.voided || 0)}</b></div><div class="tile"><small>Scored by judges</small><b>${fmtN(s.scored || 0)}</b></div><div class="tile g"><small>Winners</small><b>${fmtN(s.winners || 0)}</b></div><div class="tile"><small>Certificates</small><b>${fmtN(s.certs || 0)}</b></div></div>
      <div class="tiles six"><div class="tile r"><small>Preliminary: to decide</small><b>${fmtN(pre.pending || 0)}</b></div><div class="tile g"><small>Selected for final</small><b>${fmtN(pre.selected || 0)}</b></div><div class="tile"><small>Not selected</small><b>${fmtN(pre.not_selected || 0)}</b></div></div>
      <div class="card"><h2>Post an update <small class="muted">— shown on the public “Updates” tab</small></h2><p class="muted">Use it for public announcements: extended dates, new rules, pitch schedule… To message only some startups, or to publish results, use the <a href="#/comp/${esc(id)}/updates">Updates tab</a>.</p><button type="button" class="b b-orange b-sm" data-a="post">📣 Write a public update</button>
        ${ups.length ? `<ol class="cm-tl">${ups.map((e) => `<li><time>${esc(fmtDT(e.created_at))}</time><b>${esc(e.title_en)}</b>${e.body_en ? `<span class="muted"> — ${esc(e.body_en)}</span>` : ""}</li>`).join("")}</ol>` : ""}</div>`;
    view._h.edit = () => batchForm(b, batchCache || []).then((ok) => ok && viewOverview(view, id));
    view._h.stage = (btn) => busy(btn, async () => {
      const to = $("#ov-stage", view).value; if (to === b.stage) return toast("The batch is already in this stage.", "ok");
      const eff = { announced: "The batch becomes visible (if published) as “coming soon”.", applying: "Founders can start applying.", reviewing: "Applications close and the preliminary selection starts. Every applicant is told their application is being reviewed.", voting: "The final starts: startups selected for the final become public and voting opens. Any held preliminary decisions are published now and applicants are told.", pitching: "The final pitch round begins; applicants are told.", results: "Results are shown and a certificate is created for every approved founder and team member (also those not selected for the final). Applicants are told.", closed: "The batch is finished.", draft: "The batch goes back to hidden." }[to] || "";
      if (!(await modal({ title: `Move to “${STG_L[to]}”?`, body: eff + (["voting", "pitching", "results"].includes(to) && !(pre.selected > 0) ? "\n\n⚠ No startup is selected for the final yet, so the public list will be empty. Go to Applications → Preliminary selection first." : "") + (STAGES.findIndex((x) => x[0] === to) < si ? " You are moving BACK — public pages change immediately." : ""), ok: "Change stage", danger: STAGES.findIndex((x) => x[0] === to) < si }))) return;
      must(await sb.from("comp_batches").update({ stage: to }).eq("id", id)); batchCache = null; toast("Stage changed ✓", "ok"); await viewOverview(view, id);
    });
    view._h.post = () => dialog({ title: "Post an update", ok: "Publish update", html: `${two(fld("up-te", "Title (English)", inp("up-te", "", 'maxlength="200"')), fld("up-tb", "শিরোনাম (বাংলা)", inp("up-tb", "", 'maxlength="200"')))}${two(fld("up-be", "Details (English)", txt("up-be", "", 3, 1000)), fld("up-bb", "বিস্তারিত (বাংলা)", txt("up-bb", "", 3, 1000)))}${chk("up-n", "Also send a notification to every applicant of this batch", false)}`,
      onSave: async (bg) => { const r = await rpc("admin_comp_announce", { p_batch: id, p_title_en: val(bg, "up-te") || null, p_title_bn: val(bg, "up-tb") || null, p_body_en: val(bg, "up-be") || null, p_body_bn: val(bg, "up-bb") || null, p_notify: val(bg, "up-n") }); toast("Update published ✓", "ok"); } }).then((ok) => ok && viewOverview(view, id));
  }


  /* ================================================================= UPDATES CENTER (one-click publishing, messages, e-mail) ================================================================= */
  const AUD = [["all", "Everyone who applied (not drafts, not withdrawn)"], ["approved", "All approved startups"], ["finalists", "Finalists (selected for the final)"], ["not_selected", "Not selected for the final"], ["undecided", "Approved, preliminary not decided"], ["winners", "Winners"], ["review", "Waiting for my review"], ["waitlist", "On the waiting list"], ["rejected", "Rejected"], ["unpaid", "Entry fee not paid yet"], ["drafts", "Started but not submitted (drafts)"]];
  const MAIL_ST = { queued: "Waiting", sending: "Sending", sent: "Sent", failed: "Failed", skipped: "Skipped" }, MAIL_CLS = { queued: "cm-wait", sending: "cm-wait", sent: "cm-ok", failed: "cm-bad", skipped: "cm-off" };
  async function viewUpdates(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { view.innerHTML = head("Competition") + topTabs("batches") + `<div class="card empty"><b>Batch not found</b><a class="b b-orange" href="#/comp">All batches</a></div>`; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "updates") + loadingCard();
    let s, aud, mail;
    try { [s, aud, mail] = await Promise.all([rpc("admin_comp_stats", { p_batch: id }), rpc("admin_comp_audiences", { p_batch: id }), rpc("admin_comp_mail_status")]); } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "updates") + errorCard(e); return; }
    if (!view.isConnected) return;
    const si = STAGES.findIndex((x) => x[0] === b.stage), pre = s.prelim || {};
    const held = s.prelim_held || 0, heldSel = s.prelim_held_selected || 0, heldNot = Math.max(0, held - heldSel), undecided = pre.pending || 0, winners = s.winners || 0;
    const mailLine = mail.on ? "" : `<div class="msg err">E-mail copies are <b>switched off</b>. People still get the notification and see everything in their profile.</div>`;
    const failLine = mail.last_error && /not set up/i.test(mail.last_error) ? `<div class="msg err"><b>E-mail is not set up yet.</b> Messages wait in the queue and nothing is lost. Add <code>BREVO_API_KEY</code> (or <code>RESEND_API_KEY</code>) and <code>MAIL_FROM</code> in Supabase → Edge Functions → Secrets — the same ones the newsletter uses. They are sent automatically within a minute after that.</div>` : "";
    const step1 = held > 0
      ? `<p><b>${fmtN(held)}</b> decision${held > 1 ? "s are" : " is"} saved but <b>not yet visible</b> to the startups: <b>${fmtN(heldSel)}</b> selected for the final and <b>${fmtN(heldNot)}</b> not selected.${undecided ? ` <span class="muted">(${fmtN(undecided)} approved startup${undecided > 1 ? "s still have" : " still has"} no decision and ${undecided > 1 ? "are" : "is"} not included.)</span>` : ""}</p>
         <label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="up-e1" ${mail.on ? "checked" : ""}> Also send an e-mail copy</label>
         <div class="acts"><button type="button" class="b b-orange" data-a="pub-pre">📣 Publish preliminary results (${fmtN(held)})</button></div>`
      : si >= 4 ? `<p class="muted">✓ From the final voting stage on, every preliminary decision is published automatically, so nothing is waiting.</p>`
      : `<p class="muted">Nothing is waiting. Decide who goes to the final in <a href="#/comp/${esc(id)}/apps">Applications</a>; each decision is saved quietly and shows here until you publish it.</p>`;
    const canFinal = si >= 3 && si <= 5;
    const step2 = si >= 6 ? `<p class="muted">✓ Final results are published${b.stage === "closed" ? " and the batch is closed" : ""}. Every founder got a personal message and a certificate is ready in their profile.</p>`
      : !canFinal ? `<p class="muted">Available from the “Preliminary selection” stage. Move the batch there first (Overview → Stage).</p>`
      : winners > 0 ? `<p><b>${fmtN(winners)}</b> winner${winners > 1 ? "s are" : " is"} chosen. One click moves the batch to <b>Results</b>: winners go public, every startup gets a personal message (winner / finalist / participant), and certificates are created.</p>
         <label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="up-e2" ${mail.on ? "checked" : ""}> Also send an e-mail copy</label>
         <div class="acts"><button type="button" class="b b-orange" data-a="pub-final">🏆 Publish final results &amp; winners</button><a class="b b-line" href="#/comp/${esc(id)}/results">Check the winners first</a></div>`
      : `<p class="muted">No winner is chosen yet. Open the <a href="#/comp/${esc(id)}/results">Results tab</a> and pick the winners, then come back here.</p>`;
    view.innerHTML = head(b.name_en) + tabsBar(id, "updates") + `
      ${b.is_sample ? `<div class="msg info">🧪 Sample batch — practise freely. Nothing reaches real people.</div>` : ""}
      <div class="card"><h2>1 · Preliminary results <small class="muted">— who goes to the final</small></h2>${step1}</div>
      <div class="card"><h2>2 · Final results <small class="muted">— who wins</small></h2>${step2}</div>
      <div class="card"><h2>3 · Message to a group <small class="muted">— any update, any time</small></h2>
        <p class="muted">Each person gets a notification, sees it in <b>My competition</b> in their profile, and gets an e-mail copy. Use <code>{startup}</code> in the text to print the startup's name.</p>
        ${fld("up-aud", "Who gets it", `<select class="sel" id="up-aud">${AUD.map(([k, t]) => `<option value="${k}">${esc(t)} — ${fmtN(aud[k] || 0)}</option>`).join("")}</select>`)}
        ${two(fld("up-te", "Title (English)", inp("up-te", "", 'maxlength="160"')), fld("up-tb", "শিরোনাম (বাংলা)", inp("up-tb", "", 'maxlength="160"')))}
        ${two(fld("up-be", "Message (English)", txt("up-be", "", 4, 1000)), fld("up-bb", "বার্তা (বাংলা)", txt("up-bb", "", 4, 1000)))}
        ${chk("up-pub", "Also show it on the public “Updates” tab of this batch", false)}
        <label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="up-em" ${mail.on ? "checked" : ""}> Send an e-mail copy</label>
        <div class="acts"><button type="button" class="b b-orange" data-a="send">✉️ Send message</button></div></div>
      <div class="card"><h2>E-mail copies <small class="muted">— the same text goes to the person's inbox</small></h2>
        ${mailLine}${failLine}
        <div class="tiles six"><div class="tile"><small>Waiting</small><b>${fmtN(mail.queued || 0)}</b></div><div class="tile g"><small>Sent today</small><b>${fmtN(mail.sent_today || 0)}</b></div><div class="tile"><small>Sent in total</small><b>${fmtN(mail.sent_total || 0)}</b></div><div class="tile r"><small>Failed</small><b>${fmtN(mail.failed || 0)}</b></div></div>
        <div class="acts"><button type="button" class="b b-line b-sm" data-a="mail-test">Send a test e-mail to me</button>${mail.failed ? `<button type="button" class="b b-line b-sm" data-a="mail-retry">Try the failed ones again</button>` : ""}<button type="button" class="b b-line b-sm" data-a="mail-on">${mail.on ? "Switch e-mail copies off" : "Switch e-mail copies on"}</button></div>
        ${mail.last_error && !/not set up/i.test(mail.last_error) ? `<p class="muted" style="margin-top:8px">Last problem: ${esc(String(mail.last_error).slice(0, 200))}</p>` : ""}
        ${(mail.recent || []).length ? `<div class="tw"><table class="t cm-t"><thead><tr><th>When</th><th>To</th><th>Subject</th><th>Status</th></tr></thead><tbody>${mail.recent.map((m) => `<tr><td>${esc(fmtDT(m.sent_at || m.created_at))}</td><td>${esc(m.to_email)}</td><td>${esc(m.subject_en || "")}</td><td>${pill(MAIL_CLS[m.status] || "cm-off", MAIL_ST[m.status] || m.status)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">No e-mail has been queued yet.</p>`}</div>`;

    view._h["pub-pre"] = (btn) => busy(btn, async () => {
      const em = $("#up-e1", view).checked;
      if (!(await modal({ title: `Publish ${held} preliminary result${held > 1 ? "s" : ""}?`, body: `${heldSel} startup${heldSel === 1 ? "" : "s"} will be told they are in the final and ${heldNot} will be told they were not selected (they still get a participation certificate).\n\nThey get a notification${em ? " and an e-mail" : ""}, and see it in their profile. This cannot be taken back.`, ok: "Publish now" }))) return;
      const r = await rpc("admin_comp_publish_prelim", { p_batch: id, p_email: em });
      toast(`Published ✓ — ${r.selected || 0} selected, ${r.not_selected || 0} not selected`, "ok"); await viewUpdates(view, id);
    });
    view._h["pub-final"] = (btn) => busy(btn, async () => {
      const em = $("#up-e2", view).checked;
      if (!(await modal({ title: "Publish final results & winners?", body: `The batch moves to “Results”. ${winners} winner${winners === 1 ? "" : "s"} become public, every startup gets a personal message${em ? " and an e-mail" : ""}, and certificates are created.${undecided ? `\n\n⚠ ${undecided} approved startup${undecided > 1 ? "s have" : " has"} no preliminary decision.` : ""}\n\nThis cannot be taken back easily.`, ok: "Publish now" }))) return;
      await rpc("admin_comp_publish_results", { p_batch: id, p_email: em }); batchCache = null;
      toast("Final results published ✓", "ok"); await viewUpdates(view, id);
    });
    view._h.send = (btn) => busy(btn, async () => {
      const g = (k) => $("#up-" + k, view), te = g("te").value.trim(), tb = g("tb").value.trim(), be = g("be").value.trim(), bb = g("bb").value.trim(), a = g("aud").value, n = aud[a] || 0;
      if (!te && !tb) return toast("Write a title first.", "err");
      if (!n) return toast("Nobody is in this group yet.", "err");
      const em = g("em").checked, pub = g("pub").checked;
      if (!(await modal({ title: `Send to ${n} ${n === 1 ? "person" : "people"}?`, body: `“${te || tb}”\n\nGroup: ${AUD.find((x) => x[0] === a)[1]}.\nThey get a notification${em ? " and an e-mail" : ""}${pub ? "; it is also shown on the public Updates tab" : ""}. It cannot be taken back.`, ok: "Send now" }))) return;
      const r = await rpc("admin_comp_send_update", { p_batch: id, p_aud: a, p_title_en: te || null, p_title_bn: tb || null, p_body_en: be || null, p_body_bn: bb || null, p_show_public: pub, p_email: em, p_link: null });
      toast(`Sent to ${r.notified} ✓`, "ok"); await viewUpdates(view, id);
    });
    view._h["mail-on"] = (btn) => busy(btn, async () => { await rpc("admin_comp_mail_set", { p_on: !mail.on }); toast(mail.on ? "E-mail copies are off" : "E-mail copies are on ✓", "ok"); await viewUpdates(view, id); });
    view._h["mail-retry"] = (btn) => busy(btn, async () => { const r = await rpc("admin_comp_mail_retry"); toast(`${r.requeued || 0} put back in the queue ✓`, "ok"); await viewUpdates(view, id); });
    view._h["mail-test"] = (btn) => busy(btn, async () => {
      const { data, error } = await sb.functions.invoke("comp-mail", { body: { action: "test" } });
      let o = data; if (error && !o) { try { o = await error.context.json(); } catch (x) { o = null; } }
      if (o && o.ok) return toast("Test e-mail sent ✓ — check your inbox (and spam)", "ok");
      toast((o && (o.message || o.error)) || errMsg(error) || "The test e-mail did not go out", "err");
    });
  }

  /* ================================================================= FORM BUILDER (batch fields, or the default template when bid = null) ================================================================= */
  const CORE = ["startup_name", "tagline", "idea", "stage", "industry", "division", "district", "applicant_type", "founder_name", "phone", "logo_url", "website_url", "video_url", "team_members"];
  const fq = (bid) => { let q = sb.from("comp_form_fields").select("*"); q = bid ? q.eq("batch_id", bid) : q.is("batch_id", null); return q.order("sort", { ascending: true }).order("created_at", { ascending: true }); };
  const optLines = (o) => (o || []).map((x) => `${x.id} | ${x.en || ""} | ${x.bn || ""}`).join("\n");
  function parseOpts(s) {
    const out = [], seen = new Set();
    String(s || "").split("\n").map((l) => l.trim()).filter(Boolean).forEach((l) => {
      const p = l.split("|").map((x) => x.trim()); let idv, en, bn;
      if (p.length >= 3) [idv, en, bn] = p; else if (p.length === 2) { en = p[0]; bn = p[1]; } else { en = p[0]; bn = p[0]; }
      idv = slug(idv || en) || "opt"; if (!/^[a-z]/.test(idv)) idv = "o_" + idv; let i2 = idv, n = 2; while (seen.has(i2)) i2 = idv + "_" + n++; seen.add(i2);
      out.push({ id: i2, en: en || bn, bn: bn || en });
    });
    return out;
  }
  async function fieldsPanel(host, bid, onChange) {
    host.innerHTML = loadingCard();
    let rows; try { rows = must(await fq(bid)) || []; } catch (e) { host.innerHTML = errorCard(e); return; }
    if (!host.isConnected) return;
    const secName = Object.fromEntries(FSECT);
    host.innerHTML = `<div class="card"><div class="cm-bar"><div><h2>${bid ? "Application form" : "Default application form"}</h2><p class="muted" style="margin:0">${bid ? "What founders fill in. Changes show to everyone who has not submitted yet; answers already submitted are kept." : "Copied into every NEW batch. Batches that already exist are not changed."}</p></div><button type="button" class="b b-orange" data-fa="add">➕ Add a question</button></div>
      <div class="msg info" style="margin-top:12px">🔒 <b>Core questions</b> (startup name, founder name, phone, etc.) are needed by the site — you can reword them but cannot remove them. Everything else is yours to add, change, hide or reorder.</div>
      ${["startup", "founder", "traction", "extra"].map((sec) => { const l = rows.filter((r) => r.section === sec); return l.length ? `<h3 class="cm-h3">${esc(secName[sec])}</h3><div class="cm-fl">${l.map((r) => { const i = rows.indexOf(r);
        return `<div class="cm-f ${r.active ? "" : "off"}"><div class="cm-fm"><b>${esc(r.label_en)}</b><span class="muted">${esc(r.label_bn)}</span><div class="meta"><span>${esc((FTYPES.find((t) => t[0] === r.type) || [0, r.type])[1])}</span>${r.required ? pill("live", "Required") : ""}${r.core ? pill("sched", "Core") : ""}${!r.active ? pill("draft", "Hidden") : ""}${r.public_answer ? pill("live", "Shown publicly") : ""}</div></div>
        <div class="acts"><button type="button" class="b b-ghost b-sm" data-fa="up" data-id="${esc(r.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">▲</button><button type="button" class="b b-ghost b-sm" data-fa="down" data-id="${esc(r.id)}" ${i === rows.length - 1 ? "disabled" : ""} aria-label="Move down">▼</button><button type="button" class="b b-line b-sm" data-fa="edit" data-id="${esc(r.id)}">Edit</button>${r.core ? "" : `<button type="button" class="b b-line b-sm" data-fa="toggle" data-id="${esc(r.id)}">${r.active ? "Hide" : "Show"}</button>`}</div></div>`; }).join("")}</div>` : ""; }).join("")}</div>`;
    const byId = (id) => rows.find((r) => r.id === id);
    const again = async () => { await fieldsPanel(host, bid, onChange); if (onChange) onChange(); };
    host.onclick = async (e) => {
      const b = e.target.closest("[data-fa]"); if (!b) return; e.preventDefault();
      const a = b.dataset.fa;
      if (a === "add") return fieldForm(null, bid, rows).then((ok) => ok && again());
      const r = byId(b.dataset.id); if (!r) return;
      if (a === "edit") return fieldForm(r, bid, rows).then((ok) => ok && again());
      busy(b, async () => {
        if (a === "toggle") { must(await sb.from("comp_form_fields").update({ active: !r.active }).eq("id", r.id)); return again(); }
        const i = rows.indexOf(r), j = a === "up" ? i - 1 : i + 1, o = rows[j]; if (!o) return;
        const order = rows.slice(); order.splice(i, 1); order.splice(j, 0, r);
        for (let k = 0; k < order.length; k++) if (order[k].sort !== (k + 1) * 10) must(await sb.from("comp_form_fields").update({ sort: (k + 1) * 10 }).eq("id", order[k].id));
        again();
      });
    };
  }
  function fieldForm(f, bid, rows) {
    const isNew = !f, d = f || { section: "extra", type: "text", label_en: "", label_bn: "", help_en: "", help_bn: "", options: [], required: false, active: true, public_answer: false, max_len: null };
    const isOpt = (t) => ["select", "radio", "multiselect"].includes(t);
    return dialog({
      title: isNew ? "Add a question" : "Edit question", ok: isNew ? "Add question" : "Save", wide: true,
      html: `${two(fld("ff-en", "Question (English)", inp("ff-en", d.label_en, 'maxlength="160"')), fld("ff-bn", "প্রশ্ন (বাংলা)", inp("ff-bn", d.label_bn, 'maxlength="160"')))}
        ${two(fld("ff-hen", "Help text (English)", inp("ff-hen", d.help_en, 'maxlength="300"'), "optional, small text under the question"), fld("ff-hbn", "সাহায্য লেখা (বাংলা)", inp("ff-hbn", d.help_bn, 'maxlength="300"')))}
        ${two(fld("ff-type", "Answer type", f && f.core ? `<select class="sel" id="ff-type" disabled><option>${esc((FTYPES.find((t) => t[0] === d.type) || [0, d.type])[1])}</option></select>` : sel("ff-type", FTYPES, d.type), f ? "can't be changed after the question exists" : ""), fld("ff-sec", "Section", sel("ff-sec", FSECT, d.section)))}
        <div id="ff-optw" ${isOpt(d.type) ? "" : "hidden"}>${fld("ff-opts", "Choices", `<textarea class="txt" id="ff-opts" rows="6" maxlength="4000" placeholder="One per line:  English | বাংলা">${esc(optLines(d.options))}</textarea>`, "one per line: <b>English | বাংলা</b> — to keep old answers matching, keep the first word (the id) as shown")}</div>
        <div id="ff-lenw" ${["text", "textarea", "url"].includes(d.type) ? "" : "hidden"}>${fld("ff-len", "Max length", inp("ff-len", d.max_len, 'inputmode="numeric"'), "characters, optional")}</div>
        ${chk("ff-req", "Required", d.required)}${chk("ff-act", "Visible in the form", d.active)}${chk("ff-pub", "Show the answer on the public startup page", d.public_answer)}
        ${isNew ? `<p class="muted" style="font-size:.85rem">An internal key is made from the English question; it is never shown.</p>` : `<p class="muted" style="font-size:.85rem">Key: <code>${esc(f.key)}</code>${f.core ? " · core question (cannot be removed or changed to another type)" : ""}</p>`}`,
      onOpen: (bg) => { const t = bg.querySelector("#ff-type"); t.addEventListener("change", () => { bg.querySelector("#ff-optw").hidden = !isOpt(t.value); bg.querySelector("#ff-lenw").hidden = !["text", "textarea", "url"].includes(t.value); }); },
      onSave: async (bg) => {
        const g = (id) => val(bg, id), type = f ? f.type : g("ff-type"), en = g("ff-en"), bn = g("ff-bn");
        if (!en || !bn) throw new Error("Write the question in English and Bangla.");
        const row = { label_en: en, label_bn: bn, help_en: g("ff-hen") || null, help_bn: g("ff-hbn") || null, section: g("ff-sec"), required: g("ff-req"), active: f && f.core ? true : g("ff-act"), public_answer: g("ff-pub") };
        if (["text", "textarea", "url"].includes(type)) { const m = num(g("ff-len")); if (Number.isNaN(m) || (m != null && (m < 1 || m > 5000))) throw new Error("Max length must be 1 to 5000."); row.max_len = m; }
        if (["select", "radio", "multiselect"].includes(type)) { row.options = parseOpts(g("ff-opts")); if (row.options.length < 2) throw new Error("Add at least two choices."); if (row.options.length > 60) throw new Error("Up to 60 choices."); }
        if (f) { must(await sb.from("comp_form_fields").update(row).eq("id", f.id)); toast("Saved ✓", "ok"); return; }
        let key = slug(en) || "question"; if (!/^[a-z]/.test(key)) key = "q_" + key; key = key.slice(0, 36); const used = new Set(rows.map((r) => r.key)); let k2 = key, n = 2; while (used.has(k2) || CORE.includes(k2)) k2 = key.slice(0, 33) + "_" + n++;
        must(await sb.from("comp_form_fields").insert(Object.assign(row, { key: k2, type, batch_id: bid || null, core: false, sort: (rows.reduce((m, r) => Math.max(m, r.sort || 0), 0) || 0) + 10, options: row.options || [] })));
        toast("Question added ✓", "ok");
      },
    });
  }
  async function viewForm(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "form") + `<div id="fp"></div>
      <div class="card"><h2>Preview</h2><p class="muted">Open the public application page to see the form exactly as founders see it (you must be signed in on the site).</p><a class="b b-line b-sm" href="/competition#/b/${esc(b.slug)}/apply" target="_blank" rel="noopener">Open application form ↗</a></div>`;
    await fieldsPanel($("#fp", view), id);
  }

  /* ================================================================= APPLICATIONS ================================================================= */
  const APP_COLS = "id,user_id,status,prelim,prelim_note,startup_name,tagline,founder_name,phone,division,district,stage,industry,applicant_type,logo_url,pay_status,pay_amount,pay_method,pay_trx,coupon_code,pay_discount,hidden,votes_count,judge_total,result,rank,submitted_at,approved_at,created_at,updated_at";
  async function viewApps(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "apps") + loadingCard();
    let rows, fields;
    try { [rows, fields] = await Promise.all([fetchAll(() => sb.from("comp_applications").select(APP_COLS).eq("batch_id", id).order("created_at", { ascending: false }).order("id")), sb.from("comp_form_fields").select("*").eq("batch_id", id).order("sort").then(must)]); } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "apps") + errorCard(e); return; }
    if (!view.isConnected) return;
    rows = rows || []; refreshBadges(true);
    const st = { f: "todo", pay: "all", q: "", shown: 40, sel: new Set() };
    const cnt = (fn) => rows.filter(fn).length;
    const todo = (r) => ["submitted", "under_review"].includes(r.status), payq = (r) => r.pay_status === "pending" && r.status !== "withdrawn" && r.status !== "draft";
    const FILTERS = [["todo", "To review", cnt(todo)], ["pay", "Payment to check", cnt(payq)], ["changes_requested", "Changes asked", cnt((r) => r.status === "changes_requested")], ["approved", "Approved", cnt((r) => r.status === "approved")], ["pre_pending", "⭐ Preliminary: to decide", cnt((r) => r.status === "approved" && r.prelim === "pending")], ["pre_selected", "Selected for final", cnt((r) => r.status === "approved" && r.prelim === "selected")], ["pre_not", "Not selected", cnt((r) => r.status === "approved" && r.prelim === "not_selected")], ["waitlist", "Waiting list", cnt((r) => r.status === "waitlist")], ["rejected", "Rejected", cnt((r) => r.status === "rejected")], ["draft", "Drafts", cnt((r) => r.status === "draft")], ["withdrawn", "Withdrawn", cnt((r) => r.status === "withdrawn")], ["all", "All", rows.length]];
    const match = (r) => {
      const apr = r.status === "approved";
      if (st.f === "todo" ? !todo(r) : st.f === "pay" ? !payq(r) : st.f === "pre_pending" ? !(apr && r.prelim === "pending") : st.f === "pre_selected" ? !(apr && r.prelim === "selected") : st.f === "pre_not" ? !(apr && r.prelim === "not_selected") : st.f !== "all" && r.status !== st.f) return false;
      const q = st.q.toLowerCase(); if (!q) return true;
      return [r.startup_name, r.founder_name, r.phone, r.pay_trx, r.district, r.tagline].some((x) => String(x || "").toLowerCase().includes(q));
    };
    view.innerHTML = head(b.name_en, `<div class="acts"><button type="button" class="b b-line b-sm" data-a="csv">⬇ Export CSV</button></div>`) + tabsBar(id, "apps", { apps: cnt(todo) + cnt(payq) || "" }) + `
      <div class="card"><div class="cm-chips" id="chips">${FILTERS.map(([k, t, n]) => `<button type="button" class="chip${k === st.f ? " on" : ""}" data-a="f" data-k="${k}">${esc(t)} <i class="soft">${fmtN(n)}</i></button>`).join("")}</div>
        <div class="cm-tools"><input class="inp" id="q" type="search" placeholder="Search name, founder, phone, TrxID…" maxlength="60" aria-label="Search"><div id="bulk" class="acts" hidden></div></div><div id="list" class="rows"></div><div id="more" class="acts" style="justify-content:center;margin-top:12px"></div></div>`;
    const paint = () => {
      $$("#chips .chip", view).forEach((c) => c.classList.toggle("on", c.dataset.k === st.f));
      const l = rows.filter(match), vis = l.slice(0, st.shown);
      $("#list", view).innerHTML = vis.length ? vis.map((r) => `<div class="row cm-app ${r.hidden ? "dim" : ""}"><label class="cm-ck"><input type="checkbox" data-a="ck" data-id="${esc(r.id)}" ${st.sel.has(r.id) ? "checked" : ""} aria-label="Select"></label>
        <div class="ti" data-a="open" data-id="${esc(r.id)}" role="button" tabindex="0"><h3>${esc(r.startup_name)} <small class="muted">· ${esc(r.founder_name || "—")}</small></h3>
        <div class="meta">${pill(APP_CLS[r.status], APP_ST[r.status] || r.status)}${r.status === "approved" ? pill(PRE_CLS[r.prelim] || "cm-wait", PRE_ST[r.prelim] || PRE_ST.pending) : ""}${r.status !== "draft" && (Number(b.entry_fee) > 0 || r.pay_status !== "none") ? pill(PAY_CLS[r.pay_status], PAY_ST[r.pay_status]) : ""}${r.hidden ? pill("paused", "Hidden") : ""}<span>📍 ${esc([r.district, r.division].filter(Boolean).join(", ") || "—")}</span><span>📞 ${esc(r.phone || "—")}</span>${r.submitted_at ? `<span>📅 ${esc(fmtD(r.submitted_at))}</span>` : ""}${r.pay_trx ? `<span>TrxID <code class="co-trx">${esc(r.pay_trx)}</code></span>` : ""}${r.status === "approved" ? `<span>🗳 ${fmtN(r.votes_count)}</span>${r.judge_total != null ? `<span>🎯 ${esc(String(r.judge_total))}</span>` : ""}` : ""}</div></div>
        <div class="acts"><button type="button" class="b b-orange b-sm" data-a="open" data-id="${esc(r.id)}">Review</button></div></div>`).join("") : `<div class="empty"><b>Nothing here</b>${st.f === "todo" ? "No applications are waiting for review 🎉" : "No applications match."}</div>`;
      $("#more", view).innerHTML = l.length > vis.length ? `<button type="button" class="b b-line" data-a="more">Show more (${vis.length} of ${l.length})</button>` : "";
      const n = st.sel.size, bk = $("#bulk", view); bk.hidden = !n; bk.innerHTML = n ? `<b>${n} selected</b><button type="button" class="b b-green b-sm" data-a="bulk-ok">✓ Approve selected</button><button type="button" class="b b-line b-sm" data-a="bulk-rev">Mark under review</button><span class="cm-sep" aria-hidden="true"></span><button type="button" class="b b-green b-sm" data-a="pre-sel">⭐ Select for final</button><button type="button" class="b b-line b-sm" data-a="pre-not">Not selected</button><button type="button" class="b b-ghost b-sm" data-a="pre-pend">↩ Back to “to decide”</button><button type="button" class="b b-ghost b-sm" data-a="bulk-clear">Clear</button>` : "";
    };
    paint();
    let tq; $("#q", view).addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value.trim(); st.shown = 40; paint(); }, 200); });
    view.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-a='open']")) { e.preventDefault(); e.target.click(); } });
    view._h.f = (c) => { st.f = c.dataset.k; st.shown = 40; paint(); };
    view._h.more = () => { st.shown += 40; paint(); };
    view._h.ck = (c) => { c.checked ? st.sel.add(c.dataset.id) : st.sel.delete(c.dataset.id); paint(); };
    view._h["bulk-clear"] = () => { st.sel.clear(); paint(); };
    const bulk = (to, label) => (btn) => busy(btn, async () => {
      const ids = [...st.sel]; if (!(await modal({ title: `${label} ${ids.length} application${ids.length > 1 ? "s" : ""}?`, body: "Each applicant gets a notification. Paid batches: only those with verified or waived payment can be approved — others are skipped and listed.", ok: label }))) return;
      let ok = 0; const bad = [];
      for (const i of ids) { const r = rows.find((x) => x.id === i); try { await rpc("admin_comp_review", { p_app: i, p_status: to, p_note: null, p_admin_note: null }); ok++; } catch (e) { bad.push(`${r ? r.startup_name : i}: ${errMsg(e)}`); } }
      toast(`${ok} done${bad.length ? `, ${bad.length} skipped` : ""} ✓`, bad.length ? "err" : "ok"); if (bad.length) await modal({ title: "Some were skipped", body: bad.slice(0, 12).join("\n"), ok: "OK", cancel: "" });
      await viewApps(view, id);
    });
    const preBulk = (to, label, body) => (btn) => busy(btn, async () => {
      const ids = [...st.sel]; if (!(await modal({ title: `${label} — ${ids.length} startup${ids.length > 1 ? "s" : ""}?`, body, ok: label, danger: to === "not_selected" }))) return;
      const r = await rpc("admin_comp_prelim", { p_ids: ids, p_result: to, p_note: null });
      toast(`${r.changed} updated${r.held && to !== "pending" ? " — saved quietly; publish them in the Updates tab" : ""}${r.skipped ? `, ${r.skipped} skipped (not approved, already has votes/marks, or results are out)` : ""} ✓`, r.skipped ? "err" : "ok"); st.sel.clear(); await viewApps(view, id);
    });
    view._h["pre-sel"] = preBulk("selected", "Select for final", "These startups go to the final round: they appear on the public Finalists page when voting starts, can get votes, judge marks and win. The decision is saved quietly — the founders are told when you press “Publish preliminary results” in the Updates tab. Only approved startups can be selected.");
    view._h["pre-not"] = preBulk("not_selected", "Mark not selected", "These startups will not go to the final. The decision is saved quietly — the founders get a kind “better luck next time” message when you publish the preliminary results (Updates tab), and still receive a participation certificate when results are announced.");
    view._h["pre-pend"] = preBulk("pending", "Back to “to decide”", "The preliminary decision is cleared (no notification). Startups that already have votes or marks cannot be changed.");
    view._h["bulk-ok"] = bulk("approved", "Approve"); view._h["bulk-rev"] = bulk("under_review", "Mark under review");
    view._h.open = (c) => appDialog(c.dataset.id, b, fields).then((ch) => ch && viewApps(view, id));
    view._h.csv = (btn) => busy(btn, async () => {
      const full = await fetchAll(() => sb.from("comp_applications").select("*").eq("batch_id", id).order("created_at").order("id"));
      const fl = (fields || []).filter((f) => !CORE.includes(f.key)), head1 = ["Startup", "Status", "Payment", "Fee", "Method", "Sender", "TrxID", "Founder", "Phone", "Division", "District", "Stage", "Industry", "Tagline", "Idea", "Website", "Video", "Team", "Votes", "Judge total", "Result", "Rank", "Submitted", "Approved"].concat(fl.map((f) => f.label_en));
      downloadCsv(`competition-${b.code}-applications.csv`, [head1].concat((full || []).map((r) => [r.startup_name, r.status, r.pay_status, r.pay_amount, r.pay_method, r.pay_sender, r.pay_trx, r.founder_name, r.phone, r.division, r.district, r.stage, r.industry, r.tagline, r.idea, r.website_url, r.video_url, (r.team_members || []).map((t) => `${t.name} (${t.role || ""})`).join("; "), r.votes_count, r.judge_total, r.result, r.rank, r.submitted_at, r.approved_at].concat(fl.map((f) => { const v = (r.answers || {})[f.key]; return Array.isArray(v) ? v.join("; ") : v; })))));
      toast("CSV downloaded ✓", "ok");
    });
  }
  const optText = (f, v) => { const o = (f.options || []).find((x) => x.id === v); return o ? (o.en || o.id) + (o.bn && o.bn !== o.en ? " / " + o.bn : "") : v; };
  async function appDialog(appId, b, fields) {
    let a, note, evs;
    try { [a, note, evs] = await Promise.all([sb.from("comp_applications").select("*").eq("id", appId).maybeSingle().then(must), sb.from("comp_app_notes").select("note").eq("application_id", appId).maybeSingle().then(must), sb.from("comp_events").select("*").eq("application_id", appId).order("created_at", { ascending: false }).limit(20).then(must)]); } catch (e) { toast(errMsg(e), "err"); return false; }
    if (!a) { toast("Application not found", "err"); return false; }
    let changed = false;
    const core = (fields || []).filter((f) => CORE.includes(f.key)), extra = (fields || []).filter((f) => !CORE.includes(f.key));
    const showV = (f, v) => v == null || v === "" || (Array.isArray(v) && !v.length) ? `<span class="muted">—</span>` : f.type === "multiselect" ? esc(v.map((x) => optText(f, x)).join(", ")) : ["select", "radio"].includes(f.type) ? esc(optText(f, v)) : f.type === "checkbox" ? (v ? "✓ Yes" : "No") : f.type === "url" ? `<a href="${esc(safeHref(v))}" target="_blank" rel="noopener nofollow">${esc(v)}</a>` : `<span class="cm-pre">${esc(v)}</span>`;
    const kv = (label, inner) => `<div class="cm-kv"><span>${esc(label)}</span><div>${inner}</div></div>`;
    const html = () => `
      <div class="cm-ah">${a.logo_url ? `<img class="cm-logo" src="${esc(safeHref(a.logo_url))}" alt="" referrerpolicy="no-referrer">` : `<span class="cm-logo ph">${esc((a.startup_name || "?")[0].toUpperCase())}</span>`}<div><h3>${esc(a.startup_name)}</h3><p class="muted">${esc(a.tagline || "")}</p><div class="meta">${pill(APP_CLS[a.status], APP_ST[a.status])}${Number(b.entry_fee) > 0 || a.pay_status !== "none" ? pill(PAY_CLS[a.pay_status], PAY_ST[a.pay_status]) : ""}${a.hidden ? pill("paused", "Hidden") : ""}${a.status === "approved" ? pill(PRE_CLS[a.prelim] || "cm-wait", PRE_ST[a.prelim] || PRE_ST.pending) : ""}</div></div></div>
      ${a.status === "draft" || a.status === "withdrawn" ? `<div class="msg info">This application is a <b>${esc(APP_ST[a.status].toLowerCase())}</b> — it cannot be reviewed until the applicant submits it.</div>` : ""}
      <h3 class="cm-h3">Details</h3><div class="cm-kvs">${core.map((f) => f.key === "team_members" ? kv(f.label_en, (a.team_members || []).length ? (a.team_members || []).map((t) => `<div>${esc(t.name)} <span class="muted">${esc(t.role || "")}</span></div>`).join("") : "—") : f.key === "logo_url" ? "" : kv(f.label_en, showV(f, f.key === "division" || f.key === "district" || f.key === "stage" || f.key === "industry" || f.key === "applicant_type" ? (["stage", "industry", "applicant_type"].includes(f.key) ? a[f.key] : a[f.key]) : a[f.key]))).join("")}
        ${extra.map((f) => kv(f.label_en, showV(f, (a.answers || {})[f.key]))).join("")}</div>
      <p><button type="button" class="b b-line b-sm" data-ad="edit">✏️ Fix details</button> <button type="button" class="b b-line b-sm" data-ad="hide">${a.hidden ? "👁 Show on public page" : "🙈 Hide from public page"}</button></p>
      ${Number(b.entry_fee) > 0 || a.pay_status !== "none" ? `<h3 class="cm-h3">Payment</h3><div class="cm-kvs">${kv("Fee", esc(bdt(a.pay_amount || b.entry_fee)))}${kv("Method", esc(a.pay_method || "—"))}${kv("Sent from", esc(a.pay_sender || "—"))}${kv("TrxID", a.pay_trx ? `<code class="co-trx">${esc(a.pay_trx)}</code> <button type="button" class="b b-ghost b-sm" data-copyv="${esc(a.pay_trx)}">⧉</button>` : "—")}${kv("Paid at", esc(a.pay_at ? fmtDT(a.pay_at) : "—"))}${a.pay_note ? kv("Note", esc(a.pay_note)) : ""}</div>
        <p class="muted" style="font-size:.85rem">Check the amount and TrxID in your bKash/Nagad app, then choose:</p><div class="acts"><button type="button" class="b b-green b-sm" data-ad="pay-verified">✓ Payment received</button><button type="button" class="b b-line b-sm" data-ad="pay-waived">Waive the fee</button><button type="button" class="b b-line b-sm" data-ad="pay-rejected">✗ Reject payment</button>${a.pay_status === "pending" ? "" : `<button type="button" class="b b-ghost b-sm" data-ad="pay-pending">Mark as “checking”</button>`}</div>` : ""}
      <h3 class="cm-h3">Decision</h3>
      <div class="fld"><label for="ad-note">Message to the applicant <span class="hint">(they see it in “My competition”; required for reject / changes)</span></label><textarea class="txt" id="ad-note" rows="3" maxlength="1000">${esc(a.review_note || "")}</textarea></div>
      <div class="acts cm-dec"><button type="button" class="b b-green" data-ad="st-approved">✓ Approve</button><button type="button" class="b b-line" data-ad="st-under_review">Under review</button><button type="button" class="b b-line" data-ad="st-changes_requested">Ask for changes</button><button type="button" class="b b-line" data-ad="st-waitlist">Waiting list</button><button type="button" class="b b-red" data-ad="st-rejected">✗ Reject</button></div>
      ${a.status === "approved" ? `<h3 class="cm-h3">Preliminary selection <small class="muted">(Round 1)</small></h3><div class="fld"><label for="ad-pnote">Note for the founder <span class="hint">(optional — shown with the result)</span></label><textarea class="txt" id="ad-pnote" rows="2" maxlength="500">${esc(a.prelim_note || "")}</textarea></div>
        <div class="acts cm-dec"><button type="button" class="b b-green" data-ad="pre-selected">⭐ Select for final</button><button type="button" class="b b-line" data-ad="pre-not_selected">Not selected</button>${a.prelim === "pending" ? "" : `<button type="button" class="b b-ghost" data-ad="pre-pending">↩ Back to “to decide”</button>`}</div>` : ""}
      <div class="fld" style="margin-top:14px"><label for="ad-priv">Private note <span class="hint">(only admins see it)</span></label><textarea class="txt" id="ad-priv" rows="2" maxlength="4000">${esc((note && note.note) || "")}</textarea></div><button type="button" class="b b-line b-sm" data-ad="priv">Save private note</button>
      ${evs.length ? `<h3 class="cm-h3">History</h3><ol class="cm-tl">${evs.map((e) => `<li><time>${esc(fmtDT(e.created_at))}</time><b>${esc(e.title_en)}</b>${e.body_en ? `<span class="muted"> — ${esc(e.body_en)}</span>` : ""}</li>`).join("")}</ol>` : ""}`;
    return new Promise((resolve) => {
      const bg = document.createElement("div"); bg.className = "modal-bg";
      bg.innerHTML = `<div class="modal pr-modal wide" role="dialog" aria-modal="true" aria-label="Application"><div class="pr-mh"><h2>Application</h2><button type="button" class="pr-mx" data-x="0" aria-label="Close">✕</button></div><div class="pr-mbody" id="ad-body">${html()}</div><div class="msg err" hidden></div><div class="acts"><button type="button" class="b b-line" data-x="0">Close</button></div></div>`;
      const done = () => { bg.remove(); document.removeEventListener("keydown", key); resolve(changed); };
      const key = (e) => { if (e.key === "Escape" && !document.querySelector(".modal-bg:last-of-type .pr-modal ~ *") && document.body.lastElementChild === bg) done(); };
      let down = false; bg.addEventListener("mousedown", (e) => { down = e.target === bg; });
      document.addEventListener("keydown", key); document.body.appendChild(bg);
      const repaint = async () => { try { [a, note, evs] = await Promise.all([sb.from("comp_applications").select("*").eq("id", appId).maybeSingle().then(must), sb.from("comp_app_notes").select("note").eq("application_id", appId).maybeSingle().then(must), sb.from("comp_events").select("*").eq("application_id", appId).order("created_at", { ascending: false }).limit(20).then(must)]); } catch (e) {} const y = $("#ad-body", bg).scrollTop; $("#ad-body", bg).innerHTML = html(); $("#ad-body", bg).scrollTop = y; };
      const msg = (t) => { const m = bg.querySelector(".msg"); m.hidden = !t; m.textContent = t || ""; };
      bg.addEventListener("click", async (e) => {
        if (e.target === bg && down || e.target.closest("[data-x='0']")) return done();
        const c = e.target.closest("[data-copyv]"); if (c) { copyText(c.dataset.copyv).then(() => toast("Copied", "ok")); return; }
        const t = e.target.closest("[data-ad]"); if (!t) return; e.preventDefault();
        const k = t.dataset.ad, nt = ($("#ad-note", bg) || {}).value || "";
        await busy(t, async () => {
          msg("");
          if (k.startsWith("st-")) { const to = k.slice(3), r = (nt || "").trim();
            if (["rejected", "changes_requested"].includes(to) && !r) return msg("Write the message for the applicant first (what is wrong / what to change).");
            if (to === "rejected" && !(await modal({ title: "Reject this application?", body: "The applicant is told and sees your message. You can still change the decision later.", ok: "Reject", danger: true }))) return;
            await rpc("admin_comp_review", { p_app: appId, p_status: to, p_note: r || null, p_admin_note: null }); changed = true; toast("Decision saved — the applicant is notified ✓", "ok"); await repaint(); }
          else if (k.startsWith("pay-")) { const to = k.slice(4), r = (nt || "").trim();
            if (to === "rejected" && !r) return msg("Write the reason in the message box first (the applicant will see it).");
            if (to === "waived" && !(await modal({ title: "Waive the entry fee?", body: "The applicant will be treated as paid. Use this for sponsored or invited founders.", ok: "Waive fee" }))) return;
            await rpc("admin_comp_pay", { p_app: appId, p_status: to, p_note: to === "rejected" ? r : null }); changed = true; toast("Payment updated ✓", "ok"); await repaint(); }
          else if (k.startsWith("pre-")) { const to = k.slice(4), pn = (($("#ad-pnote", bg) || {}).value || "").trim();
            if (to === "not_selected" && !(await modal({ title: "Mark as not selected?", body: "The decision is saved quietly. The founder gets a kind “better luck next time” message when you publish the preliminary results (Updates tab), and still receives a participation certificate.", ok: "Not selected", danger: true }))) return;
            const r = await rpc("admin_comp_prelim", { p_ids: [appId], p_result: to, p_note: pn || null });
            if (r.skipped) return msg("Not changed — this startup already has votes or marks, or results are already out.");
            changed = true; toast((to === "selected" ? "Selected for the final ✓" : to === "not_selected" ? "Marked not selected ✓" : "Back to “to decide” ✓") + (to !== "pending" ? (r.held ? " — saved quietly; publish it in the Updates tab" : " — founder notified") : ""), "ok"); await repaint(); }
          else if (k === "priv") { await rpc("admin_comp_note", { p_app: appId, p_note: ($("#ad-priv", bg) || {}).value || "" }); toast("Note saved ✓", "ok"); }
          else if (k === "hide") { await rpc("admin_comp_hide", { p_app: appId, p_hidden: !a.hidden }); changed = true; toast(a.hidden ? "Visible again ✓" : "Hidden from the public page ✓", "ok"); await repaint(); }
          else if (k === "edit") { if (await editAppForm(a, fields)) { changed = true; await repaint(); } }
        });
      });
    });
  }
  /* fix typos / details on someone's application (the database re-checks every value with the form rules) */
  function editAppForm(a, fields) {
    const act = (fields || []).filter((f) => f.active || CORE.includes(f.key));
    const cur = (f) => (CORE.includes(f.key) ? a[f.key] : (a.answers || {})[f.key]);
    const one = (f) => {
      const v = cur(f), id = "ea-" + f.key, lbl = f.label_en;
      if (f.type === "textarea") return fld(id, lbl, txt(id, v, 4, f.max_len || 2000));
      if (["select", "radio"].includes(f.type)) return fld(id, lbl, sel(id, [["", "—"]].concat((f.options || []).map((o) => [o.id, o.en])), v));
      if (f.type === "checkbox") return chk(id, lbl, v === true);
      if (["multiselect", "team", "image", "division", "district"].includes(f.type)) {
        if (f.type === "team") return fld(id, lbl + " (one per line: Name | Role)", `<textarea class="txt" id="${id}" rows="4" maxlength="1500">${esc((v || []).map((t) => `${t.name} | ${t.role || ""}`).join("\n"))}</textarea>`);
        if (f.type === "multiselect") return fld(id, lbl + " (ids, comma separated)", inp(id, (v || []).join(", ")), "choices: " + (f.options || []).map((o) => o.id).join(", "));
        return fld(id, lbl, inp(id, v, f.type === "image" ? 'placeholder="https://…"' : ""));
      }
      return fld(id, lbl, inp(id, v, `maxlength="${f.max_len || 300}"`));
    };
    return dialog({
      title: "Fix details — " + a.startup_name, ok: "Save details", wide: true,
      html: `<div class="msg info">Only fix mistakes (spelling, wrong district…). The values are checked with the same rules as the public form. The applicant is <b>not</b> notified.</div>${act.map(one).join("")}`,
      onSave: async (bg) => {
        const data = {};
        act.forEach((f) => {
          const el = bg.querySelector("#ea-" + f.key); if (!el) return; let v;
          if (f.type === "checkbox") v = el.checked;
          else if (f.type === "team") v = el.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => { const p = l.split("|"); return { name: (p[0] || "").trim(), role: (p[1] || "").trim() }; });
          else if (f.type === "multiselect") v = el.value.split(",").map((x) => x.trim()).filter(Boolean);
          else { v = el.value.trim(); if (v === "") v = null; }
          data[f.key] = v;
        });
        await rpc("admin_comp_edit_application", { p_app: a.id, p_data: data }); toast("Details saved ✓", "ok");
      },
    });
  }

  /* ================================================================= VOTING ================================================================= */
  async function viewVoting(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "voting") + loadingCard();
    let s, audit;
    try { [s, audit] = await Promise.all([rpc("admin_comp_stats", { p_batch: id }), rpc("admin_comp_vote_audit", { p_batch: id })]); } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "voting") + errorCard(e); return; }
    if (!view.isConnected) return;
    audit = audit || [];
    const flag = (r) => { const t = Number(r.total) || 0, f = [];
      if (r.max_per_minute >= 8) f.push(`${r.max_per_minute} votes in one minute`);
      if (t >= 10 && r.fresh_accounts / t >= 0.5) f.push(`${Math.round((r.fresh_accounts / t) * 100)}% from brand-new accounts`);
      if (t >= 15 && r.email_domains <= 2) f.push("votes from very few email domains");
      return f; };
    const open = votingOpenNow(b);
    view.innerHTML = head(b.name_en) + tabsBar(id, "voting") + `
      <div class="tiles"><div class="tile"><small>Valid votes</small><b>${fmtN(s.votes || 0)}</b></div><div class="tile"><small>People who voted</small><b>${fmtN(s.voters || 0)}</b></div><div class="tile r"><small>Votes removed</small><b>${fmtN(s.voided || 0)}</b></div><div class="tile ${open ? "g" : "k"}"><small>Voting now</small><b>${open ? "Open" : "Closed"}</b></div></div>
      <div class="msg info"><b>Vote check.</b> One person = one vote per startup, up to ${esc(b.votes_per_user)} startups, signed-in email-confirmed accounts only. Below, ⚠ marks unusual patterns (many votes in one minute, lots of brand-new accounts, few email domains). Open a startup to see its voters and remove fake votes — removed votes stop counting at once and can be restored.</div>
      <div class="card"><h2>Votes by startup</h2>${audit.length ? `<div class="tw"><table class="t cm-t"><thead><tr><th>Startup</th><th class="n">Valid</th><th class="n">Removed</th><th class="n">New accounts</th><th class="n">Max / min</th><th class="n">Email domains</th><th></th></tr></thead><tbody>${audit.map((r) => { const fl = flag(r);
        return `<tr><td><b>${esc(r.startup_name)}</b>${fl.length ? `<div class="cm-flag">⚠ ${esc(fl.join(" · "))}</div>` : ""}</td><td class="n">${fmtN(r.total)}</td><td class="n">${fmtN(r.voided)}</td><td class="n">${fmtN(r.fresh_accounts)}</td><td class="n">${fmtN(r.max_per_minute)}</td><td class="n">${fmtN(r.email_domains)}</td><td class="n"><button type="button" class="b b-line b-sm" data-a="voters" data-id="${esc(r.id)}" data-n="${esc(r.startup_name)}">Voters</button></td></tr>`; }).join("")}</tbody></table></div>` : `<div class="empty"><b>No approved startups yet</b>Votes appear here once startups are approved and voting opens.</div>`}</div>`;
    view._h.voters = (btn) => voters(btn.dataset.id, btn.dataset.n, id).then(() => viewVoting(view, id));
  }
  const votingOpenNow = (b) => b.published && b.stage === "voting" && (!b.vote_start || Date.now() >= +new Date(b.vote_start)) && (!b.vote_end || Date.now() <= +new Date(b.vote_end));
  async function voters(appId, name, batchId) {
    let vs, prof = {};
    try {
      vs = await fetchAll(() => sb.from("comp_votes").select("id,user_id,voided,void_reason,created_at").eq("application_id", appId).order("created_at", { ascending: false }).order("id"));
      const ids = [...new Set(vs.map((v) => v.user_id))];
      for (let i = 0; i < ids.length; i += 100) { const r = must(await sb.from("profiles").select("id,full_name").in("id", ids.slice(i, i + 100))) || []; r.forEach((p) => (prof[p.id] = p.full_name)); }
    } catch (e) { toast(errMsg(e), "err"); return; }
    let changed = false;
    await new Promise((resolve) => {
      const bg = document.createElement("div"); bg.className = "modal-bg";
      const body = () => `<p class="muted">${vs.filter((v) => !v.voided).length} valid · ${vs.filter((v) => v.voided).length} removed (showing the latest ${vs.length}).</p>${vs.length ? `<div class="tw"><table class="t cm-t"><thead><tr><th>Voter</th><th>When</th><th>Status</th><th></th></tr></thead><tbody>${vs.map((v) => `<tr><td>${esc(prof[v.user_id] || "Account " + String(v.user_id).slice(0, 8))}</td><td>${esc(fmtDT(v.created_at))}</td><td>${v.voided ? pill("paused", "Removed") + (v.void_reason ? ` <small class="muted">${esc(v.void_reason)}</small>` : "") : pill("live", "Counts")}</td><td class="n"><button type="button" class="b b-line b-sm" data-v="${v.voided ? "restore" : "void"}" data-u="${esc(v.user_id)}">${v.voided ? "Restore" : "Remove"}</button> <button type="button" class="b b-ghost b-sm" data-v="${v.voided ? "restoreall" : "voidall"}" data-u="${esc(v.user_id)}" title="All of this person's votes in this batch">All their votes</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><b>No votes yet</b></div>`}`;
      bg.innerHTML = `<div class="modal pr-modal wide" role="dialog" aria-modal="true" aria-label="Voters"><div class="pr-mh"><h2>Voters — ${esc(name)}</h2><button type="button" class="pr-mx" data-x="0" aria-label="Close">✕</button></div><div class="pr-mbody" id="vb">${body()}</div><div class="msg err" hidden></div><div class="acts"><button type="button" class="b b-line" data-x="0">Close</button></div></div>`;
      const done = () => { bg.remove(); document.removeEventListener("keydown", key); resolve(); };
      const key = (e) => { if (e.key === "Escape") done(); };
      let down = false; bg.addEventListener("mousedown", (e) => { down = e.target === bg; });
      bg.addEventListener("click", async (e) => {
        if (e.target === bg && down || e.target.closest("[data-x='0']")) return done();
        const t = e.target.closest("[data-v]"); if (!t) return;
        const k = t.dataset.v, all = k.endsWith("all"), doVoid = k.startsWith("void");
        let reason = null;
        if (doVoid) { reason = window.prompt(all ? "Why remove ALL this person's votes in this batch? (short reason)" : "Why remove this vote? (short reason)", "suspicious"); if (reason === null) return; }
        await busy(t, async () => {
          await rpc("admin_comp_void_votes", { p_batch: batchId, p_app: all ? null : appId, p_user: t.dataset.u, p_void: doVoid, p_reason: reason || null });
          changed = true; toast(doVoid ? "Vote removed ✓" : "Vote restored ✓", "ok");
          vs = await fetchAll(() => sb.from("comp_votes").select("id,user_id,voided,void_reason,created_at").eq("application_id", appId).order("created_at", { ascending: false }).order("id")); $("#vb", bg).innerHTML = body();
        });
      });
      document.addEventListener("keydown", key); document.body.appendChild(bg);
    });
    return changed;
  }

  /* a small "type a reason" box (used instead of the browser's prompt box) */
  function ask(title, label, def, opts) {
    opts = opts || {}; let out = null;
    return dialog({ title, ok: opts.ok || "OK", html: fld("as-v", label, opts.long ? txt("as-v", def || "", 3, 300) : inp("as-v", def || "", 'maxlength="300"')) + (opts.hint ? `<p class="muted">${esc(opts.hint)}</p>` : ""),
      onSave: async (bg) => { const v = val(bg, "as-v"); if (opts.required && !v) throw new Error("Please write something."); out = v; } }).then((ok) => (ok ? out : null));
  }

  /* ================================================================= JUDGING ================================================================= */
  const cq = (bid) => { let q = sb.from("comp_criteria").select("*"); q = bid ? q.eq("batch_id", bid) : q.is("batch_id", null); return q.order("sort", { ascending: true }).order("created_at", { ascending: true }); };
  async function critPanel(host, bid, onChange) {
    host.innerHTML = loadingCard();
    let rows; try { rows = must(await cq(bid)) || []; } catch (e) { host.innerHTML = errorCard(e); return; }
    if (!host.isConnected) return;
    const total = rows.filter((r) => r.active).reduce((a, r) => a + r.max_points, 0);
    host.innerHTML = `<div class="card"><div class="cm-bar"><div><h2>${bid ? "Judging marks" : "Default judging marks"}</h2><p class="muted" style="margin:0">${bid ? "What the judges mark each startup on. Total should be 100." : "Copied into every NEW batch. Existing batches are not changed."}</p></div><button type="button" class="b b-orange b-sm" data-ca="add">➕ Add</button></div>
      <div class="msg ${total === 100 ? "ok" : "err"}" style="margin-top:12px">Total of visible marks: <b>${total}</b> / 100 ${total === 100 ? "✓" : "— it should add up to 100 so the final score is a clean “out of 100”."}</div>
      ${rows.length ? `<div class="cm-fl">${rows.map((r, i) => `<div class="cm-f ${r.active ? "" : "off"}"><div class="cm-fm"><b>${esc(r.name_en)}</b> <span class="muted">${esc(r.name_bn)}</span><div class="meta"><span>${esc(r.desc_en || "")}</span></div></div><div class="cm-pts">${esc(r.max_points)}</div>
        <div class="acts"><button type="button" class="b b-ghost b-sm" data-ca="up" data-id="${esc(r.id)}" ${i === 0 ? "disabled" : ""} aria-label="Move up">▲</button><button type="button" class="b b-ghost b-sm" data-ca="down" data-id="${esc(r.id)}" ${i === rows.length - 1 ? "disabled" : ""} aria-label="Move down">▼</button><button type="button" class="b b-line b-sm" data-ca="edit" data-id="${esc(r.id)}">Edit</button><button type="button" class="b b-line b-sm" data-ca="toggle" data-id="${esc(r.id)}">${r.active ? "Hide" : "Show"}</button></div></div>`).join("")}</div>` : `<div class="empty"><b>No marks yet</b>Add what judges will mark (e.g. Problem &amp; solution — 15).</div>`}</div>`;
    const again = async () => { await critPanel(host, bid, onChange); if (onChange) onChange(); };
    host.onclick = (e) => {
      const b = e.target.closest("[data-ca]"); if (!b) return; e.preventDefault();
      const a = b.dataset.ca, r = rows.find((x) => x.id === b.dataset.id);
      if (a === "add") return critForm(null, bid, rows).then((ok) => ok && again());
      if (!r) return;
      if (a === "edit") return critForm(r, bid, rows).then((ok) => ok && again());
      busy(b, async () => {
        if (a === "toggle") { must(await sb.from("comp_criteria").update({ active: !r.active }).eq("id", r.id)); return again(); }
        const i = rows.indexOf(r), j = a === "up" ? i - 1 : i + 1; if (!rows[j]) return;
        const order = rows.slice(); order.splice(i, 1); order.splice(j, 0, r);
        for (let k = 0; k < order.length; k++) if (order[k].sort !== (k + 1) * 10) must(await sb.from("comp_criteria").update({ sort: (k + 1) * 10 }).eq("id", order[k].id));
        again();
      });
    };
  }
  function critForm(c, bid, rows) {
    const d = c || { name_en: "", name_bn: "", desc_en: "", desc_bn: "", max_points: 10, active: true };
    return dialog({
      title: c ? "Edit marks item" : "Add marks item", ok: c ? "Save" : "Add",
      html: `${c && bid ? `<div class="msg info">Changing the maximum re-calculates every startup's total. Marks above the new maximum are rejected when you next save them.</div>` : ""}${two(fld("cf-en", "Name (English)", inp("cf-en", d.name_en, 'maxlength="100"')), fld("cf-bn", "নাম (বাংলা)", inp("cf-bn", d.name_bn, 'maxlength="100"')))}
        ${two(fld("cf-de", "What judges look for (English)", inp("cf-de", d.desc_en, 'maxlength="300"')), fld("cf-db", "কী দেখা হবে (বাংলা)", inp("cf-db", d.desc_bn, 'maxlength="300"')))}
        ${fld("cf-pts", "Maximum marks", inp("cf-pts", d.max_points, 'inputmode="numeric"'), "1 to 100")}${chk("cf-act", "Visible / counted", d.active)}`,
      onSave: async (bg) => {
        const g = (i) => val(bg, i), n = num(g("cf-pts")); if (!g("cf-en") || !g("cf-bn")) throw new Error("Write the name in English and Bangla."); if (!Number.isInteger(n) || n < 1 || n > 100) throw new Error("Maximum marks must be a whole number from 1 to 100.");
        const row = { name_en: g("cf-en"), name_bn: g("cf-bn"), desc_en: g("cf-de") || null, desc_bn: g("cf-db") || null, max_points: n, active: g("cf-act") };
        if (c) must(await sb.from("comp_criteria").update(row).eq("id", c.id));
        else { let key = slug(g("cf-en")) || "item"; if (!/^[a-z]/.test(key)) key = "c_" + key; key = key.slice(0, 36); const used = new Set(rows.map((r) => r.key)); let k2 = key, i = 2; while (used.has(k2)) k2 = key.slice(0, 33) + "_" + i++;
          must(await sb.from("comp_criteria").insert(Object.assign(row, { key: k2, batch_id: bid || null, sort: (rows.reduce((m, r) => Math.max(m, r.sort || 0), 0) || 0) + 10 }))); }
        toast("Saved ✓", "ok");
      },
    });
  }
  async function viewJudging(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "judging") + `<div id="cp"></div><div id="sc">${loadingCard()}</div>`;
    const load = async () => {
      let apps, crit, scores;
      try {
        [apps, crit] = await Promise.all([fetchAll(() => sb.from("comp_applications").select("id,startup_name,founder_name,logo_url,judge_total,scores_updated_at,pitch_at,pitch_link,pitch_note,feedback,votes_count").eq("batch_id", id).eq("status", "approved").eq("prelim", "selected").order("startup_name").order("id")), cq(id).eq("active", true).then(must)]);
        const ids = (apps || []).map((a) => a.id); scores = [];
        for (let i = 0; i < ids.length; i += 100) scores = scores.concat(must(await sb.from("comp_scores").select("application_id,criterion_id,points,note").in("application_id", ids.slice(i, i + 100))) || []);
      } catch (e) { $("#sc", view).innerHTML = errorCard(e); return; }
      if (!view.isConnected) return;
      apps = apps || []; crit = crit || [];
      const st = { q: "", f: "all" };
      $("#sc", view).innerHTML = `<div class="card"><h2>Marks &amp; pitches <small class="muted">— startups selected for the final only</small></h2>
        <div class="msg info">Hold the pitch, then press <b>Enter marks</b>. Each save is shown to the public with the update time (if “marks public” is on) and the startup gets a notification. Leave a mark blank to clear it.</div>
        <div class="cm-tools"><input class="inp" id="q" type="search" placeholder="Search startup…" maxlength="60" aria-label="Search"><select class="sel" id="jf" style="max-width:220px"><option value="all">All startups</option><option value="todo">Not marked yet</option><option value="done">Marked</option><option value="nopitch">No pitch time</option></select></div><div id="jl" class="rows"></div></div>`;
      const paint = () => {
        const l = apps.filter((a) => (!st.q || (a.startup_name + " " + (a.founder_name || "")).toLowerCase().includes(st.q)) && (st.f === "all" || (st.f === "todo" && a.judge_total == null) || (st.f === "done" && a.judge_total != null) || (st.f === "nopitch" && !a.pitch_at)));
        $("#jl", view).innerHTML = l.length ? l.map((a) => `<div class="row cm-app"><div class="th co-logo">${a.logo_url ? `<img src="${esc(safeHref(a.logo_url))}" alt="" referrerpolicy="no-referrer">` : "🚀"}</div><div class="ti"><h3>${esc(a.startup_name)} <small class="muted">· ${esc(a.founder_name || "")}</small></h3><div class="meta">${a.judge_total != null ? pill("live", "Marks: " + a.judge_total + " / 100") : pill("draft", "Not marked")}${a.scores_updated_at ? `<span>updated ${esc(fmtDT(a.scores_updated_at))}</span>` : ""}<span>${a.pitch_at ? "🎤 " + esc(fmtDT(a.pitch_at)) : "🎤 no pitch time"}</span><span>🗳 ${fmtN(a.votes_count)}</span></div></div>
          <div class="acts"><button type="button" class="b b-orange b-sm" data-a="score" data-id="${esc(a.id)}">Enter marks</button><button type="button" class="b b-line b-sm" data-a="pitch" data-id="${esc(a.id)}">Pitch</button></div></div>`).join("") : `<div class="empty"><b>Nothing here</b>${apps.length ? "No startups match." : "Select startups for the final first (Applications tab → Preliminary selection)."}</div>`;
      };
      paint();
      let tq; $("#q", view).addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value.trim().toLowerCase(); paint(); }, 200); });
      $("#jf", view).addEventListener("change", (e) => { st.f = e.target.value; paint(); });
      view._h.score = (btn) => { const a = apps.find((x) => x.id === btn.dataset.id); scoreForm(a, crit, scores.filter((s) => s.application_id === a.id)).then((ok) => ok && load()); };
      view._h.pitch = (btn) => { const a = apps.find((x) => x.id === btn.dataset.id); pitchForm(a).then((ok) => ok && load()); };
    };
    await critPanel($("#cp", view), id, load);
    await load();
  }
  function scoreForm(a, crit, have) {
    const cur = {}; have.forEach((s) => (cur[s.criterion_id] = s));
    return dialog({
      title: "Marks — " + a.startup_name, ok: "Save marks", wide: true,
      html: `<div class="cm-sc">${crit.map((c) => `<div class="cm-sr"><div><b>${esc(c.name_en)}</b><small class="muted">${esc(c.desc_en || "")}</small></div><div class="cm-si"><input class="inp" data-pt="${esc(c.id)}" inputmode="decimal" value="${cur[c.id] ? esc(String(cur[c.id].points)) : ""}" aria-label="${esc(c.name_en)} marks"><span>/ ${esc(c.max_points)}</span></div><input class="inp" data-nt="${esc(c.id)}" maxlength="500" placeholder="Short comment (public, optional)" value="${cur[c.id] && cur[c.id].note ? esc(cur[c.id].note) : ""}" aria-label="Comment"></div>`).join("")}</div>
        <div class="cm-total">Total: <b id="sc-t">0</b> / ${crit.reduce((s, c) => s + c.max_points, 0)}</div>
        ${fld("sc-fb", "Overall feedback to the founder", txt("sc-fb", a.feedback || "", 3, 2000), "shown only to the founder")}${chk("sc-n", "Notify the founder and show an update on their timeline", true)}`,
      onOpen: (bg) => { const calc = () => { let t = 0; $$("[data-pt]", bg).forEach((i) => { const n = num(i.value); if (Number.isFinite(n)) t += n; }); $("#sc-t", bg).textContent = String(Math.round(t * 10) / 10); }; bg.addEventListener("input", calc); calc(); },
      onSave: async (bg) => {
        const sc = crit.map((c) => { const i = bg.querySelector(`[data-pt="${c.id}"]`), v = num(i.value); if (Number.isNaN(v)) throw new Error(`“${c.name_en}”: enter a number.`); if (v != null && (v < 0 || v > c.max_points)) throw new Error(`“${c.name_en}”: marks must be between 0 and ${c.max_points}.`); return { criterion_id: c.id, points: v, note: bg.querySelector(`[data-nt="${c.id}"]`).value.trim() || null }; });
        await rpc("admin_comp_set_scores", { p_app: a.id, p_scores: sc, p_feedback: val(bg, "sc-fb") || null, p_notify: val(bg, "sc-n") }); toast("Marks saved ✓", "ok");
      },
    });
  }
  function pitchForm(a) {
    return dialog({
      title: "Pitch — " + a.startup_name, ok: "Save pitch",
      html: `${fld("pt-at", "Pitch date & time (Bangladesh time)", inp("pt-at", toLocal(a.pitch_at), 'type="datetime-local"'), "leave empty to clear")}${fld("pt-link", "Meeting / video link", inp("pt-link", a.pitch_link, 'maxlength="300" placeholder="https://…"'), "optional — Zoom, Meet, YouTube live…")}${fld("pt-note", "Note for the founder", inp("pt-note", a.pitch_note, 'maxlength="300"'), "optional — e.g. 5 minutes pitch + 3 minutes questions")}`,
      onSave: async (bg) => { const l = val(bg, "pt-link"); if (l && !/^https:\/\//i.test(l)) throw new Error("The link must start with https://"); await rpc("admin_comp_set_pitch", { p_app: a.id, p_at: fromLocal(val(bg, "pt-at")), p_link: l || null, p_note: val(bg, "pt-note") || null }); toast("Pitch saved ✓ — the founder is notified", "ok"); },
    });
  }

  /* ================================================================= RESULTS ================================================================= */
  async function viewResults(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "results") + loadingCard();
    let apps, perks, sc;
    try {
      apps = (await fetchAll(() => sb.from("comp_applications").select("id,startup_name,founder_name,votes_count,judge_total,result,rank,award_en,award_bn,hidden").eq("batch_id", id).eq("status", "approved").eq("prelim", "selected").order("startup_name").order("id"))) || [];
      const ids = apps.map((a) => a.id); perks = [];
      for (let i = 0; i < ids.length; i += 100) perks = perks.concat(must(await sb.from("comp_app_perks").select("*").in("application_id", ids.slice(i, i + 100))) || []);
      sc = await rpc("admin_comp_stats", { p_batch: id });
    } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "results") + errorCard(e); return; }
    if (!view.isConnected) return;
    const top = apps.reduce((m, a) => Math.max(m, a.votes_count || 0), 0), jw = b.judge_weight / 100, vw = b.vote_weight / 100;
    apps.forEach((a) => { a.final = (Number(a.judge_total) || 0) * jw + (top > 0 ? ((a.votes_count || 0) / top) * 100 : 0) * vw; });
    apps.sort((x, y) => y.final - x.final || (y.votes_count || 0) - (x.votes_count || 0));
    const winners = apps.filter((a) => a.result === "winner");
    const pk = b.perks && b.perks.length ? b.perks : DEFAULT_PERK;
    const done = {}; perks.forEach((p) => (done[p.application_id + ":" + p.perk_key] = p));
    const unmarked = apps.filter((a) => a.judge_total == null).length;
    view.innerHTML = head(b.name_en, `<div class="acts"><button type="button" class="b b-orange" data-a="auto">🏆 Pick top ${esc(b.winners_count)} as winners</button><button type="button" class="b b-line" data-a="issue">🎓 Create certificates</button></div>`) + tabsBar(id, "results") + `
      ${unmarked ? `<div class="msg err">${unmarked} finalist${unmarked > 1 ? "s have" : " has"} no judge marks yet — they count as 0 marks in the ranking below.</div>` : ""}
      <div class="msg info"><b>Ranking</b> = judges' marks × ${esc(b.judge_weight)}% + vote score × ${esc(b.vote_weight)}% (the startup with the most votes gets 100). “Pick top ${esc(b.winners_count)}” sets the winners and awards (Champion, 1st &amp; 2nd Runner-up, Winner) for the whole batch — you can change any one afterwards. Winners appear publicly when the stage is <b>Results</b>.</div>
      <div class="tiles"><div class="tile"><small>Approved</small><b>${fmtN(apps.length)}</b></div><div class="tile g"><small>Winners set</small><b>${fmtN(winners.length)}</b></div><div class="tile"><small>Certificates</small><b>${fmtN(sc.certs || 0)}</b></div><div class="tile k"><small>Stage</small><b style="font-size:1.2rem">${esc(STG_L[b.stage])}</b></div></div>
      <div class="card"><h2>Ranking</h2>${apps.length ? `<div class="tw"><table class="t cm-t"><thead><tr><th class="n">#</th><th>Startup</th><th class="n">Votes</th><th class="n">Marks</th><th class="n">Final</th><th>Result</th><th></th></tr></thead><tbody>${apps.map((a, i) => `<tr class="${a.result === "winner" ? "on" : ""}"><td class="n">${i + 1}</td><td><b>${esc(a.startup_name)}</b> <small class="muted">${esc(a.founder_name || "")}</small></td><td class="n">${fmtN(a.votes_count)}</td><td class="n">${a.judge_total == null ? "—" : esc(String(a.judge_total))}</td><td class="n"><b>${(Math.round(a.final * 10) / 10).toFixed(1)}</b></td><td>${a.result === "winner" ? pill("live", "🏆 " + (a.award_en || "Winner") + (a.rank ? " #" + a.rank : "")) : a.result === "finalist" ? pill("sched", "Finalist" + (a.rank ? " #" + a.rank : "")) : a.result === "participant" ? pill("draft", "Participant") : pill("draft", "Not decided")}</td><td class="n"><button type="button" class="b b-line b-sm" data-a="res" data-id="${esc(a.id)}">Set result</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><b>No approved startups</b></div>`}</div>
      <div class="card"><h2>Winner perks tracker</h2><p class="muted">Tick each perk when you have delivered it. The winner sees the tick in “My competition”.</p>${winners.length ? `<div class="tw"><table class="t cm-t"><thead><tr><th>Winner</th>${pk.map((p) => `<th>${esc(p.icon || "")} ${esc(p.en || p.key)}</th>`).join("")}</tr></thead><tbody>${winners.map((a) => `<tr><td><b>${esc(a.startup_name)}</b></td>${pk.map((p) => { const d = done[a.id + ":" + p.key]; return `<td><button type="button" class="b ${d && d.done ? "b-green" : "b-line"} b-sm" data-a="perk" data-id="${esc(a.id)}" data-k="${esc(p.key)}" data-d="${d && d.done ? 1 : 0}" title="${d && d.note ? esc(d.note) : ""}">${d && d.done ? "✓ Done" : "Mark done"}</button></td>`; }).join("")}</tr>`).join("")}</tbody></table></div>` : `<div class="empty"><b>No winners yet</b>Pick winners above first.</div>`}</div>`;
    const reload = async () => { const y = window.scrollY; await viewResults(view, id); window.scrollTo(0, y); };
    view._h.auto = (btn) => busy(btn, async () => {
      if (!(await modal({ title: `Pick the top ${b.winners_count} as winners?`, body: "This sets result, rank and award for EVERY approved startup in this batch, replacing anything set by hand. Winners are shown publicly once the stage is “Results”.", ok: "Pick winners" }))) return;
      const r = await rpc("admin_comp_auto_rank", { p_batch: id }); toast(`${r.winners} winners set ✓`, "ok"); await reload();
    });
    view._h.issue = (btn) => busy(btn, async () => {
      if (!(await modal({ title: "Create certificates now?", body: "Certificates are made automatically when the stage becomes “Results”. Use this to create missing ones (for example after adding a team member). Existing certificates are never duplicated.", ok: "Create" }))) return;
      const r = await rpc("admin_comp_issue_certs", { p_batch: id }); toast(`Done ✓ ${r && r.issued != null ? r.issued + " new certificate(s)" : ""}`, "ok"); await reload();
    });
    view._h.res = (btn) => { const a = apps.find((x) => x.id === btn.dataset.id); resultForm(a).then((ok) => ok && reload()); };
    view._h.perk = (btn) => busy(btn, async () => {
      const on = btn.dataset.d !== "1"; let note = null;
      if (on) { note = await ask("Perk delivered", "Note (optional)", "", { ok: "Mark done", hint: "For example: article link, launch date." }); if (note === null) return; }
      await rpc("admin_comp_set_perk", { p_app: btn.dataset.id, p_key: btn.dataset.k, p_done: on, p_note: note || null }); await reload();
    });
  }
  function resultForm(a) {
    return dialog({
      title: "Result — " + a.startup_name, ok: "Save result",
      html: `${fld("rs-r", "Result", sel("rs-r", [["pending", "Not decided"], ["participant", "Participant (certificate only)"], ["finalist", "Finalist"], ["winner", "Winner"]], a.result))}
        <div id="rs-w">${two(fld("rs-rank", "Rank", inp("rs-rank", a.rank, 'inputmode="numeric"'), "1 = first"), fld("rs-aw", "Award title (English)", inp("rs-aw", a.award_en, 'maxlength="80" placeholder="Champion"')))}${fld("rs-ab", "পুরস্কারের নাম (বাংলা)", inp("rs-ab", a.award_bn, 'maxlength="80" placeholder="চ্যাম্পিয়ন"'))}</div>
        <p class="muted" style="font-size:.85rem">The award title is printed on the certificate. Certificates already created are replaced (a new number) when the result changes and you run “Create certificates”.</p>`,
      onOpen: (bg) => { const r = bg.querySelector("#rs-r"), w = bg.querySelector("#rs-w"), t = () => (w.hidden = !["winner", "finalist"].includes(r.value)); r.addEventListener("change", t); t(); },
      onSave: async (bg) => { const r = val(bg, "rs-r"), n = num(val(bg, "rs-rank")); if (["winner", "finalist"].includes(r) && n != null && (!Number.isInteger(n) || n < 1 || n > 1000)) throw new Error("Rank must be a whole number."); await rpc("admin_comp_set_result", { p_app: a.id, p_result: r, p_rank: ["winner", "finalist"].includes(r) ? n : null, p_award_en: val(bg, "rs-aw") || null, p_award_bn: val(bg, "rs-ab") || null }); toast("Result saved ✓", "ok"); },
    });
  }

  /* ================================================================= CERTIFICATES ================================================================= */
  let certLib = null;
  function loadCertLib() {
    if (certLib) return certLib;
    const add = (src) => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("Could not load " + src)); document.head.appendChild(s); });
    certLib = (window.qrcode ? Promise.resolve() : add("/js/vendor/qrcode.js?v=1.4.4")).then(() => (window.VOSB_CERT ? null : add("/js/certificate.js?v=20261208b"))).then(() => window.VOSB_CERT);
    certLib.catch(() => { certLib = null; });
    return certLib;
  }
  let certInfo = null;
  async function certSettings() { if (certInfo) return certInfo; try { const r = must(await sb.from("site_settings").select("value").eq("key", "comp_cert").maybeSingle()); certInfo = (r && r.value) || {}; } catch (e) { certInfo = {}; } return certInfo; }
  async function previewCert(c, b) {
    const [lib, info] = await Promise.all([loadCertLib(), certSettings()]);
    const cv = await lib.draw(Object.assign({}, c, { batch_en: b.name_en, batch_bn: b.name_bn }), info);
    cv.style.cssText = "width:100%;max-width:100%;height:auto;display:block;border-radius:6px;box-shadow:0 6px 24px rgba(0,0,0,.18)";
    await dialog({ title: "Certificate " + c.code, noSave: true, wide: true, html: `<div id="cv-host"></div><p><button type="button" class="b b-orange b-sm" id="cv-dl">⬇ Download PNG</button></p>`,
      onOpen: (bg) => { bg.querySelector("#cv-host").appendChild(cv); bg.querySelector("#cv-dl").addEventListener("click", () => cv.toBlob((bl) => { const u = URL.createObjectURL(bl), a = document.createElement("a"); a.href = u; a.download = "VOSB-certificate-" + c.code + ".png"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }, "image/png")); } });
  }
  async function viewCerts(view, id) {
    bind(view);
    const b = await batchRow(id);
    if (!b) { location.hash = "#/comp"; return; }
    view.innerHTML = head(b.name_en) + tabsBar(id, "certs") + loadingCard();
    let rows;
    try { rows = (await fetchAll(() => sb.from("comp_certificates").select("*").eq("batch_id", id).order("seq").order("id"))) || []; } catch (e) { view.innerHTML = head(b.name_en) + tabsBar(id, "certs") + errorCard(e); return; }
    if (!view.isConnected) return;
    const st = { q: "", f: "all", shown: 50 };
    const CL = { valid: ["live", "Valid"], revoked: ["paused", "Cancelled"], superseded: ["draft", "Replaced"] };
    view.innerHTML = head(b.name_en, `<div class="acts"><button type="button" class="b b-line b-sm" data-a="csv">⬇ Export CSV</button><button type="button" class="b b-line b-sm" data-a="issue">🎓 Create missing</button></div>`) + tabsBar(id, "certs") + `
      <div class="msg info">Every certificate has a unique number and a QR code. Anyone can check it on <b>/competition → Verify a certificate</b>. If a certificate was given by mistake, <b>cancel</b> it — the check page then shows “cancelled”. Certificates are made automatically when the stage becomes “Results”.</div>
      <div class="tiles"><div class="tile"><small>Total</small><b>${fmtN(rows.length)}</b></div><div class="tile g"><small>Valid</small><b>${fmtN(rows.filter((r) => r.status === "valid").length)}</b></div><div class="tile"><small>Winner</small><b>${fmtN(rows.filter((r) => r.kind === "winner" && r.status === "valid").length)}</b></div><div class="tile r"><small>Cancelled</small><b>${fmtN(rows.filter((r) => r.status === "revoked").length)}</b></div></div>
      <div class="card"><div class="cm-tools"><input class="inp" id="q" type="search" placeholder="Search number, name, startup…" maxlength="60" aria-label="Search"><select class="sel" id="cf" style="max-width:200px"><option value="all">All</option><option value="valid">Valid</option><option value="revoked">Cancelled</option><option value="superseded">Replaced</option></select></div><div id="cl"></div><div id="more" class="acts" style="justify-content:center;margin-top:12px"></div></div>`;
    const paint = () => {
      const l = rows.filter((r) => (st.f === "all" || r.status === st.f) && (!st.q || [r.code, r.holder_name, r.startup_name].some((x) => String(x || "").toLowerCase().includes(st.q)))), vis = l.slice(0, st.shown);
      $("#cl", view).innerHTML = vis.length ? `<div class="tw"><table class="t cm-t"><thead><tr><th>Number</th><th>Name</th><th>Startup</th><th>Type</th><th>Status</th><th></th></tr></thead><tbody>${vis.map((r) => `<tr><td><code class="co-trx">${esc(r.code)}</code></td><td><b>${esc(r.holder_name)}</b><br><small class="muted">${esc(r.holder_role)}</small></td><td>${esc(r.startup_name)}</td><td>${esc(r.kind === "winner" ? "🏆 " + (r.award_en || "Winner") : r.kind === "finalist" ? "Finalist" : "Participant")}</td><td>${pill(CL[r.status][0], CL[r.status][1])}${r.revoke_reason ? `<br><small class="muted">${esc(r.revoke_reason)}</small>` : ""}</td>
        <td class="n"><button type="button" class="b b-line b-sm" data-a="view" data-id="${esc(r.id)}">View</button> <button type="button" class="b b-ghost b-sm" data-a="copy" data-id="${esc(r.id)}" title="Copy verify link">🔗</button> ${r.status === "valid" ? `<button type="button" class="b b-ghost b-sm" data-a="revoke" data-id="${esc(r.id)}">Cancel</button>` : r.status === "revoked" ? `<button type="button" class="b b-ghost b-sm" data-a="restore" data-id="${esc(r.id)}">Restore</button>` : ""}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty"><b>${rows.length ? "No certificates match" : "No certificates yet"}</b>${rows.length ? "" : "They are created when the stage becomes “Results”."}</div>`;
      $("#more", view).innerHTML = l.length > vis.length ? `<button type="button" class="b b-line" data-a="more">Show more (${vis.length} of ${l.length})</button>` : "";
    };
    paint();
    let tq; $("#q", view).addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value.trim().toLowerCase(); st.shown = 50; paint(); }, 200); });
    $("#cf", view).addEventListener("change", (e) => { st.f = e.target.value; st.shown = 50; paint(); });
    const by = (btn) => rows.find((r) => r.id === btn.dataset.id);
    view._h.more = () => { st.shown += 50; paint(); };
    view._h.view = (btn) => busy(btn, () => previewCert(by(btn), b));
    view._h.copy = (btn) => copyText(`${location.origin}/competition#/verify/${by(btn).code}`).then(() => toast("Verify link copied ✓", "ok"));
    view._h.revoke = (btn) => busy(btn, async () => { const r = await ask("Cancel this certificate", "Reason", "", { required: true, ok: "Cancel certificate", hint: "The check page will show it as cancelled." }); if (r === null) return; await rpc("admin_comp_revoke_cert", { p_id: btn.dataset.id, p_revoke: true, p_reason: r }); toast("Certificate cancelled ✓", "ok"); await viewCerts(view, id); });
    view._h.restore = (btn) => busy(btn, async () => { await rpc("admin_comp_revoke_cert", { p_id: btn.dataset.id, p_revoke: false, p_reason: null }); toast("Certificate restored ✓", "ok"); await viewCerts(view, id); });
    view._h.issue = (btn) => busy(btn, async () => { const r = await rpc("admin_comp_issue_certs", { p_batch: id }); toast("Done ✓", "ok"); await viewCerts(view, id); });
    view._h.csv = () => { downloadCsv(`competition-${b.code}-certificates.csv`, [["Number", "Name", "Role", "Startup", "Type", "Award", "Rank", "Status", "Issued", "Reason"]].concat(rows.map((r) => [r.code, r.holder_name, r.holder_role, r.startup_name, r.kind, r.award_en, r.rank, r.status, r.issued_at, r.revoke_reason]))); toast("CSV downloaded ✓", "ok"); };
  }

  /* ================================================================= SETTINGS & DEFAULTS ================================================================= */
  async function viewSettings(view) {
    bind(view);
    view.innerHTML = head("Competition") + topTabs("settings") + loadingCard();
    let v = {};
    try { const r = must(await sb.from("site_settings").select("value").eq("key", "comp_cert").maybeSingle()); v = (r && r.value) || {}; } catch (e) { view.innerHTML = head("Competition") + topTabs("settings") + errorCard(e); return; }
    if (!view.isConnected) return;
    const i = (k, l, extra) => fld("cs-" + k, l, inp("cs-" + k, v[k], 'maxlength="120" ' + (extra || "")));
    view.innerHTML = head("Competition") + topTabs("settings") + `
      <div class="card"><h2>Certificate</h2><p class="muted">Printed on every certificate. Leave the name empty to print only the organisation line above the signature.</p>
        ${two(i("title_en", "Competition name (English)"), i("title_bn", "প্রতিযোগিতার নাম (বাংলা)"))}${i("signatory_name", "Signatory name", 'placeholder="e.g. Rakib Islam"')}${two(i("signatory_title_en", "Signatory title (English)", 'placeholder="Founder &amp; Editor"'), i("signatory_title_bn", "পদবি (বাংলা)", 'placeholder="প্রতিষ্ঠাতা ও সম্পাদক"'))}
        <div id="cs-msg" class="msg" hidden></div><div class="acts"><button type="button" class="b b-orange" data-a="save">Save certificate settings</button></div></div>
      <div id="fp"></div><div id="cp"></div>`;
    view._h.save = (btn) => busy(btn, async () => {
      const g = (k) => $("#cs-" + k, view).value.trim(), val2 = Object.assign({}, v, { title_en: g("title_en") || "National Startup Competition", title_bn: g("title_bn") || "জাতীয় স্টার্টআপ প্রতিযোগিতা", signatory_name: g("signatory_name"), signatory_title_en: g("signatory_title_en"), signatory_title_bn: g("signatory_title_bn") });
      must(await sb.from("site_settings").upsert({ key: "comp_cert", value: val2, updated_at: new Date().toISOString() }, { onConflict: "key" })); certInfo = null; v = val2; toast("Saved ✓ — new certificate downloads use these", "ok");
    });
    await fieldsPanel($("#fp", view), null);
    await critPanel($("#cp", view), null);
  }

  /* ================================================================= CUSTOMERS · PAYMENTS · COUPONS ================================================================= */
  const COUPON_ERR = { coupon_invalid: "not a valid code", coupon_not_for_service: "not for the competition" };
  async function viewCustomers(view) {
    bind(view);
    view.innerHTML = head("Competition customers") + topTabs("customers") + loadingCard();
    let rows;
    try { rows = (await rpc("admin_comp_customers")) || []; } catch (e) { view.innerHTML = head("Competition customers") + topTabs("customers") + errorCard(e); return; }
    if (!view.isConnected) return;
    const st = { q: "", f: "all", shown: 50 };
    const paidTotal = rows.reduce((a, r) => a + Number(r.paid || 0), 0), withCpn = rows.filter((r) => (r.coupons || []).length).length, again = rows.filter((r) => r.batches > 1).length, wins = rows.filter((r) => r.winners > 0).length;
    const FILTERS = [["all", "Everyone", rows.length], ["paid", "Paid", rows.filter((r) => Number(r.paid) > 0).length], ["coupon", "Used a coupon", withCpn], ["repeat", "Came back (2+ batches)", again], ["fin", "Finalists", rows.filter((r) => r.finalists > 0).length], ["win", "Winners", wins]];
    const match = (r) => {
      if (st.f === "paid" ? !(Number(r.paid) > 0) : st.f === "coupon" ? !(r.coupons || []).length : st.f === "repeat" ? !(r.batches > 1) : st.f === "fin" ? !(r.finalists > 0) : st.f === "win" ? !(r.winners > 0) : false) return false;
      const q = st.q.toLowerCase(); return !q || [r.full_name, r.email, r.phone, (r.coupons || []).join(" ")].some((x) => String(x || "").toLowerCase().includes(q));
    };
    view.innerHTML = head("Competition customers", `<button type="button" class="b b-line b-sm" data-a="csv">⬇ Export CSV</button>`) + topTabs("customers") + `
      <div class="tiles"><div class="tile"><small>People who applied</small><b>${fmtN(rows.length)}</b></div><div class="tile g"><small>Paid so far</small><b>${esc(bdt(paidTotal))}</b></div><div class="tile"><small>Used a coupon</small><b>${fmtN(withCpn)}</b></div><div class="tile k"><small>Came back again</small><b>${fmtN(again)}</b></div></div>
      <div class="card"><div class="cm-chips" id="chips">${FILTERS.map(([k, t, n]) => `<button type="button" class="chip${k === st.f ? " on" : ""}" data-a="f" data-k="${k}">${esc(t)} <i class="soft">${fmtN(n)}</i></button>`).join("")}</div>
        <div class="cm-tools"><input class="inp" id="q" type="search" placeholder="Search name, email, phone, coupon…" maxlength="60" aria-label="Search"></div><div id="list" class="rows"></div><div id="more" class="acts" style="justify-content:center;margin-top:12px"></div></div>`;
    const paint = () => {
      $$("#chips .chip", view).forEach((c) => c.classList.toggle("on", c.dataset.k === st.f));
      const l = rows.filter(match), vis = l.slice(0, st.shown);
      $("#list", view).innerHTML = vis.length ? vis.map((r) => `<div class="row pr-row"><div class="th co-logo">👤</div><div class="ti"><h3>${esc(r.full_name || "(no name)")} <small class="muted">· ${esc(r.email || "—")}</small></h3>
        <div class="meta"><span>📞 ${esc(r.phone || "—")}</span><span>🚀 ${fmtN(r.apps)} application${r.apps === 1 ? "" : "s"} in ${fmtN(r.batches)} batch${r.batches === 1 ? "" : "es"}</span><span>✅ ${fmtN(r.approved)} approved</span>${r.finalists ? `<span>⭐ ${fmtN(r.finalists)} in final</span>` : ""}${r.winners ? `<span>🏆 ${fmtN(r.winners)} won</span>` : ""}</div>
        <div class="meta"><span>💳 paid ${esc(bdt(r.paid))}</span>${r.waived ? `<span>🎟️ ${fmtN(r.waived)} free by coupon</span>` : ""}${(r.coupons || []).length ? `<span>coupon ${esc((r.coupons || []).join(", "))} · saved ${esc(bdt(r.discount))}</span>` : ""}<span>last: ${esc(fmtD(r.last_at))}</span></div></div>
        <div class="acts">${r.email ? `<a class="b b-line b-sm" href="mailto:${esc(r.email)}">✉ Email</a>` : ""}</div></div>`).join("") : `<div class="empty"><b>Nobody here yet</b>People appear once they send an application.</div>`;
      $("#more", view).innerHTML = l.length > vis.length ? `<button type="button" class="b b-line" data-a="more">Show more (${vis.length} of ${l.length})</button>` : "";
    };
    paint();
    let tq; $("#q", view).addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value.trim(); st.shown = 50; paint(); }, 200); });
    view._h.f = (c) => { st.f = c.dataset.k; st.shown = 50; paint(); };
    view._h.more = () => { st.shown += 50; paint(); };
    view._h.csv = () => downloadCsv("competition-customers-" + dhakaToday() + ".csv", [["Name", "Email", "Phone", "Applications", "Batches", "Approved", "In final", "Won", "Paid (BDT)", "Free by coupon", "Coupons", "Discount (BDT)", "First", "Last"]].concat(rows.filter(match).map((r) => [r.full_name, r.email, r.phone, r.apps, r.batches, r.approved, r.finalists, r.winners, r.paid, r.waived, (r.coupons || []).join(" "), r.discount, fmtD(r.first_at), fmtD(r.last_at)])));
  }

  const PAY_COLS = "id,batch_id,user_id,startup_name,founder_name,phone,status,pay_status,pay_amount,pay_method,pay_trx,pay_sender,pay_at,pay_note,pay_discount,pay_base,coupon_code,submitted_at";
  async function viewPayments(view) {
    bind(view);
    view.innerHTML = head("Competition payments & revenue") + topTabs("payments") + loadingCard();
    let rows, bl;
    try { [rows, bl] = await Promise.all([fetchAll(() => sb.from("comp_applications").select(PAY_COLS).neq("pay_status", "none").neq("status", "draft").order("pay_at", { ascending: false }).order("id")), loadBatches(true)]); } catch (e) { view.innerHTML = head("Competition payments & revenue") + topTabs("payments") + errorCard(e); return; }
    if (!view.isConnected) return;
    const bmap = {}; bl.forEach((b) => (bmap[b.id] = b));
    rows = (rows || []).filter((r) => bmap[r.batch_id] && !bmap[r.batch_id].is_sample);
    const sum = (l, k) => l.reduce((a, r) => a + Number(r[k] || 0), 0), live = rows.filter((r) => r.status !== "withdrawn");
    const verified = rows.filter((r) => r.pay_status === "verified"), pending = rows.filter((r) => r.pay_status === "pending" && r.status !== "withdrawn"), waived = rows.filter((r) => r.pay_status === "waived" && r.status !== "withdrawn");
    const disc = sum(live.filter((r) => r.coupon_code && ["pending", "verified", "waived"].includes(r.pay_status)), "pay_discount");
    const st = { f: "all", q: "", shown: 40 };
    const FILTERS = [["all", "All", rows.length], ["pending", "To check", pending.length], ["verified", "Paid", verified.length], ["rejected", "Rejected", rows.filter((r) => r.pay_status === "rejected").length], ["coupon", "Used a coupon", live.filter((r) => r.coupon_code).length], ["free", "Free by coupon", waived.length]];
    const match = (r) => {
      if (st.f === "coupon" ? !r.coupon_code : st.f === "free" ? r.pay_status !== "waived" : st.f !== "all" && r.pay_status !== st.f) return false;
      const q = st.q.toLowerCase(); return !q || [r.startup_name, r.founder_name, r.phone, r.pay_trx, r.pay_sender, r.coupon_code].some((x) => String(x || "").toLowerCase().includes(q));
    };
    const byB = {}; rows.forEach((r) => { const o = byB[r.batch_id] = byB[r.batch_id] || { paid: 0, n: 0, pend: 0, free: 0, disc: 0 }; if (r.pay_status === "verified") { o.paid += Number(r.pay_amount || 0); o.n++; } if (r.pay_status === "pending" && r.status !== "withdrawn") o.pend++; if (r.pay_status === "waived" && r.status !== "withdrawn") o.free++; if (r.coupon_code && r.status !== "withdrawn" && ["pending", "verified", "waived"].includes(r.pay_status)) o.disc += Number(r.pay_discount || 0); });
    view.innerHTML = head("Competition payments & revenue", `<button type="button" class="b b-line b-sm" data-a="csv">⬇ Export CSV</button>`) + topTabs("payments") + `
      <div class="tiles"><div class="tile g"><small>Collected (checked & paid)</small><b>${esc(bdt(sum(verified, "pay_amount")))}</b></div><div class="tile"><small>Waiting to be checked</small><b>${esc(bdt(sum(pending, "pay_amount")))}</b></div><div class="tile k"><small>Coupon discounts given</small><b>${esc(bdt(disc))}</b></div><div class="tile"><small>Free entries (100% coupon)</small><b>${fmtN(waived.length)}</b></div></div>
      <div class="card"><h2>By batch</h2><div class="tw"><table class="t cm-t"><thead><tr><th>Batch</th><th class="n">Paid</th><th class="n">Collected</th><th class="n">To check</th><th class="n">Free</th><th class="n">Discounts</th></tr></thead><tbody>${Object.keys(byB).length ? Object.keys(byB).map((id) => `<tr><td><a href="#/comp/${esc(id)}/apps">${esc(bmap[id].name_en)}</a> <small class="muted">${esc(bmap[id].code)}</small></td><td class="n">${fmtN(byB[id].n)}</td><td class="n">${esc(bdt(byB[id].paid))}</td><td class="n">${fmtN(byB[id].pend)}</td><td class="n">${fmtN(byB[id].free)}</td><td class="n">${esc(bdt(byB[id].disc))}</td></tr>`).join("") : `<tr><td colspan="6" class="muted">No payments yet.</td></tr>`}</tbody></table></div>
        <p class="muted" style="font-size:.85rem">To check a payment (match the TrxID with your bKash/Nagad SMS) open the batch → Applications → “Payment to check”. Rejected and withdrawn payments are not counted in “Collected”.</p></div>
      <div class="card"><div class="cm-chips" id="chips">${FILTERS.map(([k, t, n]) => `<button type="button" class="chip${k === st.f ? " on" : ""}" data-a="f" data-k="${k}">${esc(t)} <i class="soft">${fmtN(n)}</i></button>`).join("")}</div>
        <div class="cm-tools"><input class="inp" id="q" type="search" placeholder="Search startup, founder, phone, TrxID, coupon…" maxlength="60" aria-label="Search"></div><div id="list" class="rows"></div><div id="more" class="acts" style="justify-content:center;margin-top:12px"></div></div>`;
    const paint = () => {
      $$("#chips .chip", view).forEach((c) => c.classList.toggle("on", c.dataset.k === st.f));
      const l = rows.filter(match), vis = l.slice(0, st.shown);
      $("#list", view).innerHTML = vis.length ? vis.map((r) => `<div class="row pr-row"><div class="th co-logo">💳</div><div class="ti"><h3>${esc(r.startup_name)} <small class="muted">· ${esc(r.founder_name || "—")} · ${esc((bmap[r.batch_id] || {}).code || "")}</small></h3>
        <div class="meta">${pill(PAY_CLS[r.pay_status], PAY_ST[r.pay_status] || r.pay_status)}<span><b>${esc(bdt(r.pay_amount))}</b>${Number(r.pay_discount) > 0 ? ` <s class="muted">${esc(bdt(r.pay_base))}</s>` : ""}</span>${r.coupon_code ? `<span>🎟️ ${esc(r.coupon_code)} (−${esc(bdt(r.pay_discount))})</span>` : ""}${r.pay_method && r.pay_method !== "coupon" ? `<span>${esc(r.pay_method)}</span>` : ""}${r.pay_trx ? `<span>TrxID <code class="co-trx">${esc(r.pay_trx)}</code></span>` : ""}${r.pay_sender ? `<span>from ${esc(r.pay_sender)}</span>` : ""}<span>${esc(fmtDT(r.pay_at || r.submitted_at))}</span></div></div>
        <div class="acts"><a class="b b-line b-sm" href="#/comp/${esc(r.batch_id)}/apps">${r.pay_status === "pending" ? "Check it" : "Open"}</a></div></div>`).join("") : `<div class="empty"><b>Nothing here</b>No payments match.</div>`;
      $("#more", view).innerHTML = l.length > vis.length ? `<button type="button" class="b b-line" data-a="more">Show more (${vis.length} of ${l.length})</button>` : "";
    };
    paint();
    let tq; $("#q", view).addEventListener("input", (e) => { clearTimeout(tq); tq = setTimeout(() => { st.q = e.target.value.trim(); st.shown = 40; paint(); }, 200); });
    view._h.f = (c) => { st.f = c.dataset.k; st.shown = 40; paint(); };
    view._h.more = () => { st.shown += 40; paint(); };
    view._h.csv = () => downloadCsv("competition-payments-" + dhakaToday() + ".csv", [["Batch", "Startup", "Founder", "Phone", "Payment status", "Amount paid (BDT)", "Fee before coupon", "Coupon", "Discount (BDT)", "Method", "TrxID", "Sent from", "When", "Note"]].concat(rows.filter(match).map((r) => [(bmap[r.batch_id] || {}).name_en, r.startup_name, r.founder_name, r.phone, PAY_ST[r.pay_status], r.pay_amount, r.pay_base, r.coupon_code, r.pay_discount, r.pay_method, r.pay_trx, r.pay_sender, r.pay_at, r.pay_note])));
  }

  async function viewCoupons(view) {
    bind(view);
    view.innerHTML = head("Competition coupons") + topTabs("coupons") + loadingCard();
    let rows, used, bl;
    try { [rows, used, bl] = await Promise.all([sb.from("pr_coupons").select("*").eq("scope", "competition").order("created_at", { ascending: false }).then(must), fetchAll(() => sb.from("comp_applications").select("id,coupon_code,pay_discount,pay_status,status").not("coupon_code", "is", null).order("id")), loadBatches(true)]); } catch (e) { view.innerHTML = head("Competition coupons") + topTabs("coupons") + errorCard(e); return; }
    if (!view.isConnected) return;
    rows = rows || []; used = (used || []).filter((u) => u.status !== "withdrawn" && ["pending", "verified", "waived"].includes(u.pay_status));
    const uses = {}, given = {}; used.forEach((u) => { uses[u.coupon_code] = (uses[u.coupon_code] || 0) + 1; given[u.coupon_code] = (given[u.coupon_code] || 0) + Number(u.pay_discount || 0); });
    const bySlug = {}; bl.forEach((b) => (bySlug[b.slug] = b));
    const st = { removed: false }, now = Date.now();
    const state = (c) => c.deleted_at ? "removed" : !c.active ? "off" : c.expires_at && new Date(c.expires_at) < now ? "expired" : c.starts_at && new Date(c.starts_at) > now ? "scheduled" : c.max_uses && (uses[c.code] || 0) >= c.max_uses ? "used up" : "live";
    const where = (c) => (c.service_keys && c.service_keys.length ? "Only: " + c.service_keys.map((k) => (bySlug[String(k).replace(/^comp:/, "")] || {}).name_en || k).join(", ") : "All competition batches");
    const liveN = rows.filter((c) => state(c) === "live").length;
    view.innerHTML = head("Competition coupons", `<button type="button" class="b b-orange" data-a="add">➕ New coupon</button>`) + topTabs("coupons") + `
      <div class="tiles"><div class="tile g"><small>Live coupons</small><b>${fmtN(liveN)}</b></div><div class="tile"><small>Times used</small><b>${fmtN(used.length)}</b></div><div class="tile k"><small>Discount given</small><b>${esc(bdt(Object.values(given).reduce((a, v) => a + v, 0)))}</b></div></div>
      <div class="msg info"><b>Entry-fee coupons for the competition.</b> Founders type the code in the payment step of the application form. A <b>100% coupon</b> makes the entry free (no payment needed); a smaller one lowers the amount they send. A code only works for the competition — your PR and company-listing coupons are not affected. Use “Only these batches” to keep a code for one batch (for example an urgent extra batch).</div>
      <label class="chk" style="margin:0 2px 12px"><input type="checkbox" id="rm"> Show removed coupons</label><div class="rows" id="list"></div>`;
    const paint = () => {
      const l = rows.filter((c) => (st.removed ? !!c.deleted_at : !c.deleted_at));
      $("#list", view).innerHTML = l.length ? l.map((c) => { const s = state(c); return `<div class="row pr-row"><div class="th co-logo">🎟️</div><div class="ti"><h3><code class="co-trx">${esc(c.code)}</code> <small>· ${c.kind === "percent" ? esc(String(Number(c.value))) + "% off" + (c.max_discount ? " (max " + esc(bdt(c.max_discount)) + ")" : "") : esc(bdt(c.value)) + " off"}</small> ${pill(s === "live" ? "live" : s === "scheduled" ? "sched" : "draft", s)}</h3>
        <div class="meta"><span>🎯 ${esc(where(c))}</span><span>Used ${uses[c.code] || 0}${c.max_uses ? " / " + c.max_uses : ""}</span>${given[c.code] ? `<span>saved founders ${esc(bdt(given[c.code]))}</span>` : ""}<span>${c.per_user}× per person</span>${c.min_amount > 0 ? `<span>min fee ${esc(bdt(c.min_amount))}</span>` : ""}${c.expires_at ? `<span>until ${esc(fmtD(c.expires_at))}</span>` : ""}${c.note ? `<span class="muted">${esc(c.note)}</span>` : ""}</div></div>
        <div class="acts">${c.deleted_at ? `<button type="button" class="b b-green b-sm" data-a="restore" data-id="${esc(c.id)}">Restore</button>` : `<button type="button" class="b b-line b-sm" data-a="toggle" data-id="${esc(c.id)}">${c.active ? "Turn off" : "Turn on"}</button><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(c.id)}">Edit</button><button type="button" class="b b-ghost b-sm" data-a="remove" data-id="${esc(c.id)}">Remove</button>`}</div></div>`; }).join("")
        : `<div class="empty"><b>${st.removed ? "Nothing removed" : "No competition coupons yet"}</b>${st.removed ? "" : "Create one with “New coupon”."}</div>`;
    };
    paint();
    $("#rm", view).addEventListener("change", (e) => { st.removed = e.target.checked; paint(); });
    const reload = async () => { const y = window.scrollY; await viewCoupons(view); window.scrollTo(0, y); };
    const byId = (id) => rows.find((c) => c.id === id), upd = async (id, patch) => must(await sb.from("pr_coupons").update(patch).eq("id", id));
    view._h.toggle = (b) => busy(b, async () => { const c = byId(b.dataset.id); await upd(c.id, { active: !c.active }); await reload(); });
    view._h.remove = (b) => busy(b, async () => { if (!(await modal({ title: "Remove this coupon?", body: "It stops working. Applications that already used it keep their discount, and you can restore it any time.", ok: "Remove", danger: true }))) return; await upd(b.dataset.id, { deleted_at: new Date().toISOString(), active: false }); await reload(); });
    view._h.restore = (b) => busy(b, async () => { await upd(b.dataset.id, { deleted_at: null }); await reload(); });
    view._h.add = () => cpnForm(null, bl).then((ok) => ok && reload());
    view._h.edit = (b) => cpnForm(byId(b.dataset.id), bl).then((ok) => ok && reload());
  }
  function cpnForm(c, bl) {
    const n = !c; c = c || { code: "", kind: "percent", value: 100, min_amount: 0, max_discount: null, service_keys: [], starts_at: null, expires_at: null, max_uses: null, per_user: 1, active: true, note: "" };
    const picked = new Set((c.service_keys || []).map((k) => String(k).replace(/^comp:/, ""))), mode = picked.size ? "sel" : "all", list = bl.filter((b) => !b.is_sample && !b.deleted_at);
    const html = `<div class="cm-three">${fld("c-code", "Code *", inp("c-code", c.code, 'maxlength="24" autocapitalize="characters" placeholder="FREEENTRY" style="text-transform:uppercase"' + (n ? "" : " disabled")), "A–Z, 0–9, - _ (3–24)")}${fld("c-kind", "Type", sel("c-kind", [["percent", "Percent (%)  — 100 = free entry"], ["fixed", "Fixed amount (৳)"]], c.kind))}${fld("c-val", "Value *", inp("c-val", c.value, 'inputmode="decimal"'))}</div>
      <div class="cm-three">${fld("c-min", "Minimum entry fee (৳)", inp("c-min", c.min_amount || 0, 'inputmode="decimal"'), "usually 0")}${fld("c-max", "Max discount (৳)", inp("c-max", c.max_discount == null ? "" : c.max_discount, 'inputmode="decimal" placeholder="optional"'), "for % coupons")}${fld("c-pu", "Uses per person", inp("c-pu", c.per_user, 'inputmode="numeric"'))}</div>
      <div class="cm-three">${fld("c-mu", "Total uses", inp("c-mu", c.max_uses == null ? "" : c.max_uses, 'inputmode="numeric" placeholder="unlimited"'))}${fld("c-st", "Starts (Dhaka time)", inp("c-st", toLocal(c.starts_at), 'type="datetime-local"'))}${fld("c-ex", "Expires (Dhaka time)", inp("c-ex", toLocal(c.expires_at), 'type="datetime-local"'))}</div>
      <h3 class="cm-h3">🎯 Where does this coupon work?</h3>${fld("c-ap", "Applies to", sel("c-ap", [["all", "All competition batches"], ["sel", "Only the batches I tick below…"]], mode))}
      <div class="cm-checks" id="c-selbox"${mode === "sel" ? "" : " hidden"}>${list.map((b) => `<label class="chk"><input type="checkbox" data-sk="${esc(b.slug)}"${picked.has(b.slug) ? " checked" : ""}> ${esc(b.name_en)} <small class="muted">${esc(b.code)}</small></label>`).join("") || `<p class="muted">No batches yet.</p>`}</div>
      ${fld("c-note", "Note (private)", inp("c-note", c.note || "", 'maxlength="200"'))}${chk("c-ac", "Coupon is active", c.active)}`;
    return dialog({ title: n ? "New competition coupon" : "Edit coupon", html, wide: true,
      onOpen: (bg) => bg.addEventListener("change", (e) => { if (e.target.id === "c-ap") bg.querySelector("#c-selbox").hidden = e.target.value !== "sel"; }),
      onSave: async (bg) => {
        const code = n ? val(bg, "c-code").toUpperCase() : c.code, value = num(val(bg, "c-val")), kind = val(bg, "c-kind"), mu = num(val(bg, "c-mu")), pu = num(val(bg, "c-pu")), mn = num(val(bg, "c-min")), mxd = num(val(bg, "c-max")), ap = val(bg, "c-ap");
        if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new Error("Code must be 3–24 characters: A–Z, 0–9, - or _.");
        if (!value || Number.isNaN(value) || value <= 0) throw new Error("Enter the discount value.");
        if (kind === "percent" && value > 100) throw new Error("A percent coupon cannot be more than 100.");
        if ([mu, pu, mn, mxd].some((x) => Number.isNaN(x))) throw new Error("Please check the numbers.");
        const keys = ap === "sel" ? [...bg.querySelectorAll("[data-sk]:checked")].map((x) => "comp:" + x.dataset.sk) : [];
        if (ap === "sel" && !keys.length) throw new Error("Tick at least one batch (or pick “All competition batches”).");
        const row = { kind, value, min_amount: mn || 0, max_discount: kind === "percent" ? mxd : null, scope: "competition", per_user: pu || 1, max_uses: mu || null, starts_at: fromLocal(val(bg, "c-st")), expires_at: fromLocal(val(bg, "c-ex")), service_keys: keys.length ? keys : null, active: val(bg, "c-ac"), note: val(bg, "c-note") || null };
        if (row.starts_at && row.expires_at && row.expires_at <= row.starts_at) throw new Error("The expiry must be after the start.");
        try { if (n) must(await sb.from("pr_coupons").insert(Object.assign({ code }, row))); else must(await sb.from("pr_coupons").update(row).eq("id", c.id)); }
        catch (e) { if (/duplicate|unique/i.test(errMsg(e))) throw new Error("This code already exists (it may be a PR or company coupon — pick another code)."); throw e; }
      } });
  }


  /* ================================================================= TRASH TAB (last tab) ================================================================= */
  async function viewCompTrash(view) {
    bind(view);
    view.innerHTML = head("Competition") + topTabs("trash") + loadingCard();
    let list;
    try { list = (await loadBatches(true)).filter((b) => b.deleted_at); } catch (e) { view.innerHTML = head("Competition") + topTabs("trash") + errorCard(e); return; }
    if (!view.isConnected) return;
    view.innerHTML = head("Competition") + topTabs("trash") + `<p class="muted">Deleted batches wait here. Nothing is erased for good — press Restore to bring one back (it comes back unpublished). Everything deleted anywhere else in the admin is in the central <a href="#/trash">Trash</a> (last item of the side menu); both places show the same batches.</p>` +
      (list.length ? `<div class="rows">${list.map((b) => `<div class="row pr-row cm-trashed"><div class="th co-logo">🗑</div><div class="ti"><h3>${esc(b.name_en)} <small class="muted">· ${esc(b.code)}</small></h3><div class="meta">${pill("draft", "In Trash · " + fmtD(b.deleted_at))}</div><div class="acts"><button type="button" class="b b-orange b-sm" data-a="restore" data-id="${esc(b.id)}">♻️ Restore</button></div></div></div>`).join("")}</div>`
        : `<div class="card empty"><b>Trash is empty</b>Deleted batches will show here.</div>`);
    view._h.restore = (btn) => busy(btn, async () => { await rpc("admin_comp_batch_trash", { p_batch: btn.dataset.id, p_trash: false }); batchCache = null; toast("Restored ✓ — it is not published; tick Published in Edit when ready.", "ok"); await viewCompTrash(view); });
  }

  /* ================================================================= ROUTER ================================================================= */
  const handles = (h) => h === "comp" || h.indexOf("comp/") === 0;
  async function render(h, view) {
    const p = h.split("/").filter(Boolean);
    if (p.length === 1) return viewBatches(view);
    if (p[1] === "settings") return viewSettings(view);
    if (p[1] === "customers") return viewCustomers(view);
    if (p[1] === "payments") return viewPayments(view);
    if (p[1] === "coupons") return viewCoupons(view);
    if (p[1] === "trash") return viewCompTrash(view);
    const id = p[1], tab = p[2] || "overview";
    if (!/^[0-9a-f-]{36}$/i.test(id)) { location.hash = "#/comp"; return; }
    view.innerHTML = loadingCard();
    if (tab === "overview") return viewOverview(view, id);
    if (tab === "updates") return viewUpdates(view, id);
    if (tab === "form") return viewForm(view, id);
    if (tab === "apps") return viewApps(view, id);
    if (tab === "voting") return viewVoting(view, id);
    if (tab === "judging") return viewJudging(view, id);
    if (tab === "results") return viewResults(view, id);
    if (tab === "certs") return viewCerts(view, id);
    location.hash = "#/comp/" + id + "/overview";
  }

  window.VOSB_ADMIN_COMP_RESET = () => { batchCache = null; };   // the Trash page restores a batch: forget the cached list
  return { handles, render, refreshBadges, attention };
};
