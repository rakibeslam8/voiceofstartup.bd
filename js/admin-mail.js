/* Voice of Startup Bangladesh — admin: Mail center (owner only).
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_MAIL(context) once and delegates these routes:
     mail (who got which e-mail, fix / cancel / send again) · mail/send (an update to everyone or chosen people) · mail/edit (wording + switch for every automatic e-mail)
   Security: this file is only a UI. Everything is read and written through the admin_mail_* database functions, which check is_admin() themselves
   (tables mail_overrides / mail_broadcasts / comp_mail_outbox have no browser access at all). All text is escaped before it is shown. */
/* Mail meter: two bars in the same style as the "Free plan usage" card.
   Bar 1 = e-mails sent today (counted from 0 at the daily reset, not a rolling 24 hours) against the free sending limit (300). Bar 2 = how much of what is queued has gone out.
   Used by Mail center and by Admin → Today. Input is the result of admin_mail_status; all text is escaped. */
window.VOSB_MAIL_LIMIT = 300;   // fallback only; the real number comes from admin_mail_status.limit
/* "about 3 days 4 hours" style text for a number of minutes */
window.VOSB_MAIL_WAIT = function (min) {
  min = Math.max(0, Math.round(Number(min) || 0));
  if (min <= 2) return "a few minutes";
  if (min < 60) return "about " + min + " minutes";
  if (min < 1440) { const h = Math.round(min / 60); return "about " + h + (h === 1 ? " hour" : " hours"); }
  const d = Math.floor(min / 1440), h = Math.round((min % 1440) / 60);
  return "about " + d + (d === 1 ? " day" : " days") + (h && d < 3 ? " " + h + (h === 1 ? " hour" : " hours") : "");
};
/* What a send of n e-mails will do. Group updates and reminders are the lowest lane: they use only what is left after the last 100 slots
   of the daily limit are kept free for important mail (invoices, payments, help replies, alerts). */
window.VOSB_MAIL_FORECAST = function (ms, n, fmtN, bell) {
  if (bell === undefined) bell = true;
  if (!ms || ms.limit == null || !(n > 0)) return "";
  const lim = Number(ms.limit) || window.VOSB_MAIL_LIMIT, room = Math.max(0, Number(ms.room) || 0), waiting = Math.max(0, Number(ms.waiting_total) || 0);
  const free = Math.max(0, room - 100 - waiting);
  if (n <= free) return `Good: all ${fmtN(n)} e-mails can go out ${waiting ? "after the " + fmtN(waiting) + " already waiting, " : ""}within about ${Math.max(2, Math.ceil(n / 20))} minutes.`;
  const rest = n - free, days = Math.max(1, Math.ceil(rest / Math.max(1, lim - 100)));
  return `${free < 1 ? "None of the " + fmtN(n) + " e-mails can go out right now" : "Only about " + fmtN(free) + " of the " + fmtN(n) + " e-mails can go out now"} (${fmtN(waiting)} are already waiting and ${fmtN(lim - room)} of ${fmtN(lim)} are used today). ${free < 1 ? "They" : "The other " + fmtN(rest)} follow over about ${days} ${days === 1 ? "day" : "days"}, because group updates only use the room that important mail does not need. ${bell ? "Everyone still gets the bell message at once. To avoid the wait, untick “Also send by e-mail” or choose a smaller group." : "They go out by themselves, you can close the page."} If it cannot wait, use “Send urgent”.`;
};
/* Mail meter: two bars in the same style as the "Free plan usage" card. Used by Mail center and Admin → Today. Input = admin_mail_status. All text is escaped. */
window.VOSB_MAIL_METER = function (ms, esc, fmtN) {
  if (!ms || typeof ms !== "object" || ms.sent_24h == null) return "";
  const n = (v) => Math.max(0, Number(v) || 0), LIM = n(ms.limit) || window.VOSB_MAIL_LIMIT;
  const sent = n(ms.sent_24h), room = Math.max(0, LIM - sent);
  const waiting = ms.waiting_total != null ? n(ms.waiting_total) : n(ms.comp_queued) + n(ms.help_queued) + (ms.nl_active ? Math.max(0, n(ms.nl_total) - n(ms.nl_sent)) : 0);
  const held = n(ms.comp_later), failed = n(ms.comp_failed) + n(ms.help_failed) + n(ms.nl_failed);
  const p1 = sent / LIM, total = sent + waiting, p2 = total ? sent / total : 1;
  const col = (p) => (p >= 0.9 ? "#c0392b" : p >= 0.7 ? "#d98a00" : "#2e7d4f");
  const bar = (label, pct, text, p, c) => `<div style="margin:16px 0"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><b style="font-size:.98rem;line-height:1.3">${esc(label)}</b>${pct ? `<b style="font-size:1rem;white-space:nowrap">${esc(pct)}</b>` : ""}</div><div style="height:12px;border-radius:7px;background:rgba(0,0,0,.09);overflow:hidden;margin:7px 0 6px" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(Math.min(1, p) * 100)}"><div style="height:100%;width:${Math.max(p > 0 ? 2 : 0, Math.min(100, Math.round(p * 100)))}%;background:${c}"></div></div><div style="font-size:.84rem;line-height:1.4">${esc(text)}</div></div>`;
  const cls = p1 >= 0.9 ? "bad" : p1 >= 0.7 ? "warn" : "ok";
  /* all-time total (update-126); older databases without it simply show nothing */
  let totalHtml = "";
  if (ms.sent_total_comp != null) {
    const tc = n(ms.sent_total_comp), th = n(ms.sent_total_help), tn = n(ms.sent_total_nl), all = tc + th + tn;
    let since = "";
    try { if (ms.sent_first_at) since = " · since " + new Date(ms.sent_first_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }); } catch (e) { since = ""; }
    totalHtml = `<div style="margin:16px 0 0;padding-top:14px;border-top:1px solid rgba(0,0,0,.08)"><div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px"><b style="font-size:.98rem;line-height:1.3">Sent overall</b><b style="font-size:1.35rem;white-space:nowrap">${esc(fmtN(all))}</b></div><div class="muted" style="font-size:.86rem;line-height:1.5;margin-top:4px">All e-mails sent so far${esc(since)}<br>Member &amp; alert mail ${esc(fmtN(tc))} · Help desk ${esc(fmtN(th))} · Newsletter ${esc(fmtN(tn))}</div></div>`;
  }
  /* the count restarts from 0 at the daily reset (update-127) */
  let resetTxt = "";
  if (ms.resets_at) {
    try {
      const at = new Date(ms.resets_at), mins = Math.max(0, Math.round((at.getTime() - Date.now()) / 60000));
      const clock = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" });
      const left = mins >= 60 ? Math.floor(mins / 60) + " h " + (mins % 60) + " min" : mins + " min";
      resetTxt = ` · starts again from 0 at ${clock} (Dhaka time), in ${left}`;
    } catch (e) { resetTxt = ""; }
  }
  /* newsletter limit (update-128): the newsletter may use only part of the daily limit, the rest stays for important mail */
  let newsBar = "";
  if (ms.news_cap != null) {
    const nc = n(ms.news_cap), nt = n(ms.news_today), pn = nc ? nt / nc : 0;
    newsBar = bar("Newsletter today", Math.min(100, Math.round(pn * 100)) + "%", (ms.winddown ? `${fmtN(nt)} newsletter e-mails today · last minutes before the reset: the unused part of today's ${fmtN(LIM)} is being used` : `${fmtN(nt)} of ${fmtN(nc)} newsletter e-mails · ${fmtN(Math.max(0, LIM - nc))} a day stay free for important mail`), pn, col(pn));
  }
  const notes = [];
  if (waiting > 0) notes.push(`${fmtN(waiting)} e-mail${waiting === 1 ? " is" : "s are"} waiting. Everything should be sent in ${window.VOSB_MAIL_WAIT(ms.eta_minutes)}${waiting > room ? " (the daily limit is the reason)" : ""}. They go out by themselves, oldest first.`);
  if (ms.winddown) notes.push(`It is the last ${fmtN(n(ms.winddown_min) || 30)} minutes before the daily reset. Whatever is still unused today is being used now by the waiting mail and the newsletter, so none of the ${fmtN(LIM)} is wasted.`);
  if (held > 0) notes.push(`${fmtN(held)} of them are lower priority (competition updates, group updates, reminders). They wait so invoices, payment notices, help replies and your alerts always go first.`);
  if (failed > 0) notes.push(`${fmtN(failed)} e-mail${failed === 1 ? "" : "s"} failed. Open Mail center → Sent & waiting and use “Send again”.`);
  return `<div class="card" style="margin:14px 0${cls === "ok" ? "" : ";border-left:4px solid " + col(cls === "bad" ? 1 : 0.8)}"><h2 style="margin:0 0 8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px">E-mail sending today <span class="pill ${cls === "ok" ? "live" : cls === "bad" ? "p-rejected" : "pay-pending"}">${cls === "ok" ? "plenty of room" : cls === "bad" ? "almost at the limit" : "getting busy"}</span></h2>
    ${bar("Sent today", Math.min(100, Math.round(p1 * 100)) + "%", `${fmtN(sent)} of ${fmtN(LIM)} e-mails${resetTxt}`, p1, col(p1))}
    ${newsBar}
    ${bar("Waiting e-mails", waiting ? Math.round(p2 * 100) + "% sent" : "", waiting ? `${fmtN(sent)} sent · ${fmtN(waiting)} still to send` : "All sent ✓", p2, "#2e7d4f")}
    ${totalHtml}
    ${notes.length ? `<ul style="margin:10px 0 0 18px;font-size:.88rem;line-height:1.5">${notes.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="muted" style="margin:6px 0 0">The free e-mail plan allows ${fmtN(LIM)} e-mails a day, shared by member, help-desk and newsletter mail.</p>`}</div>`;
};

window.VOSB_ADMIN_MAIL = function (X) {
  "use strict";
  const { sb, esc, toast, modal, fmtDT, fmtN, $, $$ } = X;

  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const rpc = async (name, args) => must(await sb.rpc(name, args || {}));
  async function busy(b, fn) {
    if (b) b.disabled = true;
    try { await fn(); } catch (e) { toast(errMsg(e), "err"); }
    finally { if (b && b.isConnected) b.disabled = false; }
  }
  const handles = (h) => h === "mail" || h.indexOf("mail/") === 0;
  const snip = (s, n) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

  const KIND = { update: "Update from you", welcome: "Welcome", order: "PR order", company: "Company & account", comp: "Competition", sub: "Subscription", help: "Help desk", invoice: "Invoice", admin: "Admin alert (to you)" };
  const KIND_NOTE = { welcome: "Sent once to each new member", order: "PR order and payment notices", company: "Company directory and account notices", comp: "National Startup Competition updates and certificates", sub: "Monthly plan notices", update: "Updates you sent from Send an update", invoice: "Invoice after a verified payment", help: "Replies from the help chat", admin: "Alerts and the daily reminder sent to you" };
  const ST = { queued: ["Waiting to send", "sched"], later: ["Waiting for room (lower priority)", "sched"], waiting: ["Waiting for confirmation", "sched"], sending: ["Sending…", "sched"], sent: ["Sent", "live"], failed: ["Failed", "top"], expired: ["Expired", "draft"], cancelled: ["Cancelled", "draft"], skipped: ["Skipped", "draft"] };
  const stPill = (s) => { const t = ST[s] || [s, "draft"]; return `<span class="pill ${t[1]}">${esc(t[0])}</span>`; };
  const DEL = { hard_bounce: ["Bounced", "top"], blocked: ["Blocked", "top"], spam: ["Marked spam", "top"], invalid_email: ["Bad address", "top"], soft_bounce: ["Delayed", "draft"], unsubscribed: ["Unsubscribed", "draft"], delivered: ["Delivered", "live"] };
  const delPill = (d) => { const t = DEL[d]; return t ? ` <span class="pill ${t[1]}">${esc(t[0])}</span>` : ""; };
  const EDITABLE = ["queued", "later", "waiting", "failed", "cancelled", "expired"];

  let MS = null;   // last mail status (for the meter)
  const meterHtml = () => `<div class="ml-meter">${MS ? window.VOSB_MAIL_METER(MS, esc, fmtN) : ""}</div>`;
  async function refreshMeter(view) {
    try { MS = await rpc("admin_mail_status"); } catch (e) { return; }
    const el = view && view.isConnected ? view.querySelector(".ml-meter") : null;
    if (el) el.innerHTML = MS ? window.VOSB_MAIL_METER(MS, esc, fmtN) : "";
  }
  const head = (cur) => `<div class="page-h"><h1>Mail center</h1><a class="b b-line" href="#/newsletter">✉️ Newsletter</a></div>
    <div class="cm-chips ml-tabs">${[["mail", "Sent &amp; waiting"], ["mail/who", "Who got what"], ["mail/send", "Send an update"], ["mail/edit", "Edit e-mails"]].map(([r, t]) => `<a class="chip ${cur === r ? "on" : ""}" href="#/${r}">${t}</a>`).join("")}</div>${meterHtml()}`;
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;

  /* a simple pop-up that holds a form */
  function sheet(html) {
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `<div class="modal ml-modal" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { bg.remove(); document.removeEventListener("keydown", key); };
    const key = (e) => { if (e.key === "Escape") close(); };
    bg.addEventListener("click", (e) => { if (e.target === bg || e.target.closest("[data-close]")) close(); });
    document.addEventListener("keydown", key);
    document.body.appendChild(bg);
    return { el: bg, close };
  }

  /* ================================================================= 1. SENT & WAITING ================================================================= */
  const S = { q: "", status: "", src: "all", kind: "", off: 0 };   // kept while the owner moves between tabs
  const PAGE = 30;

  const SUPR = { hard_bounce: "Address does not exist", blocked: "Blocked by the mailbox", spam: "Marked as spam", invalid_email: "Not a valid address", unsubscribed: "Unsubscribed" };
  async function drawSupp(box, view) {
    let rows = [];
    try { rows = (await rpc("admin_mail_suppressions")) || []; } catch (e) { box.innerHTML = `<h2>Addresses we stopped sending to</h2><div class="msg err">${esc(errMsg(e))}</div>`; return; }
    if (!view.isConnected) return;
    box.innerHTML = `<h2>Addresses we stopped sending to</h2>
      <p class="muted" style="margin:4px 0 10px">When Brevo tells us an address bounced, was blocked, was marked as spam or unsubscribed, we stop sending to it so the sender name stays healthy. Unsubscribed people still get invoices and payment mail. Use "Allow again" if the address was fixed.</p>
      ${rows.length ? `<div class="ml-rows">${rows.map((r) => `<div class="ml-row"><span class="ml-main"><b>${esc(r.email)}</b><small>${esc(SUPR[r.reason] || r.reason)}${r.reason_text ? " · " + esc(snip(r.reason_text, 80)) : ""} · ${esc(fmtDT(r.last_at))}${r.hits > 1 ? " · " + fmtN(r.hits) + " times" : ""}</small></span><span class="ml-side"><button type="button" class="b b-line b-sm" data-allow="${esc(r.email)}">Allow again</button></span></div>`).join("")}</div>` : `<div class="empty"><b>None yet</b>Bounces show here once the Brevo link is switched on.</div>`}`;
    box.onclick = (e) => {
      const b = e.target.closest("[data-allow]"); if (!b) return;
      if (!window.confirm("Allow e-mails to " + b.dataset.allow + " again?")) return;
      busy(b, async () => { await rpc("admin_mail_suppression_clear", { p_email: b.dataset.allow }); toast("This address is allowed again ✓", "ok"); drawSupp(box, view); }).catch(() => {});
    };
  }
  async function drawLimit(box, view) {
    let ms = null;
    try { ms = await rpc("admin_mail_status"); } catch (e) { box.innerHTML = ""; return; }
    if (!view.isConnected) return;
    const cur = Number(ms && ms.limit) || 300;
    box.innerHTML = `<h2>Daily e-mail limit</h2>
      <p class="muted" style="margin:4px 0 10px">The site holds back lower-priority mail when it gets close to this number. It must be the same as your Brevo plan (free plan: 300) and the <code>DAILY_LIMIT</code> secret in Supabase → Edge Functions → Secrets. If you change one, change all three.</p>
      <div class="ml-tools"><input class="inp" id="ml-limv" type="number" min="20" max="20000" step="10" value="${cur}" style="max-width:140px" aria-label="Daily limit"><button type="button" class="b b-orange" data-limsave="1">Save</button></div>`;
    box.onclick = (e) => {
      const b = e.target.closest("[data-limsave]"); if (!b) return;
      const v = parseInt($("#ml-limv", box).value, 10);
      if (!(v >= 20 && v <= 20000)) { toast("Enter a number from 20 to 20000", "err"); return; }
      busy(b, async () => { await rpc("admin_mail_limit_set", { p_limit: v }); window.VOSB_MAIL_LIMIT = v; toast("Saved. Remember to keep the Supabase secret DAILY_LIMIT the same ✓", "ok"); }).catch(() => {});
    };
  }

  async function viewLog(view) {
    view.innerHTML = head("mail") + `<div class="card">
      <p class="muted" style="margin:0 0 10px">Every e-mail the site sends to members and help-desk visitors. Click one to read it. E-mails that have not gone out yet can be edited, cancelled or sent again. The newsletter has its own page.</p>
      <div class="ml-tools"><input class="inp" id="ml-q" type="search" placeholder="Search by e-mail, name or subject" value="${esc(S.q)}" maxlength="80">
        <select class="sel" id="ml-st" aria-label="Status"><option value="">Any status</option>${Object.keys(ST).map((k) => `<option value="${k}" ${S.status === k ? "selected" : ""}>${esc(ST[k][0])}</option>`).join("")}</select>
        <select class="sel" id="ml-src" aria-label="Source"><option value="all">All e-mails</option><option value="member" ${S.src === "member" ? "selected" : ""}>Members</option><option value="help" ${S.src === "help" ? "selected" : ""}>Help desk</option></select>
        <select class="sel" id="ml-kind" aria-label="Type"><option value="">Every type</option>${Object.keys(KIND).map((k) => `<option value="${k}" ${S.kind === k ? "selected" : ""}>${esc(KIND[k])}</option>`).join("")}</select></div>
      <div id="ml-list"><p class="muted">Loading…</p></div></div>
      <div class="card" style="margin-top:16px" id="ml-sup"></div>
      <div class="card" style="margin-top:16px" id="ml-lim"></div>`;
    const list = $("#ml-list", view);
    drawLimit($("#ml-lim", view), view);
    drawSupp($("#ml-sup", view), view);

    async function load() {
      list.innerHTML = `<p class="muted">Loading…</p>`;
      let res;
      try { res = await rpc("admin_mail_log", { p_q: S.q || null, p_status: S.status || null, p_src: S.src, p_limit: PAGE, p_offset: S.off, p_kind: S.kind || null }); }
      catch (e) { if (view.isConnected) list.innerHTML = `<div class="msg err">${esc(errMsg(e))}</div>`; return; }
      if (!view.isConnected) return;
      const rows = (res && res.rows) || [], total = (res && res.total) || 0;
      if (!rows.length) { list.innerHTML = `<div class="empty"><b>${S.q || S.status || S.kind || S.src !== "all" ? "No e-mails match" : "No e-mails yet"}</b>${S.q || S.status || S.kind || S.src !== "all" ? "Try another search." : "Welcome, order, company and update e-mails will appear here."}</div>`; return; }
      list.innerHTML = `<div class="ml-rows">${rows.map((r) => `<button type="button" class="ml-row" data-id="${esc(r.id)}" data-src="${esc(r.src)}">
        <span class="ml-main"><b>${esc(snip(r.subject, 90) || "(no subject)")}</b><small>${esc(r.to_email)}${r.full_name ? " · " + esc(r.full_name) : ""}</small></span>
        <span class="ml-side">${stPill(r.status)}${delPill(r.delivery)}<small>${esc(KIND[r.kind] || r.kind || "")} · ${esc(fmtDT(r.sent_at || r.created_at))}</small></span></button>`).join("")}</div>
        <div class="ml-pager"><span class="muted">${fmtN(S.off + 1)}–${fmtN(Math.min(S.off + PAGE, total))} of ${fmtN(total)}</span>
          <span><button type="button" class="b b-line b-sm" data-pg="-1" ${S.off <= 0 ? "disabled" : ""}>← Newer</button> <button type="button" class="b b-line b-sm" data-pg="1" ${S.off + PAGE >= total ? "disabled" : ""}>Older →</button></span></div>`;
    }
    list.addEventListener("click", (e) => {
      const pg = e.target.closest("[data-pg]"); if (pg) { S.off = Math.max(0, S.off + PAGE * Number(pg.dataset.pg)); load(); return; }
      const row = e.target.closest(".ml-row"); if (row) openMail(row.dataset.src, row.dataset.id, load);
    });
    $("#ml-q", view).addEventListener("input", debounce((e) => { S.q = e.target.value.trim(); S.off = 0; load(); }, 350));
    $("#ml-st", view).addEventListener("change", (e) => { S.status = e.target.value; S.off = 0; load(); });
    $("#ml-src", view).addEventListener("change", (e) => { S.src = e.target.value; S.off = 0; load(); });
    $("#ml-kind", view).addEventListener("change", (e) => { S.kind = e.target.value; S.off = 0; load(); });
    load();
  }

  /* ================================================================= 1b. WHO GOT WHAT ================================================================= */
  async function viewWho(view) {
    view.innerHTML = head("mail/who") + loadingCard();
    let o;
    try { o = await rpc("admin_mail_overview"); } catch (e) { view.innerHTML = head("mail/who") + errorCard(e); return; }
    if (!view.isConnected) return;
    const rows = (o.by_kind || []);
    const go = (kind, src) => { Object.assign(S, { q: "", status: "", src: src === "help" ? "help" : "member", kind, off: 0 }); location.hash = "#/mail"; };
    view.innerHTML = head("mail/who") + `<div class="card"><h2 style="margin:0 0 6px">E-mails sent today: ${fmtN(o.sent_24h || 0)}</h2>
      <p class="muted" style="margin:0 0 10px">Members ${fmtN(o.member_24h || 0)} · Help desk ${fmtN(o.help_24h || 0)} · Newsletter ${fmtN(o.newsletter_24h || 0)}. The free sender allows 300 a day in total; all three are counted together. Last 7 days (members and help desk): ${fmtN(o.sent_7d || 0)} · Waiting now: ${fmtN(o.waiting || 0)} · Failed: ${fmtN(o.failed || 0)}.</p>
      <div class="ml-tools"><input class="inp" id="mw-q" type="search" maxlength="80" placeholder="Find one person: e-mail or name"><button type="button" class="b b-orange" id="mw-go">See everything sent to them</button></div></div>
      <div class="card" style="margin-top:16px"><h2 style="margin:0 0 6px">By type — open one to see every person</h2>
      ${rows.length ? `<div class="ml-rows">${rows.map((r) => `<button type="button" class="ml-row" data-kind="${esc(r.kind)}" data-src="${esc(r.src)}">
        <span class="ml-main"><b>${esc(KIND[r.kind] || r.kind)}</b><small>${esc(KIND_NOTE[r.kind] || "")} · ${fmtN(r.people_7d || 0)} ${Number(r.people_7d) === 1 ? "person" : "people"} in the last 7 days${r.last_at ? " · last " + esc(fmtDT(r.last_at)) : ""}</small></span>
        <span class="ml-side"><span class="pill live">${fmtN(r.sent_24h)} today</span><span class="pill draft">${fmtN(r.sent_7d)} in 7 days</span><span class="pill draft">${fmtN(r.sent_total)} in all</span>${r.waiting ? `<span class="pill sched">${fmtN(r.waiting)} waiting</span>` : ""}${r.failed ? `<span class="pill top">${fmtN(r.failed)} failed</span>` : ""}</span></button>`).join("")}</div>`
      : `<div class="empty"><b>No e-mails yet</b></div>`}
      <p class="muted" style="margin:10px 0 0">The newsletter has its own page with its own list. “Today” counts from 0 at the daily reset and starts again from 0 at the next reset.</p></div>`;
    const lst = $(".ml-rows", view); if (lst) lst.addEventListener("click", (e) => { const r = e.target.closest("[data-kind]"); if (r) go(r.dataset.kind, r.dataset.src); });
    const find = () => { const v = $("#mw-q", view).value.trim(); if (!v) { toast("Type an e-mail or a name first", "err"); return; } Object.assign(S, { q: v, status: "", src: "all", kind: "", off: 0 }); location.hash = "#/mail"; };
    $("#mw-go", view).addEventListener("click", find);
    $("#mw-q", view).addEventListener("keydown", (e) => { if (e.key === "Enter") find(); });
  }

  async function openMail(src, id, reload) {
    let m;
    try { m = await rpc("admin_mail_get", { p_src: src, p_id: id }); } catch (e) { toast(errMsg(e), "err"); return; }
    const isHelp = src === "help", pre = isHelp ? "admin_help_mail_" : "admin_mail_";
    const editable = EDITABLE.includes(m.status);
    const fld = (k, label, val, area) => `<div class="fld"><label for="mm-${k}">${label}</label>${area ? `<textarea class="txt" id="mm-${k}" rows="5" maxlength="3000">${esc(val || "")}</textarea>` : `<input class="inp" id="mm-${k}" maxlength="200" value="${esc(val || "")}">`}</div>`;
    const body = editable && isHelp
      ? `<div class="ml-read"><small class="muted">${esc(m.subject_en || "")}</small></div>` + fld("hb", "Reply text", m.body_en, true)
      : editable
      ? fld("se", "Subject (English)", m.subject_en) + fld("sb", "Subject (বাংলা)", m.subject_bn) + fld("be", "Message (English)", m.body_en, true) + fld("bb", "Message (বাংলা)", m.body_bn, true)
      : `<div class="ml-read"><b>${esc(m.subject_en || m.subject_bn || "")}</b>${m.subject_bn && m.subject_bn !== m.subject_en ? `<b>${esc(m.subject_bn)}</b>` : ""}<p>${esc(m.body_en || "").replace(/\n/g, "<br>")}</p>${m.body_bn ? `<p>${esc(m.body_bn).replace(/\n/g, "<br>")}</p>` : ""}</div>`;
    const sh = sheet(`<h2>E-mail to ${esc(m.to_email)}</h2>
      <p class="muted" style="margin:0 0 10px">${stPill(m.status)}${delPill(m.delivery)} ${esc(KIND[m.kind] || m.kind || "")}${m.full_name ? " · " + esc(m.full_name) : ""} · ${esc(fmtDT(m.sent_at || m.created_at))}${m.attempts ? ` · tried ${m.attempts}×` : ""}</p>
      ${m.error ? `<div class="msg err" style="margin-bottom:10px">${esc(m.error)}</div>` : ""}
      ${body}
      <div class="acts">${editable ? `<button type="button" class="b b-orange" data-a="save">Save changes</button>` : ""}${m.status === "queued" || (!isHelp && (m.status === "waiting" || m.status === "later")) ? `<button type="button" class="b b-line" data-a="cancel">Cancel this e-mail</button>` : ""}${["failed", "expired", "cancelled"].includes(m.status) ? `<button type="button" class="b b-line" data-a="retry">Send again</button>` : ""}${!isHelp && m.status === "later" ? `<button type="button" class="b b-line" data-a="retry">Send now</button>` : ""}<button type="button" class="b b-line" data-a="person">Everything sent to this person</button><button type="button" class="b b-line" data-close>Close</button></div>`);
    const done = (msg) => { sh.close(); toast(msg, "ok"); if (reload) reload(); };
    sh.el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      if (b.dataset.a === "person") { Object.assign(S, { q: m.to_email, status: "", src: "all", kind: "", off: 0 }); sh.close(); if (location.hash === "#/mail" && reload) { const v = $("#ml-q"); if (v) v.value = m.to_email; reload(); } else location.hash = "#/mail"; return; }
      busy(b, async () => {
        if (b.dataset.a === "save") {
          if (isHelp) await rpc("admin_help_mail_edit", { p_id: id, p_body: $("#mm-hb", sh.el).value });
          else await rpc("admin_mail_edit", { p_id: id, p_se: $("#mm-se", sh.el).value, p_sb: $("#mm-sb", sh.el).value, p_be: $("#mm-be", sh.el).value, p_bb: $("#mm-bb", sh.el).value });
          done("Saved ✓");
        }
        else if (b.dataset.a === "cancel") { if (!(await modal({ title: "Cancel this e-mail?", body: "It will not be sent. The member still sees the bell message.", ok: "Cancel e-mail", cancel: "Keep", danger: true }))) return; await rpc(pre + "cancel", { p_id: id }); done("Cancelled"); }
        else if (b.dataset.a === "retry") { await rpc(pre + "retry", { p_id: id }); done("Queued again — it goes out within a minute once the sender is set up"); }
      });
    });
  }

  /* ================================================================= 2. SEND AN UPDATE ================================================================= */
  const AUD = [["all", "Every member"], ["subscribers", "Newsletter subscribers (e-mail only)"], ["marketing", "Members who agreed to updates"], ["founder", "Founders"], ["investor", "Investors"], ["reader", "Readers"], ["other", "Other members"],
    ["company_owners", "Company owners"], ["competition", "Competition applicants"], ["buyers", "PR buyers"], ["selected", "Chosen people (you can paste any e-mails)…"]];
  const LINKS = [["", "My account (default)"], ["/news", "News"], ["/funding", "Funding"], ["/founder-stories", "Founder stories"], ["/companies", "Company directory"], ["/competition", "Competition"], ["/pr", "Ads & PR"], ["/list-your-company", "List your company"], ["__other", "Another page of this site…"]];
  const audName = (k) => (k === "outside" ? "Pasted addresses" : (AUD.find((a) => a[0] === k) || [k, k])[1]);

  async function viewSend(view) {
    view.innerHTML = head("mail/send") + loadingCard();
    let counts = {}, hist = [];
    let drafts = [], lists = [];
    try { [counts, hist, drafts, lists] = await Promise.all([rpc("admin_mail_audiences"), rpc("admin_mail_broadcasts"), rpc("admin_mail_draft_list").catch(() => []), rpc("admin_mail_lists").catch(() => [])]); } catch (e) { view.innerHTML = head("mail/send") + errorCard(e); return; }
    if (!view.isConnected) return;
    const picked = new Map();
    let outsideN = 0, pasteMem = [];   /* pasted list: outside people + members found in it. ALL of them get a letter e-mail only, no bell (update-199/200) */
    let recentN = 0;   /* pasted addresses that already got an outreach letter in the last 30 days */
    const letters = () => Math.max(0, outsideN + pasteMem.filter((m) => !picked.has(m.id)).length - ($("#ms-skiprecent", view) && $("#ms-skiprecent", view).checked ? recentN : 0));
    let curDraft = null;   /* id of the saved draft that is open in the form (Save draft updates it) */
    view.innerHTML = head("mail/send") + `<div class="card ml-send"><h2>Send an update</h2>
      <p class="muted" style="margin:0 0 12px">Everyone you choose gets a bell message and a phone alert (if they allowed it). If you tick the box below they also get an e-mail. Only members with a confirmed address and an active account are counted.</p>
      <div class="fld"><label for="ms-aud">Who gets it</label><select class="sel" id="ms-aud">${AUD.map(([k, t]) => `<option value="${k}">${esc(t)}${k === "selected" ? "" : ` — ${fmtN(counts[k] || 0)}`}</option>`).join("")}</select></div>
      <div class="msg" id="ms-subnote" hidden>Newsletter subscribers are everyone on the newsletter list (members and people who only subscribed). They get an <b>e-mail only</b> — no bell message, because many have no account. Anyone who unsubscribed or whose address bounced is left out automatically, nobody gets it twice, and the number above is live. It goes out through the same safe newsletter sender, shares the daily limit, and keeps going by itself. <b>Send yourself a test first.</b> <code>{name}</code> is not used here (subscribers have no names). Follow progress in Newsletter → Recipients.</div>
      <div id="ms-pick" hidden><div class="fld"><label for="ms-find">Find a member <span class="hint">— type a name or e-mail, then press Add</span></label><input class="inp" id="ms-find" type="search" maxlength="60" placeholder="e.g. rina or name@example.com"></div>
        <div id="ms-res" class="ml-res"></div><div id="ms-chips" class="ml-picked"></div>
        <div class="fld" style="margin-top:14px"><label for="ms-paste">Or paste many e-mail addresses <span class="hint">— 100, 500, 1000… one per line or separated by commas</span></label><textarea class="txt" id="ms-paste" rows="4" placeholder="name@example.com, other@example.com, …" spellcheck="false" autocomplete="off"></textarea></div>
        <div class="msg" id="ms-pastesum" aria-live="polite" hidden></div>
        <div id="ms-listsave" class="ml-two" style="align-items:end;margin:8px 0 4px" hidden><div class="fld" style="margin:0"><label for="ms-lname">Keep these addresses as a list <span class="hint">— so you do not paste them again</span></label><input class="inp" id="ms-lname" maxlength="80" placeholder="e.g. Startup founders — batch 1" autocomplete="off"></div><div><button type="button" class="b b-line" id="ms-lsave">Save as list</button></div></div>
        <div id="ms-out" hidden><label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="ms-skiprecent" checked> <span><b>Skip people we already e-mailed in the last 30 days</b> <span class="muted">— recommended, so nobody gets the same kind of mail twice</span></span></label>
          <div class="fld"><label for="ms-sj">E-mail subject <span class="hint">— the subject line people see in their inbox. If you leave it empty, the Bangla title is used (then the English title).</span></label><input class="inp" id="ms-sj" maxlength="190" placeholder="e.g. আপনার ব্যবসার জন্য বিনামূল্যে আর্টিকেল প্রকাশের সুযোগ" autocomplete="off"></div>
          <div class="ml-two"><div class="fld"><label for="ms-when">When to send</label><select class="sel" id="ms-when"><option value="now">Now</option><option value="later">At a set time…</option></select></div>
          <div class="fld" id="ms-atbox" hidden><label for="ms-at">Date and time <span class="hint">— Dhaka time, up to 7 days ahead</span></label><input class="inp" id="ms-at" type="datetime-local"></div></div>
          <div class="fld"><label for="ms-spd">How fast should the pasted addresses go out?</label><select class="sel" id="ms-spd"><option value="normal">Normal — uses the spare room of the day (after invoices, payments and the newsletter's share)</option><option value="fast">Faster — goes out first today; the newsletter waits</option></select></div>
          <p class="hint muted" style="margin:-6px 0 12px">Everyone in the pasted list, members too, gets a plain <b>letter e-mail only</b>: no bell, no app notification, no button, your Bangla text if you wrote one (otherwise English), links in the text become clickable, and a small “stop mail from us” link is added. Anyone who bounced, reported spam or pressed stop is left out automatically. Send yourself a test first.</p></div></div>
      <div class="ml-two"><div class="fld"><label for="ms-te">Title (English)</label><input class="inp" id="ms-te" maxlength="160" placeholder="e.g. New: investor matching is live"></div>
        <div class="fld"><label for="ms-tb">Title (বাংলা)</label><input class="inp" id="ms-tb" maxlength="160" placeholder="যেমন: ইনভেস্টর ম্যাচিং চালু হয়েছে"></div></div>
      <div class="ml-two"><div class="fld"><label for="ms-be">Message (English)</label><textarea class="txt" id="ms-be" rows="5" maxlength="2000"></textarea></div>
        <div class="fld"><label for="ms-bb">Message (বাংলা)</label><textarea class="txt" id="ms-bb" rows="5" maxlength="2000"></textarea></div></div>
      <p class="hint muted" style="margin:-6px 0 12px">Write one language or both. Type <code>{name}</code> to put the member's first name in. A title is needed; the message is optional.</p>
      <div class="ml-two"><div class="fld"><label for="ms-ln">Button opens</label><select class="sel" id="ms-ln">${LINKS.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</select></div>
        <div class="fld" id="ms-lo" hidden><label for="ms-lv">Page path <span class="hint">— like /news</span></label><input class="inp" id="ms-lv" maxlength="150" placeholder="/news"></div></div>
      <label class="chk" id="ms-emrow" style="margin:4px 0 12px"><input type="checkbox" id="ms-em" checked> <span><b>Also send by e-mail</b> <span class="muted" id="ms-emhint">— uncheck to send only the bell message</span></span></label>
      <div class="msg" id="ms-fc" aria-live="polite" hidden></div>
      <div class="ml-prev" id="ms-prev" aria-live="polite"></div>
      <div class="acts"><button type="button" class="b b-orange b-lg" id="ms-go">Send update</button><button type="button" class="b b-lg" id="ms-urgent" style="margin-left:8px;background:#c0392b;color:#fff;border:1px solid #c0392b" title="Skips the queue: starts within about a minute">⚡ Send urgent</button><button type="button" class="b b-line b-lg" id="ms-test" hidden>Send a test to me</button><button type="button" class="b b-line b-lg" id="ms-save">Save draft</button></div>
      <p class="hint muted" id="ms-dcur" style="margin:8px 0 0" hidden></p>
      <p class="hint muted" id="ms-urghint" style="margin:8px 0 0"><b>Urgent</b> skips the whole queue (even invoices) and starts within about a minute, for any number of people. The free sender still stops at its daily limit; the rest leave by themselves after the next daily reset. Addresses that bounced or asked to stop are never mailed.</p>
      <p class="hint muted" style="margin-top:10px">The free e-mail sender allows about 300 e-mails a day for the whole site, and the last 100 slots are kept for important mail. If a send is bigger than the room that is left, the rest go out by themselves over the next days. There is no limit on how many people you send to. Pasted addresses get a letter e-mail (no bell) and a “stop mail from us” link; bounced, spam-marked or stopped addresses are skipped for good.</p></div>
      <div class="card" style="margin-top:16px"><h2>Your address lists</h2><div id="ms-llist"></div></div>
      <div class="card" style="margin-top:16px"><h2>Your drafts</h2><div id="ms-dlist"></div></div>
      <div class="card" style="margin-top:16px"><h2>Updates you sent</h2>${histHtml(hist)}</div>`;

    const val = (id) => $("#" + id, view).value;
    const audSel = $("#ms-aud", view);
    const preview = () => {
      const nm = "Rina";
      const t = (val("ms-te") || val("ms-tb")).replace(/\{name\}/g, nm), b = (val("ms-be") || val("ms-bb")).replace(/\{name\}/g, nm);
      $("#ms-prev", view).innerHTML = t ? `<small class="muted">Preview (first name shown as “Rina”)</small><b>${esc(t)}</b>${b ? `<p>${esc(b).replace(/\n/g, "<br>")}</p>` : ""}` : "";
    };
    const drawPicked = () => {
      $("#ms-chips", view).innerHTML = picked.size ? [...picked].map(([id, p]) => `<span class="ml-chip">${esc(p.name || p.email)}<button type="button" data-rm="${esc(id)}" aria-label="Remove">×</button></span>`).join("") : `<span class="muted">Nobody picked yet.</span>`;
    };
    drawPicked();
    const forecast = () => {
      const box = $("#ms-fc", view), sel = audSel.value === "selected", em = $("#ms-em", view).checked;
      let txt = "";
      if (audSel.value === "subscribers") txt = subForecast(counts.subscribers || 0);
      else if (sel) txt = window.VOSB_MAIL_FORECAST(MS, (em ? picked.size : 0) + letters(), fmtN, picked.size > 0);
      else if (em) txt = window.VOSB_MAIL_FORECAST(MS, counts[audSel.value] || 0, fmtN);
      box.hidden = !txt; box.textContent = txt;
    };
    const subForecast = (n) => {
      if (!(n > 0)) return "";
      const cap = Math.max(1, Number(MS && !MS.winddown && MS.news_cap) || 200), days = Math.max(1, Math.ceil(n / cap));
      const other = MS && Number(MS.nl_active) > 0 ? Math.max(0, Number(MS.nl_total || 0) - Number(MS.nl_sent || 0)) : 0;
      return `Newsletter e-mails go out at about ${fmtN(cap)} a day (the rest of the daily limit stays free for important mail), so ${fmtN(n)} subscribers need about ${days} ${days === 1 ? "day" : "days"}.${other ? ` Another newsletter still has ${fmtN(other)} e-mails to send and shares the same daily limit.` : ""} It continues by itself — you can close the page.`;
    };
    const applyAud = () => {
      const sub = audSel.value === "subscribers", em = $("#ms-em", view);
      $("#ms-pick", view).hidden = audSel.value !== "selected";
      const sel = audSel.value === "selected", L = letters();
      $("#ms-subnote", view).hidden = !sub; $("#ms-test", view).hidden = !(sub || (sel && L > 0));
      $("#ms-urgent", view).hidden = sub; $("#ms-urghint", view).hidden = sub;
      $("#ms-emrow", view).hidden = sel && picked.size === 0 && L > 0;     /* pasted list only: e-mail letters, nothing to untick, no bell */
      $("#ms-emhint", view).textContent = sel && L > 0 ? "— for the members you picked by name. Pasted addresses always get the letter e-mail only (no bell)." : "— uncheck to send only the bell message";
      if (sub) em.checked = true; em.disabled = sub;
      $("#ms-go", view).textContent = sub ? "Send to newsletter subscribers" : "Send update";
      const first = $("#ms-ln option[value='']", view); if (first) first.textContent = sub ? "No button" : "My account (default)";
      forecast();
    };
    /* Newsletter subscribers: build one or two newsletter campaigns (Bangla readers / English readers) from the form */
    const subJobs = () => {
      const te = val("ms-te").trim(), tb = val("ms-tb").trim(), be = val("ms-be"), bb = val("ms-bb");
      const clean = (x) => String(x || "").replace(/\r/g, "").replace(/\{name\}/g, "").replace(/[ \t]+([,،.!?।])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
      let link = val("ms-ln"); if (link === "__other") link = val("ms-lv").trim();
      if (link && (!/^\/[A-Za-z0-9\-._~\/?=&%#]*$/.test(link) || link.startsWith("//"))) return { err: "The button page must look like /news" };
      const mk = (lang, title, body) => {
        const t = clean(title).replace(/\s+/g, " ").replace(/^#+\s*/, ""), paras = clean(body).split(/\n{2,}/).filter(Boolean).map((x) => x.replace(/\n/g, "  \n"));
        const btn = link ? `[${lang === "bn" ? "বিস্তারিত দেখুন" : "See details"} →](https://www.voiceofstartup.bd${link})` : "";
        const md = ["## " + t, ...paras, btn].filter(Boolean).join("\n\n");
        const plain = clean(body).replace(/\s+/g, " ");
        return { lang, subject: t, preview: (plain || t).slice(0, 110), md };
      };
      const jobs = [];
      if (tb && te) { if (counts.subs_bn > 0) jobs.push({ ...mk("bn", tb, bb), audience: "bn", n: counts.subs_bn }); if (counts.subs_en > 0) jobs.push({ ...mk("en", te, be), audience: "en", n: counts.subs_en }); }
      else if (tb) jobs.push({ ...mk("bn", tb, bb), audience: "all", n: counts.subscribers || 0 });
      else if (te) jobs.push({ ...mk("en", te, be), audience: "all", n: counts.subscribers || 0 });
      return { jobs };
    };
    audSel.addEventListener("change", applyAud);
    $("#ms-test", view).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      if (audSel.value === "selected") {
        if (!(val("ms-sj").trim() || val("ms-te").trim() || val("ms-tb").trim()) || !(val("ms-be").trim() || val("ms-bb").trim())) { toast("Write the subject and the message first", "err"); return; }
        await rpc("admin_outreach_test", { p_title_en: val("ms-te"), p_title_bn: val("ms-tb"), p_body_en: val("ms-be"), p_body_bn: val("ms-bb"), p_subject: val("ms-sj") || null });
        toast("Test letter queued to your own address ✓ — it arrives within a minute or two (check the spam folder the first time)", "ok");
        return;
      }
      if (!window.VOSB_NL) { toast("The newsletter sender is not loaded — reload the page", "err"); return; }
      const j = subJobs(); if (j.err) { toast(j.err, "err"); return; }
      if (!j.jobs.length) { toast("Write a title first", "err"); return; }
      const ses = await sb.auth.getSession(), to = ses && ses.data && ses.data.session && ses.data.session.user && ses.data.session.user.email;
      if (!to) { toast("Sign in again, then retry", "err"); return; }
      for (const x of j.jobs) {
        const r = await window.VOSB_NL.test({ to, subject: x.subject, preview: x.preview, md: x.md });
        if (!r.ok) { toast(r.message || "Could not send the test", "err"); return; }
      }
      toast(`Test sent to ${to} ✓ (${j.jobs.length > 1 ? "Bangla and English versions; " : ""}check the spam folder the first time)`, "ok");
    }));
    $("#ms-em", view).addEventListener("change", forecast);
    setTimeout(forecast, 400); setTimeout(forecast, 2500);
    $("#ms-ln", view).addEventListener("change", () => { $("#ms-lo", view).hidden = val("ms-ln") !== "__other"; });
    ["ms-te", "ms-tb", "ms-be", "ms-bb"].forEach((id) => $("#" + id, view).addEventListener("input", preview));
    const paste = $("#ms-paste", view);
    const checkPaste = async () => {
      const txt = paste.value, box = $("#ms-pastesum", view);
      if (!txt.trim()) { outsideN = 0; pasteMem = []; recentN = 0; box.hidden = true; $("#ms-out", view).hidden = true; $("#ms-listsave", view).hidden = true; applyAud(); return; }
      try {
        const r = await rpc("admin_outreach_check", { p_text: txt });
        if (!view.isConnected || paste.value !== txt) return;
        outsideN = Number(r.outside_n) || 0; pasteMem = r.members || []; recentN = Number(r.recent_n) || 0;
        const L = letters();
        const bits = [`${fmtN(r.unique)} different addresses found`, `${fmtN(L)} will get the letter e-mail${r.members_n ? ` (${fmtN(r.members_n)} of them ${r.members_n === 1 ? "is a member" : "are members"} — members get the letter only, no bell)` : ""}`];
        if (r.suppressed_n) bits.push(`${fmtN(r.suppressed_n)} left out (bounced, spam or asked to stop)`);
        if (r.member_skipped_n) bits.push(`${fmtN(r.member_skipped_n)} members left out (not confirmed or paused)`);
        if (r.duplicates) bits.push(`${fmtN(r.duplicates)} repeated`);
        if (recentN) bits.push(`${fmtN(recentN)} already got a mail from us in the last 30 days${$("#ms-skiprecent", view).checked ? " (skipped)" : " (will get it again!)"}`);
        let extra = "";
        if (r.invalid_n) extra += `<br><b>${fmtN(r.invalid_n)} look wrong and are skipped:</b> ${esc((r.invalid || []).join(", "))}${r.invalid_n > (r.invalid || []).length ? " …" : ""}`;
        if (r.suppressed_n) extra += `<br><small>Left out: ${esc((r.suppressed || []).join(", "))}${r.suppressed_n > (r.suppressed || []).length ? " …" : ""}</small>`;
        box.innerHTML = esc(bits.join(" · ") + ".") + extra;
        box.hidden = false;
        $("#ms-out", view).hidden = L === 0 && !outsideN && !pasteMem.length;
        $("#ms-listsave", view).hidden = false;
        applyAud();
      } catch (err) { box.innerHTML = esc(errMsg(err)); box.hidden = false; }
    };
    paste.addEventListener("input", debounce(checkPaste, 600));
    $("#ms-find", view).addEventListener("input", debounce(async (e) => {
      const q = e.target.value.trim(), box = $("#ms-res", view);
      if (q.length < 2) { box.innerHTML = ""; return; }
      try {
        const rows = await rpc("admin_mail_find_members", { p_q: q });
        if (!view.isConnected) return;
        box.innerHTML = rows.length ? rows.map((r) => `<div class="ml-hit"><span><b>${esc(r.full_name || "(no name)")}</b><small>${esc(r.email || "")}${r.user_type ? " · " + esc(r.user_type) : ""}</small></span><button type="button" class="b b-line b-sm" data-add="${esc(r.id)}" data-name="${esc(r.full_name || "")}" data-email="${esc(r.email || "")}" ${picked.has(r.id) ? "disabled" : ""}>Add</button></div>`).join("") : `<p class="muted">Nobody found.</p>`;
      } catch (err) { box.innerHTML = `<div class="msg err">${esc(errMsg(err))}</div>`; }
    }, 300));
    /* ---- saved drafts (update-201): kept on the server, so a draft started on the phone can be finished on the iPad ---- */
    const draftName = () => (val("ms-sj").trim() || val("ms-te").trim() || val("ms-tb").trim() || "(no title)").slice(0, 120);
    const drawDrafts = () => {
      const box = $("#ms-dlist", view);
      box.innerHTML = drafts.length ? `<div class="ml-rows">${drafts.map((d) => `<div class="ml-row ml-hist"><span class="ml-main"><b>${esc(snip(d.name, 90))}</b><small>${esc(audName((d.data && d.data.aud) || "selected"))} · saved ${esc(fmtDT(d.updated_at))}</small></span>
        <span class="ml-side"><button type="button" class="b b-line b-sm" data-dopen="${esc(d.id)}">Open</button><button type="button" class="b b-line b-sm" data-ddel="${esc(d.id)}">Delete</button></span></div>`).join("")}</div>`
        : `<div class="empty"><b>No drafts yet</b>Write your mail and press “Save draft” to keep it here for later.</div>`;
      const cur = drafts.find((d) => d.id === curDraft), hint = $("#ms-dcur", view);
      hint.hidden = !cur; hint.textContent = cur ? `Editing the saved draft “${snip(cur.name, 60)}”. “Save draft” updates it.` : "";
    };
    const draftData = () => ({ aud: audSel.value, sj: val("ms-sj"), te: val("ms-te"), tb: val("ms-tb"), be: val("ms-be"), bb: val("ms-bb"), ln: val("ms-ln"), lv: val("ms-lv"), em: $("#ms-em", view).checked, spd: val("ms-spd"), skip: $("#ms-skiprecent", view).checked, paste: paste.value, picked: [...picked].map(([id, p]) => [id, p.name || "", p.email || ""]) });
    const loadDraft = (d) => {
      const x = d.data || {};
      const set = (id, v) => { const el = $("#" + id, view); if (el && v != null) el.value = v; };
      if ([...audSel.options].some((o) => o.value === x.aud)) audSel.value = x.aud;
      set("ms-sj", x.sj); set("ms-te", x.te); set("ms-tb", x.tb); set("ms-be", x.be); set("ms-bb", x.bb); set("ms-lv", x.lv); set("ms-spd", x.spd);
      if (x.ln != null && [...$("#ms-ln", view).options].some((o) => o.value === x.ln)) $("#ms-ln", view).value = x.ln;
      $("#ms-lo", view).hidden = val("ms-ln") !== "__other";
      $("#ms-em", view).checked = x.em !== false; $("#ms-skiprecent", view).checked = x.skip !== false;
      picked.clear(); (x.picked || []).forEach(([id, name, email]) => picked.set(id, { name, email })); drawPicked();
      paste.value = x.paste || ""; outsideN = 0; pasteMem = [];
      curDraft = d.id; preview(); applyAud(); drawDrafts();
      if (paste.value.trim()) checkPaste(); else { $("#ms-pastesum", view).hidden = true; $("#ms-out", view).hidden = true; }
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const dropDraft = async () => { if (curDraft) { try { await rpc("admin_mail_draft_delete", { p_id: curDraft }); } catch (e) { /* the mail is sent; a leftover draft is harmless */ } curDraft = null; } };
    drawDrafts();
    $("#ms-save", view).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const d = draftData();
      if (!(d.sj.trim() || d.te.trim() || d.tb.trim() || d.be.trim() || d.bb.trim() || d.paste.trim() || d.picked.length)) { toast("Nothing to save yet", "err"); return; }
      curDraft = await rpc("admin_mail_draft_save", { p_id: curDraft, p_name: draftName(), p_data: d });
      drafts = await rpc("admin_mail_draft_list"); drawDrafts();
      toast("Draft saved ✓ — you can open it later from “Your drafts” (on any device)", "ok");
    }));
    /* ---- saved address lists (update-202) ---- */
    const drawLists = () => {
      $("#ms-llist", view).innerHTML = lists.length ? `<div class="ml-rows">${lists.map((l) => `<div class="ml-row ml-hist"><span class="ml-main"><b>${esc(snip(l.name, 90))}</b><small>${fmtN(l.count)} addresses · saved ${esc(fmtDT(l.updated_at))}</small></span>
        <span class="ml-side"><button type="button" class="b b-line b-sm" data-ladd="${esc(l.id)}">Add to the paste box</button><button type="button" class="b b-line b-sm" data-ldel="${esc(l.id)}">Delete</button></span></div>`).join("")}</div>`
        : `<div class="empty"><b>No lists yet</b>Paste addresses above and press “Save as list” to keep them here.</div>`;
    };
    drawLists();
    $("#ms-lsave", view).addEventListener("click", (e) => busy(e.currentTarget, async () => {
      const name = val("ms-lname").trim();
      if (!name) { toast("Give the list a name first", "err"); return; }
      const r = await rpc("admin_mail_list_save", { p_name: name, p_text: paste.value, p_id: null });
      lists = await rpc("admin_mail_lists"); drawLists(); $("#ms-lname", view).value = "";
      toast(`List saved ✓ ${fmtN(r.count)} addresses. You can add it to the paste box any time.`, "ok");
    }));
    $("#ms-skiprecent", view).addEventListener("change", () => { checkPaste(); });
    $("#ms-when", view).addEventListener("change", () => {
      const later = val("ms-when") === "later", at = $("#ms-at", view);
      $("#ms-atbox", view).hidden = !later;
      if (later && !at.value) { const d = new Date(Date.now() + 3600e3 + 6 * 3600e3); d.setUTCMinutes(0, 0, 0); at.value = d.toISOString().slice(0, 16); }   /* default: next full hour, Dhaka clock */
    });
    /* "Send to more people": put the text of an earlier send back in the form, with an empty address box */
    const reopen = async (id) => {
      const b = await rpc("admin_mail_broadcast_get", { p_id: id });
      const out = b.audience === "outside", titleBn = b.title_bn || "", titleEn = b.title_en || "";
      let ln = "", lv = ""; if (b.link && !out) { if ([...$("#ms-ln", view).options].some((o) => o.value === b.link)) ln = b.link; else { ln = "__other"; lv = b.link; } }
      loadDraft({ id: null, data: { aud: "selected", sj: out ? (titleBn || titleEn) : "", te: titleEn, tb: titleBn, be: b.body_en || "", bb: b.body_bn || "", ln, lv, em: true, spd: "normal", paste: "", picked: [] } });
      curDraft = null; drawDrafts();
      toast("The text is back in the form. Paste the new addresses — anyone who already got a mail from us in the last 30 days is skipped automatically.", "ok");
    };
    const showResults = async (id) => {
      const r = await rpc("admin_send_results", { p_broadcast: id });
      const rows = [["Sent", r.sent, 1], ["Delivered (confirmed)", r.delivered, 1], ["Delayed (soft bounce)", r.soft_bounce], ["Bounced (address does not exist)", r.hard_bounce], ["Blocked", r.blocked], ["Marked as spam", r.spam], ["Asked to stop", r.stopped], ["Skipped, not sent", r.skipped], ["Failed", r.failed], ["Expired", r.expired], ["Cancelled", r.cancelled], ["Still waiting", r.waiting, 1]].filter((x) => x[2] || x[1]);
      const sh = sheet(`<h2 style="margin:0 0 6px">Results of this send</h2><p class="muted" style="margin:0 0 12px">${fmtN(r.total)} e-mails in this send${r.scheduled_for && r.waiting ? ` · scheduled for ${esc(fmtDT(r.scheduled_for))}` : ""}.</p>
        <div class="ml-rows">${rows.map(([t, n]) => `<div class="ml-row"><span class="ml-main"><b>${esc(t)}</b></span><span class="ml-side"><b>${fmtN(n)}</b></span></div>`).join("")}</div>
        ${(r.problems || []).length ? `<h3 style="margin:16px 0 6px;font-size:1rem">Addresses that did not get it</h3><div class="ml-rows">${r.problems.map((x) => `<div class="ml-row"><span class="ml-main"><b>${esc(x.email)}</b><small>${esc(x.delivery ? (DEL[x.delivery] ? DEL[x.delivery][0] : x.delivery) : (ST[x.status] ? ST[x.status][0] : x.status))}${x.error ? " · " + esc(x.error) : ""}</small></span></div>`).join("")}</div>` : ""}
        <p class="hint muted" style="margin-top:12px">Delivery is confirmed by the e-mail sender a little after sending, so numbers can still change. Opens and clicks are not tracked.</p>
        <div class="acts"><button type="button" class="b b-line" data-close>Close</button></div>`);
      return sh;
    };
    if (view._mlSend) view.removeEventListener("click", view._mlSend);
    view._mlSend = (e) => {
      const a = e.target.closest("[data-add]");
      if (a) { picked.set(a.dataset.add, { name: a.dataset.name, email: a.dataset.email }); a.disabled = true; drawPicked(); applyAud(); return; }
      const rm = e.target.closest("[data-rm]"); if (rm) { picked.delete(rm.dataset.rm); drawPicked(); applyAud(); return; }
      const lad = e.target.closest("[data-ladd]");
      if (lad) { (async () => { try { const t = await rpc("admin_mail_list_get", { p_id: lad.dataset.ladd }); paste.value = (paste.value.trim() ? paste.value.trim() + "\n" : "") + t; audSel.value = "selected"; applyAud(); await checkPaste(); toast("List added to the paste box", "ok"); window.scrollTo({ top: 0, behavior: "smooth" }); } catch (err) { toast(errMsg(err), "err"); } })(); return; }
      const ldl = e.target.closest("[data-ldel]");
      if (ldl) { (async () => {
        const okl = await modal({ title: "Delete this list?", body: "Only the saved list is removed. Mails already sent are not affected.", ok: "Delete list", cancel: "Keep it", danger: true });
        if (!okl) return;
        try { await rpc("admin_mail_list_delete", { p_id: ldl.dataset.ldel }); lists = lists.filter((x) => x.id !== ldl.dataset.ldel); drawLists(); toast("List deleted", "ok"); } catch (err) { toast(errMsg(err), "err"); }
      })(); return; }
      const rsl = e.target.closest("[data-res]"); if (rsl) { showResults(rsl.dataset.res).catch((err) => toast(errMsg(err), "err")); return; }
      const mre = e.target.closest("[data-more]"); if (mre) { reopen(mre.dataset.more).catch((err) => toast(errMsg(err), "err")); return; }
      const dop = e.target.closest("[data-dopen]");
      if (dop) { const d = drafts.find((x) => x.id === dop.dataset.dopen); if (d) loadDraft(d); return; }
      const ddl = e.target.closest("[data-ddel]");
      if (ddl) { (async () => {
        const okd = await modal({ title: "Delete this draft?", body: "It is removed for good. Mails that were already sent are not affected.", ok: "Delete draft", cancel: "Keep it", danger: true });
        if (!okd) return;
        try { await rpc("admin_mail_draft_delete", { p_id: ddl.dataset.ddel }); drafts = drafts.filter((x) => x.id !== ddl.dataset.ddel); if (curDraft === ddl.dataset.ddel) curDraft = null; drawDrafts(); toast("Draft deleted", "ok"); } catch (err) { toast(errMsg(err), "err"); }
      })(); return; }
      const cx = e.target.closest("[data-cancel]");
      if (cx) { (async () => {
        const okc = await modal({ title: "Cancel the e-mails that are still waiting?", body: "Mails already sent stay sent. Everything still waiting from this send is cancelled and nobody gets it later.", ok: "Cancel the waiting e-mails", cancel: "Keep them", danger: true });
        if (!okc) return;
        try { const n = await rpc("admin_outreach_cancel", { p_broadcast: cx.dataset.cancel }); toast(`${fmtN(n)} waiting e-mail${n === 1 ? "" : "s"} cancelled ✓`, "ok"); viewSend(view); } catch (err) { toast(errMsg(err), "err"); }
      })(); return; }
      const lg = e.target.closest("[data-log]"); if (lg) { S.q = lg.dataset.log; S.status = ""; S.src = "member"; S.off = 0; location.hash = "#/mail"; }
    };
    view.addEventListener("click", view._mlSend);
    /* Urgent (update-200): after the normal send, move that send's e-mails to the front and start the mail worker now */
    const rush = async (ids) => {
      let urgent = 0, skipped = 0, room = null;
      for (const id of ids) { const u = await rpc("admin_mail_make_urgent", { p_broadcast: id }); urgent += u.urgent || 0; skipped += u.skipped || 0; room = u.room_today; }
      return { urgent, skipped, room };
    };
    /* what Send urgent will do for n e-mails: the free sender has a hard daily limit, so a big urgent send also uses the room of invoices and order mails */
    const urgentTxt = (n) => {
      const room = Math.max(0, Number(MS && MS.room) || 0), lim = Number(MS && MS.limit) || window.VOSB_MAIL_LIMIT;
      if (n <= room) return ` It skips the queue and starts within about a minute (the free sender has ${fmtN(room)} left today, so all of them can leave now${room - n < 60 ? `; only ${fmtN(room - n)} are then left today for invoices and order e-mails` : ""}).`;
      const days = Math.ceil((n - room) / Math.max(1, lim));
      return ` It skips the queue, but the free sender has only ${fmtN(room)} left today: ${fmtN(room)} leave now and the other ${fmtN(n - room)} follow by themselves over the next ${days === 1 ? "day" : days + " days"}. Until they are gone, invoices and order e-mails wait behind them.`;
    };
    const rushToast = (u) => u.urgent
      ? `Urgent ✓ ${fmtN(u.urgent)} e-mail${u.urgent === 1 ? " is" : "s are"} on the way now${u.room != null && u.room < u.urgent ? `. The free sender has only ${fmtN(u.room)} left today, so the rest leave first thing when room frees up` : ""}.`
      : "Sent ✓ (there were no e-mails to rush)";
    const send = (urgent) => async () => {
      const aud = audSel.value, te = val("ms-te").trim(), tb = val("ms-tb").trim(), sj = val("ms-sj").trim();
      const lettersOnly = aud === "selected" && picked.size === 0 && letters() > 0;
      if (!te && !tb && !(lettersOnly && sj)) { toast(lettersOnly ? "Write the e-mail subject first" : "Write a title first", "err"); return; }
      if (aud === "selected" && !picked.size && !letters()) { toast(recentN ? "Everyone in the list already got a mail from us in the last 30 days. Untick “Skip people we already e-mailed” if you want to send anyway." : "Pick at least one person or paste some addresses", "err"); return; }
      if (aud === "selected") {
        if (picked.size && !te && !tb) { toast("Write a title — it is the heading of the bell message for the members you picked", "err"); return; }
        const L = letters(), wantM = $("#ms-em", view).checked, hasBody = !!(val("ms-be").trim() || val("ms-bb").trim());
        if (L && !hasBody) { toast("Write the message too — the pasted addresses get it as a letter", "err"); return; }
        const whenLater = val("ms-when") === "later" && L > 0;
        let at = null;
        if (whenLater) {
          if (urgent) { toast("Urgent sends right now. Set “When to send” to Now, or use Send update to schedule it.", "err"); return; }
          if (picked.size) { toast("A set time works for pasted-address mails only. Remove the members you picked by name (their bell message cannot wait), or send now.", "err"); return; }
          const raw = val("ms-at"); at = raw ? new Date(raw + ":00+06:00") : null;
          if (!at || isNaN(at.getTime()) || at.getTime() < Date.now() + 2 * 60e3) { toast("Pick a date and time at least a few minutes from now", "err"); return; }
          if (at.getTime() > Date.now() + 7 * 864e5) { toast("You can schedule up to 7 days ahead", "err"); return; }
        }
        const mails = (wantM ? picked.size : 0) + L;
        if (urgent && !mails) { toast("Urgent needs an e-mail: tick “Also send by e-mail” or paste addresses", "err"); return; }
        let lk = val("ms-ln"); if (lk === "__other") lk = val("ms-lv").trim();
        const parts = [];
        if (picked.size) parts.push(`${fmtN(picked.size)} member${picked.size === 1 ? "" : "s"} (${wantM ? "bell + e-mail" : "bell only"})`);
        if (L) parts.push(`${fmtN(L)} pasted ${L === 1 ? "address" : "addresses"} (letter e-mail only, no bell)`);
        const speedT = urgent ? "" : L ? ($("#ms-spd", view).value === "fast" ? " Faster: they go out first today and the newsletter waits." : " Normal: they use the spare room of each day, so a big list can take several days.") : "";
        const atTxt = at ? ` It is scheduled for ${at.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" })} (Dhaka time) and will not leave before then.` : "";
        const fcT = atTxt ? atTxt : urgent ? urgentTxt(mails) : mails ? " " + window.VOSB_MAIL_FORECAST(MS, mails, fmtN, picked.size > 0) : "";
        const people = picked.size + L;
        const okS = await modal({ title: `${urgent ? "⚡ Send URGENT to" : "Send to"} ${fmtN(people)} ${people === 1 ? "person" : "people"}?`, body: `“${(L && !picked.size && sj) || te || tb}” goes to ${parts.join(" and ")}.${speedT}${fcT} You cannot take it back after it is sent (waiting e-mails can still be cancelled).`, ok: urgent ? "Send urgent now" : at ? "Schedule it" : "Send now", cancel: "Not yet", danger: !!urgent });
        if (!okS) return;
        let doneM = 0; const bids = [];
        if (picked.size) {
          const r = await rpc("admin_mail_send", { p_aud: "selected", p_ids: [...picked.keys()], p_title_en: te, p_title_bn: tb, p_body_en: val("ms-be"), p_body_bn: val("ms-bb"), p_link: lk || null, p_email: wantM });
          doneM = r.recipients || 0; if (wantM && r.id) bids.push(r.id);
        }
        let doneL = 0, skippedRecent = 0, scheduledTxt = null;
        if (L) {
          try {
            const r2 = await rpc("admin_outreach_send", { p_text: paste.value, p_title_en: te, p_title_bn: tb, p_body_en: val("ms-be"), p_body_bn: val("ms-bb"), p_speed: $("#ms-spd", view).value, p_members: true, p_skip: [...picked.keys()], p_subject: sj || null, p_skip_recent: $("#ms-skiprecent", view).checked, p_at: at ? at.toISOString() : null });
            doneL = r2.recipients || 0; if (r2.id) bids.push(r2.id); skippedRecent = r2.skipped_recent || 0; if (at) scheduledTxt = at;
          } catch (err) { toast(`${doneM ? fmtN(doneM) + " picked member(s) were sent, but t" : "T"}he pasted addresses were NOT sent: ${errMsg(err)}`, "err"); viewSend(view); return; }
        }
        await dropDraft();
        if (urgent) {
          try { toast(rushToast(await rush(bids)), "ok"); }
          catch (err) { toast(`Sent, but it could not be rushed: ${errMsg(err)}. It will go out normally.`, "err"); }
        } else if (scheduledTxt) toast(`Scheduled ✓ ${fmtN(doneL)} ${doneL === 1 ? "address" : "addresses"} will be mailed from ${scheduledTxt.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" })} (Dhaka time).${skippedRecent ? ` ${fmtN(skippedRecent)} skipped (already mailed).` : ""} You can cancel it from “Updates you sent”.`, "ok");
        else toast(`Done ✓ ${skippedRecent ? fmtN(skippedRecent) + " skipped (already mailed in the last 30 days). " : ""}${doneM ? fmtN(doneM) + " picked member" + (doneM === 1 ? "" : "s") + (doneM && doneL ? " and " : "") : ""}${doneL ? fmtN(doneL) + " pasted " + (doneL === 1 ? "address" : "addresses") : ""} queued. The first e-mails leave within a minute; big lists follow by themselves.`, "ok");
        viewSend(view);
        return;
      }
      if (aud === "subscribers") {
        if (!window.VOSB_NL) { toast("The newsletter sender is not loaded — reload the page", "err"); return; }
        const j = subJobs(); if (j.err) { toast(j.err, "err"); return; }
        if (!j.jobs.length) { toast("There are no active subscribers for this language", "err"); return; }
        const total = j.jobs.reduce((a, x) => a + x.n, 0), fc = subForecast(total);
        const okS = await modal({ title: `Send to ${fmtN(total)} newsletter subscribers?`, body: `“${j.jobs.map((x) => x.subject).join("” and “")}” will be e-mailed to the newsletter list${j.jobs.length > 1 ? " (Bangla and English readers get their own language)" : ""}. ${fc} Nobody gets it twice. This cannot be undone — send yourself a test first.`, ok: "Send to subscribers", cancel: "Not yet", danger: true });
        if (!okS) return;
        let sentNow = 0;
        for (const x of j.jobs) {
          const r = await window.VOSB_NL.start({ subject: x.subject, preview: x.preview, md: x.md, audience: x.audience });
          if (!r.ok) { toast(r.message || "Sending stopped", "err"); return; }
          sentNow += r.sent || 0;
        }
        toast(`Started ✓ ${fmtN(sentNow)} sent so far, the rest goes out by itself — follow it in Newsletter → Recipients`, "ok");
        viewSend(view);
        return;
      }
      let link = val("ms-ln"); if (link === "__other") link = val("ms-lv").trim();
      const n = counts[aud] || 0, wantMail = $("#ms-em", view).checked;
      if (urgent && !wantMail) { toast("Urgent needs an e-mail: tick “Also send by e-mail”", "err"); return; }
      const ok = await modal({ title: `${urgent ? "⚡ Send URGENT to" : "Send to"} ${fmtN(n)} ${n === 1 ? "person" : "people"}?`, body: `${audName(aud)} will get “${te || tb}”${wantMail ? " by e-mail and in the bell" : " in the bell only"}.${urgent ? urgentTxt(n) : wantMail ? " " + window.VOSB_MAIL_FORECAST(MS, n, fmtN) : ""} You cannot take it back after it is sent (waiting e-mails can still be cancelled in Sent & waiting).`, ok: urgent ? "Send urgent now" : "Send now", cancel: "Not yet", danger: !!urgent });
      if (!ok) return;
      const r = await rpc("admin_mail_send", { p_aud: aud, p_ids: null, p_title_en: te, p_title_bn: tb, p_body_en: val("ms-be"), p_body_bn: val("ms-bb"), p_link: link || null, p_email: wantMail });
      await dropDraft();
      if (urgent) {
        try { toast(rushToast(await rush([r.id])), "ok"); } catch (err) { toast(`Sent, but it could not be rushed: ${errMsg(err)}. It will go out normally.`, "err"); }
      } else toast(`Sent to ${fmtN(r.recipients)} ${r.recipients === 1 ? "person" : "people"} ✓`, "ok");
      viewSend(view);
    };
    $("#ms-go", view).addEventListener("click", (e) => busy(e.currentTarget, send(false)));
    $("#ms-urgent", view).addEventListener("click", (e) => busy(e.currentTarget, send(true)));
    preview();
  }

  function histHtml(h) {
    if (!h || !h.length) return `<div class="empty"><b>Nothing sent yet</b>Updates you send will be listed here with how many e-mails went out.</div>`;
    return `<div class="ml-rows">${h.map((b) => `<div class="ml-row ml-hist"><span class="ml-main"><b>${esc(snip(b.title_en || b.title_bn, 90))}</b><small>${esc(audName(b.audience))} · ${fmtN(b.recipients)} people · ${esc(fmtDT(b.created_at))}</small></span>
      <span class="ml-side">${b.send_email ? `<span class="pill live">${fmtN(b.mails_sent)} e-mailed</span>${b.mails_waiting ? `<span class="pill sched">${fmtN(b.mails_waiting)} waiting</span>` : ""}${b.mails_problem ? `<span class="pill top">${fmtN(b.mails_problem)} problem</span>` : ""}` : `<span class="pill draft">Bell only</span>`}
      ${b.scheduled_for && b.mails_waiting ? `<span class="pill sched">Scheduled ${esc(fmtDT(b.scheduled_for))}</span>` : ""}
      ${b.send_email ? `<button type="button" class="b b-line b-sm" data-res="${esc(b.id)}">Results</button>` : ""}<button type="button" class="b b-line b-sm" data-more="${esc(b.id)}">Send to more people</button>
      ${b.audience === "outside" && b.mails_waiting ? `<button type="button" class="b b-line b-sm" data-cancel="${esc(b.id)}">Cancel the rest</button>` : ""}
      ${b.send_email ? `<button type="button" class="b b-line b-sm" data-log="${esc(snip(b.title_en || b.title_bn, 60))}">See e-mails</button>` : ""}</span></div>`).join("")}</div>`;
  }

  /* ================================================================= 3. EDIT E-MAILS ================================================================= */
  const GROUPS = [["welcome", "Welcome e-mail", "welcome", "Includes a friendly getting-started follow-up for members who joined 7 days ago and have not started anything (sent once)."], ["orders", "PR orders & payments", "orders", "Includes the reminder for a PR order form that was started but not sent, and for a PR order still waiting for payment."], ["subscription", "Monthly subscriptions", null, ""], ["community", "Replies to comments", "community", "A member gets an e-mail when someone replies to their comment on a company page or an article. At most 3 e-mails a day per person; more replies only show in the bell."], ["company", "Company directory & account", "company", "Includes the reminders: finish a saved company listing (3 days), changes needed on a listing (5 days), finish a competition application (3 days), payment could not be verified (3 days), an investor waiting for a reply (3 days) and an investment waiting for confirmation (3 days). Each is sent once more after 7 more days, then stops."], ["admin", "Admin alerts to you", "admin", "An e-mail to rakib@ for each payment, order, application, delete, investment or help event, plus one daily reminder at 08:30 about payments waiting and PR items to publish, plus three alerts about the e-mail system itself (daily limit almost reached, e-mails not going out or failing, sender key about to expire). Wording is English only. The bell and phone alerts are separate."], ["help", "Help-desk replies", null, ""]];

  async function viewEdit(view) {
    view.innerHTML = head("mail/edit") + loadingCard();
    let kinds, um = null;
    try { kinds = await rpc("admin_mail_kinds"); } catch (e) { view.innerHTML = head("mail/edit") + errorCard(e); return; }
    try { um = await rpc("admin_user_mail_status"); } catch (e) { um = null; }
    if (!view.isConnected) return;
    const draw = () => {
      view.innerHTML = head("mail/edit") + `<div class="card"><p class="muted" style="margin:0">These e-mails go out by themselves when something happens, and each service already has its own written English and Bangla text. Open one to read or change the words, or switch it off (the member still sees the bell message). Competition updates are written by you each time in Competition → Updates; the help-desk e-mail repeats the reply you write in the Help desk.</p></div>` +
        `<div class="card" style="margin-top:16px"><div class="cm-bar"><div><h2>Check every e-mail</h2><p class="muted" style="margin:4px 0 0">Send yourself one realistic copy of every automatic e-mail (member side and admin side, about 100). Each is marked [PREVIEW] and goes only to rakib@. They use the same free daily limit, so they go out one by one over about an hour.</p></div><button type="button" class="b b-orange" data-a-all="1">Send me one of every e-mail</button></div></div>` +
        GROUPS.map(([cat, title, master, desc]) => {
          const rows = kinds.filter((k) => k.cat === cat);
          if (!rows.length) return "";
          return `<div class="card" style="margin-top:16px"><div class="cm-bar"><div><h2>${esc(title)}</h2>${desc ? `<p class="muted" style="margin:4px 0 0">${esc(desc)}</p>` : ""}</div>${master && um ? `<label class="chk"><input type="checkbox" data-master="${master}" ${um[master] !== false ? "checked" : ""}> <b>Send these e-mails</b></label>` : ""}</div>
            <div class="ml-rows">${rows.map((k) => `<div class="ml-row ml-kind"><span class="ml-main"><b>${esc(k.label)}</b><small>${fmtN(k.mails_30d || 0)} e-mails in the last 30 days${k.has_override ? " · wording edited" : ""}</small></span>
              <span class="ml-side"><label class="chk" title="Send this e-mail"><input type="checkbox" data-k="${esc(k.kind)}" ${k.enabled ? "checked" : ""}> <span>On</span></label><button type="button" class="b b-line b-sm" data-edit="${esc(k.kind)}">Edit words</button></span></div>`).join("")}</div></div>`;
        }).join("");
    };
    draw();
    view.addEventListener("change", (e) => {
      const m = e.target.closest("[data-master]");
      if (m) { busy(m, async () => { await rpc("admin_user_mail_set", { p_cat: m.dataset.master, p_on: m.checked }); um[m.dataset.master] = m.checked; toast(m.checked ? "These e-mails are on" : "These e-mails are off", "ok"); }).catch(() => {}); return; }
      const c = e.target.closest("[data-k]");
      if (c) {
        const k = kinds.find((x) => x.kind === c.dataset.k);
        busy(c, async () => { try { await saveKind(k, c.checked, k); k.enabled = c.checked; k.has_override = !c.checked || !!(k.subject_en || k.subject_bn || k.body_en || k.body_bn); toast(c.checked ? "On" : (k.cat === "admin" ? "Off — you will not get this alert e-mail" : "Off — members will not get this e-mail"), "ok"); } catch (err) { c.checked = !c.checked; throw err; } });
      }
    });
    view.addEventListener("click", (e) => {
      const all = e.target.closest("[data-a-all]");
      if (all) {
        if (!window.confirm("Send yourself about 100 preview e-mails (one of every automatic e-mail)? They count toward today's free limit of 300 and go out one by one.")) return;
        busy(all, async () => { const r = await rpc("admin_mail_test_all"); toast(`Queued ${fmtN(Number(r) || 0)} preview e-mails to your address. They arrive over the next hour ✓`, "ok"); refreshMeter(view); });
        return;
      }
      const b = e.target.closest("[data-edit]"); if (!b) return;
      openKind(kinds.find((x) => x.kind === b.dataset.edit), draw);
    });
  }

  const saveKind = (k, enabled, t) => rpc("admin_mail_kind_set", { p_kind: k.kind, p_enabled: enabled, p_se: t.subject_en || null, p_sb: t.subject_bn || null, p_be: t.body_en || null, p_bb: t.body_bn || null });

  function openKind(k, redraw) {
    const fill = (t, ti, bo) => String(t || "").replace(/\{name\}/g, "Rina").replace(/\{title\}/g, ti || "").replace(/\{body\}/g, bo || "");
    const help = k.kind === "help_reply", adm = k.cat === "admin";
    const sh = sheet(`<h2>${esc(k.label)}</h2>
      ${help ? `<p class="muted" style="margin:0 0 10px">Your chat reply itself is never changed here. You can change the e-mail's <b>subject and heading</b> and the small <b>note at the bottom</b>. Leave a box empty to keep the original words. Every reply is also written in the Help desk; open an e-mail that is still waiting in “Sent &amp; waiting” to fix its reply text.</p>`
      : `<p class="muted" style="margin:0 0 10px">${adm ? "This is the alert e-mail you get at rakib@ for this event (English only, no greeting)." : "This is the e-mail text members get for this service."} It is already written for you; change any words you like. <code>{name}</code> = first name, <code>{title}</code> = the notice title (for example the order number), <code>{body}</code> = the detail from the service (a reason, a message). To go back to the written text, press “Back to original”.</p>
      <div class="ml-ex"><small class="muted">What members get now (English)</small><b>${esc(k.now_se || k.ex_title_en || "(no example yet)")}</b>${k.now_be || k.ex_body_en ? `<p style="white-space:pre-line">${esc(k.now_be || k.ex_body_en)}</p>` : ""}</div>`}
      <div class="fld"><label for="mk-se">${help ? "Subject and heading (English)" : "Subject (English)"}</label><input class="inp" id="mk-se" maxlength="200" value="${esc(k.subject_en || k.tpl_se || "")}" placeholder="${esc(k.ex_title_en || "Original subject")}"></div>
      <div class="fld"${adm ? " hidden" : ""}><label for="mk-sb">${help ? "Subject and heading (বাংলা)" : "Subject (বাংলা)"}</label><input class="inp" id="mk-sb" maxlength="200" value="${esc(k.subject_bn || k.tpl_sb || "")}" placeholder="${esc(k.ex_title_bn || "মূল বিষয়")}"></div>
      <div class="fld"><label for="mk-be">${help ? "Footer note (English)" : "Message (English)"}</label><textarea class="txt" id="mk-be" rows="5" maxlength="3000" placeholder="${esc(k.ex_body_en || "Original message")}">${esc(k.body_en || k.tpl_be || "")}</textarea></div>
      <div class="fld"${adm ? " hidden" : ""}><label for="mk-bb">${help ? "Footer note (বাংলা)" : "Message (বাংলা)"}</label><textarea class="txt" id="mk-bb" rows="5" maxlength="3000" placeholder="${esc(k.ex_body_bn || "মূল বার্তা")}">${esc(k.body_bn || k.tpl_bb || "")}</textarea></div>
      <div class="ml-prev" id="mk-prev" aria-live="polite"></div>
      <div class="acts"><button type="button" class="b b-orange" data-a="save">Save</button><button type="button" class="b b-line" data-a="test">Send a preview to me</button>${k.has_override ? `<button type="button" class="b b-line" data-a="reset">Back to original</button>` : ""}<button type="button" class="b b-line" data-close>Close</button></div>
      <p class="hint muted" style="margin-top:8px">The preview uses the saved words, and goes to your own address within a minute once the e-mail sender is set up.</p>`);
    const v = (id) => $("#" + id, sh.el).value;
    const prev = () => {
      if (help) { $("#mk-prev", sh.el).innerHTML = ""; return; }
      const t = fill(v("mk-se") || k.ex_title_en || k.label, k.ex_title_en, k.ex_body_en), b = fill(v("mk-be") || k.ex_body_en || "", k.ex_title_en, k.ex_body_en || "(the detail from the service)");
      $("#mk-prev", sh.el).innerHTML = `<small class="muted">Preview (English)</small><b>${esc(t)}</b>${b ? `<p style="white-space:pre-line">${esc(b)}</p>` : ""}`;
    };
    ["mk-se", "mk-sb", "mk-be", "mk-bb"].forEach((id) => $("#" + id, sh.el).addEventListener("input", prev));
    prev();
    const same = (x, t) => !t || String(x || "").trim() === String(t || "").trim();   // untouched written text is not saved as an owner text
    const collect = () => {
      const c = { subject_en: v("mk-se").trim(), subject_bn: v("mk-sb").trim(), body_en: v("mk-be").trim(), body_bn: v("mk-bb").trim() };
      if (help) return c;
      if (same(c.subject_en, k.tpl_se)) c.subject_en = ""; if (same(c.subject_bn, k.tpl_sb)) c.subject_bn = "";
      if (same(c.body_en, k.tpl_be)) c.body_en = ""; if (same(c.body_bn, k.tpl_bb)) c.body_bn = "";
      return c;
    };
    const store = (t) => { Object.assign(k, { subject_en: t.subject_en || null, subject_bn: t.subject_bn || null, body_en: t.body_en || null, body_bn: t.body_bn || null }); k.has_override = true; };
    sh.el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-a]"); if (!b) return;
      busy(b, async () => {
        const a = b.dataset.a;
        if (a === "save" || a === "test") {
          const t = collect(); await saveKind(k, k.enabled, t); store(t);
          if (a === "test") { await rpc("admin_mail_test", { p_kind: k.kind }); toast("Preview queued — check your inbox in a minute ✓", "ok"); }
          else { toast("Saved ✓ — the next e-mail uses these words", "ok"); sh.close(); redraw(); }
        } else if (a === "reset") {
          await rpc("admin_mail_kind_reset", { p_kind: k.kind });
          Object.assign(k, { subject_en: null, subject_bn: null, body_en: null, body_bn: null, has_override: false, enabled: true });
          toast("Back to the original words ✓", "ok"); sh.close(); redraw();
        }
      });
    });
  }

  /* ================================================================= ROUTER ================================================================= */
  let tick = 0;
  async function render(h, view) {
    const p = h.split("/").filter(Boolean);
    const run = (fn) => { const r = fn(view); refreshMeter(view); clearInterval(tick); tick = setInterval(() => { if (view.isConnected && !document.hidden) refreshMeter(view); else if (!view.isConnected) clearInterval(tick); }, 60000); return r; };
    if (p.length === 1) return run(viewLog);
    if (p[1] === "who") return run(viewWho);
    if (p[1] === "send") return run(viewSend);
    if (p[1] === "edit") return run(viewEdit);
    location.hash = "#/mail";
  }
  return { handles, render };
};
