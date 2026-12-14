/* Voice of Startup Bangladesh — admin: Help desk (the pop-up help chat on the Competition, List-your-company and Ads & PR pages).
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_HELP(context) once and delegates these routes:
     help (inbox) · help/t/<conversation id> (one chat, reply) · help/answers (automatic answers) · help/settings (on/off, support hours)
   Security: this file is only a UI. Conversations are readable and writable ONLY through the admin_help_* database functions, which check
   is_admin() themselves; the automatic answers (help_faq) and the setting (site_settings 'help_desk') are protected by row-level security
   that allows only the admin. All text is escaped before it is shown. Spam conversations are the only ones that can be deleted. */
window.VOSB_ADMIN_HELP = function (X) {
  "use strict";
  const { sb, esc, toast, modal, fmtDT, fmtN, $, $$ } = X;

  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const rpc = async (name, args) => must(await sb.rpc(name, args || {}));
  const head = (title, extra) => `<div class="page-h"><h1>${esc(title)}</h1>${extra || ""}</div>`;
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const pill = (cls, t) => `<span class="pill ${esc(cls)}">${esc(t)}</span>`;
  const PAGES = { competition: ["Competition", "/competition"], "list-your-company": ["List your company", "/list-your-company"], pr: ["Ads & PR", "/pr"], contact: ["Contact", "/contact"] };
  const ST = { bot: ["Auto-answered", "sched"], needs_admin: ["Needs your reply", "top"], answered: ["You replied", "live"], resolved: ["Resolved", "live"], spam: ["Spam", "draft"] };
  const TOPICS = { general: "General", account: "Account & login", payment: "Payment", fee: "Fees", apply: "How to apply", vote: "Voting", certificate: "Certificate", batch: "Batches & dates", coupon: "Coupons", refund: "Refund", pr: "Ads & PR", listing: "Company listing", other: "Other" };
  const topicName = (t) => TOPICS[t] || (t ? String(t).replace(/[_-]+/g, " ") : "Other");
  const ago = (iso) => {
    if (!iso) return "";
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
    return fmtDT(iso);
  };
  const snip = (s, n) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const fmtBody = (s) => esc(s).replace(/\n/g, "<br>");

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
  const support = () => !!(window.VOSB_ROLE && window.VOSB_ROLE() === "support");   // Support agents: conversations only (no automatic answers, settings or deleting)
  const TABS = [["inbox", "#/help", "Conversations"], ["answers", "#/help/answers", "Automatic answers"], ["settings", "#/help/settings", "Settings"]];
  const tabs = (active) => `<div class="co-tabs" role="tablist" aria-label="Help desk">${TABS.filter((x) => !support() || x[0] === "inbox").map(([k, h, t]) => `<a href="${h}" role="tab" class="${active === k ? "on" : ""}" ${active === k ? 'aria-selected="true"' : ""}>${esc(t)}</a>`).join("")}</div>`;

  /* ---------------- badge: conversations waiting for a reply + new unread ---------------- */
  let stat = null, statAt = 0;
  async function stats(force) {
    if (!force && stat && Date.now() - statAt < 8000) return stat;
    try { stat = await rpc("admin_help_stats"); statAt = Date.now(); } catch (e) { /* keep the last numbers */ }
    return stat;
  }
  async function refreshBadges(force) {
    const s = await stats(force), n = s ? Number(s.unread || 0) + 0 : 0;
    $$("[data-badge='help']").forEach((b) => { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); });
  }
  async function waiting() { const s = await stats(false); return s ? Number(s.waiting || 0) : 0; }

  /* ================================================================= INBOX ================================================================= */
  const FILTERS = [["needs_admin", "Needs reply"], ["open", "Open"], ["bot", "Auto-answered"], ["resolved", "Resolved"], ["all", "All"], ["spam", "Spam"]];
  const S = { filter: "needs_admin", q: "", off: 0 };
  const PAGE_N = 30;
  async function viewInbox(view) {
    bind(view);
    view.innerHTML = head("Help desk", support() ? "" : `<span class="acts"><a class="b b-line" href="#/help/answers">✏️ Edit automatic answers</a></span>`) + tabs("inbox") + loadingCard();
    let rows, st;
    try { [rows, st] = await Promise.all([rpc("admin_help_inbox", { p_filter: S.filter, p_q: S.q || null, p_limit: PAGE_N, p_offset: S.off }), stats(true)]); }
    catch (e) { view.innerHTML = head("Help desk") + tabs("inbox") + errorCard(e); return; }
    if (!view.isConnected) return;
    rows = rows || []; st = st || {};
    refreshBadges(false);
    const total = rows.length ? Number(rows[0].total) : 0;
    const topicBits = Object.entries(st.by_topic || {}).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${esc(topicName(k))} <b>${fmtN(n)}</b>`).join(" · ");
    const pageBits = Object.entries(st.by_page || {}).map(([k, n]) => `${esc((PAGES[k] || [k])[0])} <b>${fmtN(n)}</b>`).join(" · ");
    const solved = Number(st.auto_solved || 0), month = Number(st.month || 0);
    view.innerHTML = head("Help desk", support() ? "" : `<span class="acts"><a class="b b-line" href="#/help/answers">✏️ Edit automatic answers</a></span>`) + tabs("inbox") + `
      <div class="tiles">
        <div class="tile r"><small>Waiting for your reply</small><b>${fmtN(st.waiting || 0)}</b></div>
        <div class="tile"><small>New (unread)</small><b>${fmtN(st.unread || 0)}</b></div>
        <div class="tile g"><small>Chats today</small><b>${fmtN(st.today || 0)}</b></div>
        <div class="tile k"><small>Solved by auto-reply (30 days)</small><b>${fmtN(solved)}${month ? ` <span class="muted" style="font-size:.9rem;font-weight:600">of ${fmtN(month)}</span>` : ""}</b></div>
      </div>
      ${topicBits || pageBits ? `<p class="muted hd-stat">${topicBits ? `<span>Top questions (30 days): ${topicBits}</span>` : ""}${pageBits ? `<span>By page: ${pageBits}</span>` : ""}</p>` : ""}
      <div class="card hd-bar">
        <div class="hd-chips" role="group" aria-label="Filter">${FILTERS.map(([k, t]) => `<button type="button" class="hd-chip${S.filter === k ? " on" : ""}" data-a="filter" data-v="${k}">${esc(t)}${k === "needs_admin" && st.waiting ? ` <i>${fmtN(st.waiting)}</i>` : ""}</button>`).join("")}</div>
        <form class="hd-search" data-a-form="search" role="search"><input class="inp" type="search" id="hd-q" value="${esc(S.q)}" maxlength="80" placeholder="Search name, e-mail, phone or words in a chat" aria-label="Search conversations"><button class="b b-line" type="submit">Search</button></form>
      </div>
      ${rows.length ? `<div class="hd-list">${rows.map((r) => {
        const stp = ST[r.status] || [r.status, "draft"], pg = PAGES[r.page] || [r.page];
        return `<a class="hd-row${r.admin_unread ? " unread" : ""}" href="#/help/t/${esc(r.id)}">
          <span class="hd-dot" aria-hidden="true"></span>
          <span class="hd-main"><b class="hd-who">${esc(r.name || "Guest visitor")}</b>${r.user_email ? ` <span class="muted">· ${esc(r.user_email)}</span>` : r.contact ? ` <span class="muted">· ${esc(r.contact)}</span>` : ""}
            <span class="hd-snip">${r.last_sender === "admin" ? "You: " : r.last_sender === "bot" ? "Auto-reply: " : ""}${esc(snip(r.last_body, 140))}</span></span>
          <span class="hd-meta">${pill(stp[1], stp[0])} ${pill("sched", pg[0])}<small>${esc(topicName(r.topic))} · ${fmtN(r.msg_count)} msg · ${esc(ago(r.last_at))}${r.rating === 1 ? " · 👍" : r.rating === -1 ? " · 👎" : ""}</small></span></a>`;
      }).join("")}</div>
      <div class="hd-pager"><span class="muted">${fmtN(S.off + 1)}–${fmtN(S.off + rows.length)} of ${fmtN(total)}</span>
        <span class="acts"><button type="button" class="b b-line b-sm" data-a="prev" ${S.off ? "" : "disabled"}>← Newer</button><button type="button" class="b b-line b-sm" data-a="next" ${S.off + rows.length < total ? "" : "disabled"}>Older →</button></span></div>`
      : `<div class="card"><p class="muted">${S.filter === "needs_admin" ? "🎉 Nobody is waiting for a reply." : "No conversations here yet."} The help bubble shows on the Competition, List-your-company and Ads &amp; PR pages only.</p></div>`}`;
    const again = () => viewInbox(view);
    view._h.filter = (b) => { S.filter = b.dataset.v; S.off = 0; again(); };
    view._h.prev = () => { S.off = Math.max(0, S.off - PAGE_N); again(); };
    view._h.next = () => { S.off += PAGE_N; again(); };
    const f = view.querySelector("[data-a-form='search']");
    if (f) f.addEventListener("submit", (e) => { e.preventDefault(); S.q = ($("#hd-q", view).value || "").trim(); S.off = 0; if (S.q && S.filter === "needs_admin") S.filter = "all"; again(); });
    if (!view._poll) view._poll = setInterval(() => { if (!view.isConnected) { clearInterval(view._poll); return; } if (document.visibilityState === "visible" && !document.activeElement.matches("#hd-q")) { refreshBadges(true); } }, 30000);
  }

  /* ================================================================= ONE CONVERSATION ================================================================= */
  let faqCache = null;
  async function faqs() {
    if (faqCache) return faqCache;
    faqCache = must(await sb.from("help_faq").select("id,topic,q_en,q_bn,a_en,a_bn,active").eq("active", true).order("sort", { ascending: true })) || [];
    return faqCache;
  }
  async function viewThread(view, id) {
    bind(view);
    view.innerHTML = head("Help desk") + tabs("inbox") + loadingCard();
    let t, list = [];
    try { [t, list] = await Promise.all([rpc("admin_help_thread", { p_id: id }), faqs().catch(() => [])]); }
    catch (e) { view.innerHTML = head("Help desk") + tabs("inbox") + errorCard(e); return; }
    if (!view.isConnected) return;
    refreshBadges(true);
    const stp = ST[t.status] || [t.status, "draft"], pg = PAGES[t.page] || [t.page, "/"];
    const who = t.name || "Guest visitor", bn = t.lang === "bn";
    const facts = [["Name", who], ["Signed in", t.signed_in ? "Yes" : "No — guest"], ["E-mail", t.email || (t.contact && /@/.test(t.contact) ? t.contact : "—")], ["Phone", t.phone || (t.contact && !/@/.test(t.contact) ? t.contact : "—")],
      ["Language", bn ? "Bangla" : "English"], ["Page", pg[0]], ["Topic", topicName(t.topic)], ["Started", fmtDT(t.created_at)]];
    if (t.signed_in) facts.push(["Their activity", `${fmtN(t.comp_apps || 0)} competition application${t.comp_apps === 1 ? "" : "s"}${t.comp_pay_pending ? ` (${fmtN(t.comp_pay_pending)} payment to check)` : ""} · ${fmtN(t.pr_orders || 0)} ad order${t.pr_orders === 1 ? "" : "s"} · ${fmtN(t.companies || 0)} compan${t.companies === 1 ? "y" : "ies"}`]);
    const msg = (m) => `<div class="hd-m ${esc(m.sender)}"><small>${m.sender === "user" ? esc(who) : m.sender === "admin" ? "You (VOSB team)" : "Auto-reply"} · ${esc(fmtDT(m.at))}</small><div>${fmtBody(m.body)}</div></div>`;
    const canned = (list || []).filter((q) => q.active);
    const ml = t.mail_last, mlLine = !ml ? "" : ml.status === "sent" ? ` Last e-mail: sent ${fmtDT(ml.at)}.` : ml.status === "failed" ? ` Last e-mail FAILED${ml.error ? " (" + String(ml.error).slice(0, 120) + ")" : ""}.` : ml.error ? ` Last e-mail is waiting — ${String(ml.error).slice(0, 140)}` : " The last e-mail is queued and goes out within a minute.";
    const mailLine = (t.mail_to ? `Your reply is shown in the chat${t.signed_in ? ", sent as a notification in their account" : ""} <b>and e-mailed to ${esc(t.mail_to)}</b> automatically.${esc(mlLine)}` : `${t.signed_in ? "The visitor sees this in the chat and gets a notification in their account." : "This is a guest with no e-mail on file: they see your reply in the chat the next time they open that page on the same device."} (No e-mail address, so no e-mail copy can be sent.)`);
    view.innerHTML = head("Help desk", `<span class="acts"><a class="b b-line" href="#/help">← All conversations</a></span>`) + tabs("inbox") + `
      <div class="hd-grid">
        <div class="card hd-chat">
          <div class="hd-chat-h"><b>${esc(who)}</b> ${pill(stp[1], stp[0])}${t.rating === 1 ? ` <span title="Visitor said it solved their problem">👍</span>` : t.rating === -1 ? ` <span title="Visitor said it did not help">👎</span>` : ""}</div>
          <div class="hd-msgs" id="hd-msgs" role="log">${(t.messages || []).map(msg).join("") || `<p class="muted">No messages.</p>`}</div>
          ${t.status === "spam" ? `<div class="msg info">Marked as spam. Mark it as open again to reply.</div>` : `
          <div class="hd-reply">
            ${canned.length ? `<label class="hd-ins"><span class="muted">Insert a ready answer</span><select class="sel" id="hd-canned"><option value="">— choose —</option>${canned.map((q, i) => `<option value="${i}">${esc(topicName(q.topic))}: ${esc(snip(bn ? q.q_bn : q.q_en, 60))}</option>`).join("")}</select></label>` : ""}
            <textarea class="txt" id="hd-text" rows="4" maxlength="2000" placeholder="${bn ? "Write your reply (the visitor wrote Bangla — reply in Bangla)…" : "Write your reply…"}"></textarea>
            <div class="acts"><button type="button" class="b b-orange" data-a="reply">Send reply</button><button type="button" class="b b-line" data-a="replyres">Send &amp; mark resolved</button></div>
            <p class="muted" style="font-size:.85rem;margin:6px 0 0">${mailLine}</p>
          </div>`}
        </div>
        <div class="hd-side">
          <div class="card"><h3 style="margin:0 0 8px">About this visitor</h3><dl class="hd-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></div>
          <div class="card"><h3 style="margin:0 0 8px">Your private note</h3><textarea class="txt" id="hd-note" rows="3" maxlength="1000" placeholder="Only you can see this.">${esc(t.admin_note || "")}</textarea>
            <div class="acts"><button type="button" class="b b-line b-sm" data-a="note">Save note</button></div></div>
          <div class="card"><h3 style="margin:0 0 8px">Status</h3><div class="acts hd-st">
            ${t.status !== "resolved" ? `<button type="button" class="b b-line b-sm" data-a="st" data-v="resolved">✓ Mark resolved</button>` : ""}
            ${t.status === "resolved" || t.status === "spam" || t.status === "bot" ? `<button type="button" class="b b-line b-sm" data-a="st" data-v="needs_admin">↺ Needs reply</button>` : ""}
            ${t.status !== "spam" ? `<button type="button" class="b b-line b-sm" data-a="st" data-v="spam">🚫 Spam</button>` : `<button type="button" class="b b-line b-sm" data-a="st" data-v="bot">Not spam</button>${support() ? "" : `<button type="button" class="b b-red b-sm" data-a="del">Delete</button>`}`}
          </div></div>
        </div>
      </div>`;
    const box = $("#hd-msgs", view); if (box) box.scrollTop = box.scrollHeight;
    const text = () => $("#hd-text", view);
    const cn = $("#hd-canned", view);
    if (cn) cn.addEventListener("change", () => { const q = canned[Number(cn.value)]; if (!q) return; const ta = text(); const add = bn ? q.a_bn : q.a_en; ta.value = ta.value ? ta.value.replace(/\s+$/, "") + "\n\n" + add : add; cn.value = ""; ta.focus(); });
    const send = (resolve) => (b) => busy(b, async () => {
      const v = text().value.trim(); if (!v) { toast("Write a reply first", "err"); text().focus(); return; }
      await rpc("admin_help_reply", { p_id: id, p_text: v, p_resolve: !!resolve });
      toast(resolve ? "Reply sent · marked resolved ✓" : "Reply sent ✓", "ok"); stat = null; viewThread(view, id);
    });
    view._h.reply = send(false); view._h.replyres = send(true);
    view._h.note = (b) => busy(b, async () => { await rpc("admin_help_set", { p_id: id, p_note: $("#hd-note", view).value, p_set_note: true }); toast("Note saved ✓", "ok"); });
    view._h.st = (b) => busy(b, async () => { await rpc("admin_help_set", { p_id: id, p_status: b.dataset.v }); toast("Updated ✓", "ok"); stat = null; viewThread(view, id); });
    view._h.del = (b) => busy(b, async () => {
      if (!(await modal({ title: "Delete this spam conversation?", body: "It will be permanently deleted. This cannot be undone.", ok: "Delete", danger: true }))) return;
      await rpc("admin_help_delete", { p_id: id }); toast("Deleted", "ok"); stat = null; location.hash = "#/help";
    });
  }

  /* ================================================================= AUTOMATIC ANSWERS ================================================================= */
  async function viewAnswers(view) {
    bind(view);
    view.innerHTML = head("Help desk") + tabs("answers") + loadingCard();
    let rows;
    try { rows = must(await sb.from("help_faq").select("*").order("sort", { ascending: true }).order("created_at", { ascending: true })) || []; faqCache = null; }
    catch (e) { view.innerHTML = head("Help desk") + tabs("answers") + errorCard(e); return; }
    if (!view.isConnected) return;
    const pageTxt = (p) => (!p || !p.length ? "All pages" : p.map((x) => (PAGES[x] || [x])[0]).join(", "));
    view.innerHTML = head("Help desk", `<span class="acts"><button type="button" class="b b-orange" data-a="new">➕ New answer</button></span>`) + tabs("answers") + `
      <div class="msg info">When a visitor writes a question, the help bubble looks for the best match here and replies at once, in the visitor's language. If nothing matches well, the chat comes to <b>Conversations → Needs reply</b> for you. “Quick question” answers appear as buttons when the bubble opens. <b>Please read every answer once and correct anything that is not true for your business</b> (fees, time limits, refund rules).</div>
      <div class="card" style="padding:0"><div class="table-wrap"><table class="tbl hd-tbl"><thead><tr><th>Question (English / বাংলা)</th><th>Topic</th><th>Shown on</th><th>Used</th><th>On</th><th></th></tr></thead><tbody>
        ${rows.map((r) => `<tr class="${r.active ? "" : "hd-off"}"><td><b>${esc(r.q_en)}</b><br><span class="muted">${esc(r.q_bn)}</span></td><td>${esc(topicName(r.topic))}</td><td>${esc(pageTxt(r.pages))}${r.show_chip ? "" : ' <span class="muted">· no button</span>'}</td><td>${fmtN(r.hits || 0)}</td><td>${r.active ? pill("live", "On") : pill("draft", "Off")}</td><td class="r"><button type="button" class="b b-line b-sm" data-a="edit" data-id="${esc(r.id)}">Edit</button></td></tr>`).join("") || `<tr><td colspan="6" class="muted">No answers yet.</td></tr>`}
      </tbody></table></div></div>`;
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    view._h.new = () => faqDialog(null).then((ok) => ok && viewAnswers(view));
    view._h.edit = (b) => faqDialog(byId[b.dataset.id]).then((ok) => ok && viewAnswers(view));
  }
  function faqDialog(r) {
    const isNew = !r; r = r || { topic: "general", pages: [], q_en: "", q_bn: "", a_en: "", a_bn: "", kw: [], sort: 100, show_chip: true, active: true };
    const fld = (id, label, inner, hint) => `<div class="fld"><label for="${id}">${esc(label)}${hint ? ` <span class="hint">${esc(hint)}</span>` : ""}</label>${inner}</div>`;
    const html = `<div class="cm-two">${fld("hf-qe", "Question (English)", `<input class="inp" id="hf-qe" maxlength="200" value="${esc(r.q_en)}">`)}${fld("hf-qb", "প্রশ্ন (বাংলা)", `<input class="inp" id="hf-qb" maxlength="200" value="${esc(r.q_bn)}">`)}</div>
      <div class="cm-two">${fld("hf-ae", "Answer (English)", `<textarea class="txt" id="hf-ae" rows="5" maxlength="1500">${esc(r.a_en)}</textarea>`, "You can write a page link like /refund-policy — it becomes a link.")}${fld("hf-ab", "উত্তর (বাংলা)", `<textarea class="txt" id="hf-ab" rows="5" maxlength="1500">${esc(r.a_bn)}</textarea>`)}</div>
      ${fld("hf-kw", "Words that should trigger this answer", `<textarea class="txt" id="hf-kw" rows="2" maxlength="600">${esc((r.kw || []).join(", "))}</textarea>`, "Separate with commas. Add both English and Bangla words people really type (e.g. fee, ফি, টাকা, bkash).")}
      <div class="cm-two">${fld("hf-tp", "Topic", `<select class="sel" id="hf-tp">${Object.entries(TOPICS).map(([k, t]) => `<option value="${k}"${r.topic === k ? " selected" : ""}>${esc(t)}</option>`).join("")}${TOPICS[r.topic] ? "" : `<option value="${esc(r.topic)}" selected>${esc(topicName(r.topic))}</option>`}</select>`)}
        ${fld("hf-so", "Order (small number = first)", `<input class="inp" id="hf-so" inputmode="numeric" value="${esc(r.sort)}">`)}</div>
      <div class="fld"><label>Show on</label><div class="hd-pgs">${Object.entries(PAGES).map(([k, [t]]) => `<label class="chk"><input type="checkbox" data-pg="${k}"${!r.pages || !r.pages.length || r.pages.includes(k) ? " checked" : ""}> ${esc(t)}</label>`).join("")}</div></div>
      <label class="chk" style="margin:4px 0"><input type="checkbox" id="hf-ch"${r.show_chip ? " checked" : ""}> Show as a quick-question button when the bubble opens</label>
      <label class="chk" style="margin:4px 0 12px"><input type="checkbox" id="hf-on"${r.active ? " checked" : ""}> This answer is on</label>`;
    return new Promise((resolve) => {
      const bg = document.createElement("div"); bg.className = "modal-bg";
      bg.innerHTML = `<form class="modal pr-modal wide" role="dialog" aria-modal="true" aria-label="${isNew ? "New answer" : "Edit answer"}" novalidate><div class="pr-mh"><h2>${isNew ? "New automatic answer" : "Edit automatic answer"}</h2><button type="button" class="pr-mx" data-x="0" aria-label="Close">✕</button></div><div class="pr-mbody">${html}</div><div class="msg err" hidden></div>
        <div class="acts">${isNew ? "" : `<button type="button" class="b b-red" data-del="1" style="margin-right:auto">Delete</button>`}<button type="button" class="b b-line" data-x="0">Cancel</button><button type="submit" class="b b-orange">Save</button></div></form>`;
      const done = (v) => { bg.remove(); document.removeEventListener("keydown", key); resolve(v); };
      const key = (e) => { if (e.key === "Escape") done(false); };
      const err = (m) => { const e = bg.querySelector(".msg"); e.hidden = false; e.textContent = m; };
      bg.addEventListener("click", async (e) => {
        if (e.target === bg || e.target.closest("[data-x='0']")) { done(false); return; }
        if (e.target.closest("[data-del]")) {
          const bin = window.VOSB_BIN_OK ? await window.VOSB_BIN_OK() : false;
          if (!(await modal({ title: "Delete this answer?", body: bin ? "It moves to the central Trash (last item of the side menu) and you can restore it there. (To keep it but stop using it, untick “This answer is on” instead.)" : "It is removed for good. (To keep it but stop using it, untick “This answer is on” instead.)", ok: "Delete", danger: true }))) return;
          try { must(await sb.from("help_faq").delete().eq("id", r.id)); toast(bin ? "Moved to Trash" : "Deleted", "ok"); done(true); } catch (x) { err(errMsg(x)); }
        }
      });
      bg.querySelector("form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = (id) => bg.querySelector("#" + id).value.trim();
        const pages = Array.from(bg.querySelectorAll("[data-pg]")).filter((c) => c.checked).map((c) => c.dataset.pg);
        const kw = v("hf-kw").split(/[,\n،]+/).map((s) => s.trim().toLowerCase()).filter(Boolean).slice(0, 60);
        if (v("hf-qe").length < 3 || v("hf-qb").length < 3) return err("Write the question in both English and Bangla.");
        if (v("hf-ae").length < 3 || v("hf-ab").length < 3) return err("Write the answer in both English and Bangla.");
        if (!pages.length) return err("Choose at least one page.");
        if (!kw.length) return err("Add at least one trigger word, or the automatic reply can never find this answer.");
        const so = Number(v("hf-so")); if (!Number.isFinite(so)) return err("Order must be a number.");
        const row = { q_en: v("hf-qe"), q_bn: v("hf-qb"), a_en: v("hf-ae"), a_bn: v("hf-ab"), kw, topic: v("hf-tp"), sort: Math.round(so), pages: pages.length === 3 ? [] : pages, show_chip: bg.querySelector("#hf-ch").checked, active: bg.querySelector("#hf-on").checked };
        const sbtn = bg.querySelector("[type=submit]"); sbtn.disabled = true;
        try { must(isNew ? await sb.from("help_faq").insert(row) : await sb.from("help_faq").update(row).eq("id", r.id)); toast("Saved ✓", "ok"); done(true); }
        catch (x) { err(errMsg(x)); sbtn.disabled = false; }
      });
      document.addEventListener("keydown", key);
      document.body.appendChild(bg);
      const f = bg.querySelector("#hf-qe"); if (f) f.focus();
    });
  }

  /* ================================================================= SETTINGS ================================================================= */
  async function viewSettings(view) {
    bind(view);
    view.innerHTML = head("Help desk") + tabs("settings") + loadingCard();
    let cur;
    try { const r = must(await sb.from("site_settings").select("value").eq("key", "help_desk").maybeSingle()); cur = (r && r.value) || {}; }
    catch (e) { view.innerHTML = head("Help desk") + tabs("settings") + errorCard(e); return; }
    if (!view.isConnected) return;
    const on = (k) => !cur.pages || cur.pages[k] !== false;
    view.innerHTML = head("Help desk") + tabs("settings") + `
      <div class="card" style="max-width:720px"><div class="fld"><label class="chk"><input type="checkbox" id="hs-on"${cur.enabled === false ? "" : " checked"}> <b>Help bubble is on</b></label><p class="muted" style="margin:4px 0 0">Turn this off to hide the bubble everywhere at once.</p></div>
        <div class="fld"><label>Show the bubble on</label>${Object.entries(PAGES).map(([k, [t, h]]) => `<label class="chk" style="display:block;margin:4px 0"><input type="checkbox" data-pg="${k}"${on(k) ? " checked" : ""}> ${esc(t)} <span class="muted">(${esc(h)})</span></label>`).join("")}
          <p class="muted" style="margin:6px 0 0">It is never shown on any other page.</p></div>
        <div class="cm-two"><div class="fld"><label for="hs-he">Line under the bubble title (English)</label><input class="inp" id="hs-he" maxlength="90" value="${esc(cur.hours_en || "")}" placeholder="e.g. Team replies 10am–6pm (Sat–Thu)"></div>
          <div class="fld"><label for="hs-hb">বাবলের শিরোনামের নিচের লাইন (বাংলা)</label><input class="inp" id="hs-hb" maxlength="90" value="${esc(cur.hours_bn || "")}" placeholder="যেমন: টিম উত্তর দেয় সকাল ১০টা–সন্ধ্যা ৬টা"></div></div>
        <p class="muted" style="margin:0 0 10px">Leave these empty to show the default line.</p>
        <div class="acts"><button type="button" class="b b-orange" data-a="save">Save</button></div></div>`;
    view._h.save = (b) => busy(b, async () => {
      const pages = {}; $$("[data-pg]", view).forEach((c) => { pages[c.dataset.pg] = c.checked; });
      const value = { ...cur, enabled: $("#hs-on", view).checked, pages, hours_en: $("#hs-he", view).value.trim(), hours_bn: $("#hs-hb", view).value.trim() };
      if (!value.hours_en) delete value.hours_en; if (!value.hours_bn) delete value.hours_bn;
      must(await sb.from("site_settings").upsert({ key: "help_desk", value, updated_at: new Date().toISOString() }, { onConflict: "key" }));
      cur = value; toast("Saved ✓ — visitors see the change the next time they open the page", "ok");
    });
  }

  /* ================================================================= ROUTER ================================================================= */
  const handles = (h) => h === "help" || h.indexOf("help/") === 0;
  async function render(h, view) {
    const p = h.split("/").filter(Boolean);
    if (p.length === 1) return viewInbox(view);
    if (support() && p[1] !== "t") { location.hash = "#/help"; return; }
    if (p[1] === "answers") return viewAnswers(view);
    if (p[1] === "settings") return viewSettings(view);
    if (p[1] === "t" && /^[0-9a-f-]{36}$/i.test(p[2] || "")) return viewThread(view, p[2]);
    location.hash = "#/help";
  }
  return { handles, render, refreshBadges, waiting, stats };
};
