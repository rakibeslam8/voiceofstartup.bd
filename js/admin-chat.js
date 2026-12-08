/* Voice of Startup Bangladesh — admin: Company messages (Companies → Messages).
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_CHAT(context) once and delegates these routes:
     company-messages                 (every company that has conversations, newest first)
     company-messages/c/<company id>  (all conversations of one company: who wrote to it)
     company-messages/t/<thread id>   (the full transcript, files and images included)
   Security: this file is only a UI. Conversations are readable and changeable ONLY through the admin_chat_* database functions, which check
   is_admin() themselves; attached files sit in the private "company-chat" bucket and are opened with short-lived signed links (admin may read).
   All text is escaped before it is shown. Nothing is ever hard-deleted: "Hide" only blanks a message for the two people (admin still sees it, marked). */
window.VOSB_ADMIN_CHAT = function (X) {
  "use strict";
  const { sb, esc, toast, modal, fmtDT, fmtN, $, $$ } = X;
  const tabsHtml = typeof X.tabsHtml === "function" ? X.tabsHtml : () => "";

  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const rpc = async (name, args) => must(await sb.rpc(name, args || {}));
  const head = (title, extra) => `<div class="page-h"><h1>${esc(title)}</h1>${extra || ""}</div>`;
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const pill = (cls, t) => `<span class="pill ${esc(cls)}">${esc(t)}</span>`;
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const snip = (s, n) => { s = String(s == null ? "" : s).replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const fmtBody = (s) => esc(s).replace(/\n/g, "<br>");
  const ago = (iso) => {
    if (!iso) return "";
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now"; if (s < 3600) return Math.floor(s / 60) + " min ago"; if (s < 86400) return Math.floor(s / 3600) + " h ago"; if (s < 86400 * 7) return Math.floor(s / 86400) + " d ago";
    return fmtDT(iso);
  };
  const size = (n) => { n = Number(n) || 0; return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : n ? n + " B" : ""; };
  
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
      if (b.tagName === "A" && !b.getAttribute("href")) e.preventDefault();
      view._h[b.dataset.a](b, e);
    });
  }

  /* ---------- CSV (admin-only data; first character is neutralised so Excel never runs a formula) ---------- */
  const csvCell = (v) => { v = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  function downloadRows(name, rows) {
    const cols = []; rows.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); }));
    const body = rows.map((r) => cols.map((k) => csvCell(r[k])).join(","));
    const blob = new Blob(["﻿" + [cols.map((k) => csvCell(k.replace(/_/g, " "))).join(",")].concat(body).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  const exportBtn = `<button type="button" class="b b-line b-sm" data-a="csv" title="Every conversation: company, owner, who wrote, e-mail, counts, dates (CSV)">⬇ Export (CSV)</button>`;
  const bindExport = (view) => {
    view._h.csv = (b) => busy(b, async () => {
      const rows = await rpc("admin_chat_export");
      if (!rows || !rows.length) { toast("Nothing to export yet", "err"); return; }
      downloadRows(`vosb-company-messages-${new Date().toISOString().slice(0, 10)}.csv`, rows);
      toast(`${fmtN(rows.length)} conversations exported`, "ok");
    });
  };

  /* ---------- the badge on the "Messages" tab: reported conversations need a look ---------- */
  let totals = null, totalsAt = 0;
  async function counts(force) {
    if (!force && totals && Date.now() - totalsAt < 15000) return totals;
    try { const o = await rpc("admin_chat_overview", { p_limit: 1, p_offset: 0 }); totals = (o && o.totals) || null; totalsAt = Date.now(); } catch (e) { /* keep last */ }
    return totals;
  }

  const tabs = async () => { try { return await tabsHtml("msg"); } catch (e) { return ""; } };
  const who = (n, e) => `${esc(n || "Member")}${e ? ` <span class="muted">· ${esc(e)}</span>` : ""}`;

  /* ================================================================= ALL COMPANIES ================================================================= */
  const S = { q: "", off: 0 };
  const PAGE_N = 40;
  async function viewOverview(view) {
    bind(view);
    const tb = await tabs();
    view.innerHTML = head("Company messages") + tb + loadingCard();
    let o;
    try { o = await rpc("admin_chat_overview", { p_q: S.q || null, p_limit: PAGE_N, p_offset: S.off }); }
    catch (e) { view.innerHTML = head("Company messages") + tb + errorCard(e); return; }
    if (!view.isConnected) return;
    totals = o.totals || {}; totalsAt = Date.now();
    const t = totals, rows = o.companies || [];
    const title = head("Company messages", `<span class="acts">${exportBtn}</span>`);
    view.innerHTML = title + tb + `
      <div class="tiles five">
        <div class="tile"><small>Conversations</small><b>${fmtN(t.threads || 0)}</b></div>
        <div class="tile g"><small>Messages</small><b>${fmtN(t.messages || 0)}</b></div>
        <div class="tile k"><small>Companies with chats</small><b>${fmtN(t.companies || 0)}</b></div>
        <div class="tile ${t.reported ? "r" : ""}"><small>Reported</small><b>${fmtN(t.reported || 0)}</b></div>
        <div class="tile"><small>Closed</small><b>${fmtN(t.closed || 0)}</b></div>
      </div>
      <p class="muted cm-note">Anyone who is signed in can write to a listed company from its page; the company owner answers here and in their account. Both sides get a notification for each new message. You can read every conversation below — people are told this in the chat window.</p>
      <div class="card hd-bar"><form class="hd-search" data-a-form="search" role="search"><input class="inp" type="search" id="cm-q" value="${esc(S.q)}" maxlength="80" placeholder="Search a company, or a person's name or e-mail" aria-label="Search company messages"><button class="b b-line" type="submit">Search</button>${S.q ? `<button class="b b-line" type="button" data-a="clear">Clear</button>` : ""}</form></div>
      ${rows.length ? `<div class="hd-list">${rows.map((c) => `<a class="hd-row cm-co${c.owner_unread ? " unread" : ""}" href="#/company-messages/c/${esc(c.id)}">
          <span class="hd-dot" aria-hidden="true"></span>
          <span class="hd-main"><b class="hd-who">${esc(c.name)}</b> <span class="muted">· owner ${who(c.owner_name, c.owner_email)}</span>
            <span class="hd-snip">${fmtN(c.threads)} conversation${c.threads === 1 ? "" : "s"} · ${fmtN(c.messages)} message${c.messages === 1 ? "" : "s"} · last ${esc(ago(c.last_at))}</span></span>
          <span class="hd-meta">${c.reported ? pill("top", fmtN(c.reported) + " reported") : ""} ${c.closed ? pill("draft", fmtN(c.closed) + " closed") : ""} ${c.owner_unread ? pill("sched", fmtN(c.owner_unread) + " unread by owner") : ""}</span></a>`).join("")}</div>
      <div class="hd-pager"><span class="muted">${fmtN(S.off + 1)}–${fmtN(S.off + rows.length)}</span>
        <span class="acts"><button type="button" class="b b-line b-sm" data-a="prev" ${S.off ? "" : "disabled"}>← Newer</button><button type="button" class="b b-line b-sm" data-a="next" ${rows.length < PAGE_N ? "disabled" : ""}>Older →</button></span></div>`
      : `<div class="card"><p class="muted">${S.q ? "No company or person matches that search." : "💬 No company has received a message yet. A “Message” button shows on every listed company that has an owner."}</p></div>`}`;
    bindExport(view);
    const again = () => viewOverview(view);
    view._h.prev = () => { S.off = Math.max(0, S.off - PAGE_N); again(); };
    view._h.next = () => { S.off += PAGE_N; again(); };
    view._h.clear = () => { S.q = ""; S.off = 0; again(); };
    const f = view.querySelector("[data-a-form='search']");
    if (f) f.addEventListener("submit", (e) => { e.preventDefault(); S.q = ($("#cm-q", view).value || "").trim(); S.off = 0; again(); });
  }

  /* ================================================================= ONE COMPANY ================================================================= */
  async function viewCompany(view, id) {
    bind(view);
    const tb = await tabs();
    view.innerHTML = head("Company messages") + tb + loadingCard();
    let d;
    try { d = await rpc("admin_chat_threads", { p_company: id }); }
    catch (e) { view.innerHTML = head("Company messages") + tb + errorCard(e); return; }
    if (!view.isConnected) return;
    const c = d.company || {}, list = d.threads || [];
    const msgs = list.reduce((n, x) => n + (x.msg_count || 0), 0);
    view.innerHTML = head(c.name || "Company", `<span class="acts"><a class="b b-line" href="#/company-messages">← All companies</a>${c.id && c.status === "published" && c.slug ? ` <a class="b b-line" href="/company/${esc(encodeURIComponent(c.slug))}" target="_blank" rel="noopener">View company page ↗</a>` : ""}${c.id ? ` <a class="b b-line" href="#/companies/${esc(c.id)}">Open company ✎</a>` : ""}</span>`) + tb + `
      <div class="card cm-who"><dl class="hd-facts"><dt>Company owner</dt><dd>${esc(c.owner_name || "—")}</dd><dt>Owner e-mail</dt><dd>${esc(c.owner_email || "—")}</dd><dt>Conversations</dt><dd>${fmtN(list.length)} · ${fmtN(msgs)} message${msgs === 1 ? "" : "s"}</dd></dl></div>
      ${list.length ? `<div class="hd-list">${list.map((t) => {
        const side = t.last_sender === "owner" ? "Owner: " : t.last_sender === "visitor" ? esc((t.visitor_name || "Visitor")) + ": " : "";
        return `<a class="hd-row${t.owner_unread ? " unread" : ""}" href="#/company-messages/t/${esc(t.id)}">
          <span class="hd-dot" aria-hidden="true"></span>
          <span class="hd-main"><b class="hd-who">${esc(t.visitor_name || "Member")}</b> <span class="muted">${t.visitor_email ? "· " + esc(t.visitor_email) : ""}${t.visitor_type ? " · " + esc(String(t.visitor_type).replace(/_/g, " ")) : ""}</span> <span class="muted">→ wrote to ${esc(c.name || "the company")}</span>
            <span class="hd-snip">${side}${esc(snip(t.last_preview, 140))}</span></span>
          <span class="hd-meta">${t.reported_at ? pill("top", "Reported") : ""} ${t.blocked_by ? pill("draft", "Closed by " + (t.blocked_by === "admin" ? "VOSB" : "owner")) : ""}<small>${fmtN(t.msg_count)} msg · ${esc(ago(t.last_msg_at))}${t.owner_unread ? " · owner has not read " + fmtN(t.owner_unread) : ""}</small></span></a>`;
      }).join("")}</div>` : `<div class="card"><p class="muted">No messages for this company yet.</p></div>`}`;
  }

  /* ================================================================= ONE TRANSCRIPT ================================================================= */
  async function signed(paths) {
    const out = {};
    if (!paths.length) return out;
    await Promise.all(paths.map(async (p) => {
      try { const r = await sb.storage.from("company-chat").createSignedUrl(p, 3600); if (r && r.data && r.data.signedUrl) out[p] = r.data.signedUrl; } catch (e) { /* link stays missing */ }
    }));
    return out;
  }
  const safeUrl = (u) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : "");
  async function viewThread(view, id) {
    bind(view);
    const tb = await tabs();
    view.innerHTML = head("Company messages") + tb + loadingCard();
    let d, urls = {};
    try {
      d = await rpc("admin_chat_messages", { p_thread: id });
      urls = await signed(((d && d.messages) || []).filter((m) => m.att_path && !m.removed).map((m) => m.att_path));
    } catch (e) { view.innerHTML = head("Company messages") + tb + errorCard(e); return; }
    if (!view.isConnected) return;
    const t = d.thread || {}, list = d.messages || [];
    const vis = t.visitor_name || "Member", own = t.owner_name || "Company owner", co = t.company_name || "Company";
    const closed = t.blocked_by === "admin" ? "Closed by VOSB" : t.blocked_by === "owner" ? "Closed by the company" : "";
    const att = (m) => {
      if (!m.att_path) return "";
      if (m.removed) return "";
      const u = safeUrl(urls[m.att_path]), nm = esc(m.att_name || "file"), meta = size(m.att_size);
      if (!u) return `<div class="cm-att muted">📎 ${nm}${meta ? " · " + esc(meta) : ""} — link could not be made</div>`;
      return m.att_type === "image"
        ? `<a class="cm-img" href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="${nm}" loading="lazy"></a><small class="muted">${nm}${meta ? " · " + esc(meta) : ""}</small>`
        : `<a class="cm-att" href="${esc(u)}" target="_blank" rel="noopener" download>📎 <b>${nm}</b>${meta ? ` <span class="muted">· ${esc(meta)}</span>` : ""}</a>`;
    };
    const msg = (m) => {
      const name = m.role === "owner" ? own + " (owner)" : vis;
      return `<div class="hd-m cm-m ${m.role === "owner" ? "admin" : "user"}${m.removed ? " cm-gone" : ""}" data-id="${esc(String(m.id))}">
        <small>${esc(name)} · ${esc(fmtDT(m.at))}${m.removed ? " · hidden by VOSB" : ""}</small>
        ${m.removed ? `<div class="muted"><i>Hidden — the two people no longer see this message.</i></div>` : ""}
        ${m.body ? `<div>${fmtBody(m.body)}</div>` : ""}
        ${m.removed && !m.body ? "" : att(m)}
        <span class="cm-act"><button type="button" class="b b-line b-sm" data-a="${m.removed ? "unhide" : "hide"}" data-id="${esc(String(m.id))}">${m.removed ? "Show again" : "Hide"}</button></span></div>`;
    };
    view.innerHTML = head(`${vis} ↔ ${co}`, `<span class="acts"><a class="b b-line" href="#/company-messages/c/${esc(t.company_id || "")}">← ${esc(co)}</a><a class="b b-line" href="#/company-messages">All companies</a></span>`) + tb + `
      <div class="hd-grid">
        <div class="card hd-chat">
          <div class="hd-chat-h"><b>${esc(vis)}</b> wrote to <b>${esc(co)}</b> ${t.reported_at ? pill("top", "Reported") : ""} ${closed ? pill("draft", closed) : pill("live", "Open")}</div>
          <div class="hd-msgs cm-msgs" id="cm-msgs" role="log" aria-label="Conversation">${list.map(msg).join("") || `<p class="muted">No messages.</p>`}</div>
          <p class="muted" style="font-size:.85rem;margin:8px 0 0">You are reading this as admin. You cannot write in this conversation — the company owner and the member talk to each other. Use “Hide” to remove a harmful message from both of their screens.</p>
        </div>
        <div class="hd-side">
          <div class="card"><h3 style="margin:0 0 8px">Who</h3><dl class="hd-facts">
            <dt>Wrote first</dt><dd>${esc(vis)}</dd><dt>E-mail</dt><dd>${esc(t.visitor_email || "—")}</dd>
            <dt>Company</dt><dd>${esc(co)}</dd><dt>Owner</dt><dd>${esc(own)}</dd>
            <dt>Started</dt><dd>${esc(fmtDT(t.created_at))}</dd><dt>Messages</dt><dd>${fmtN(t.msg_count || list.length)}</dd></dl></div>
          ${t.reported_at ? `<div class="card cm-rep"><h3 style="margin:0 0 6px">🚩 Reported ${esc(ago(t.reported_at))}</h3><p style="margin:0 0 8px">${t.report_reason ? fmtBody(t.report_reason) : `<span class="muted">No reason given.</span>`}</p><div class="acts"><button type="button" class="b b-line b-sm" data-a="clear">Clear the report</button></div></div>` : ""}
          <div class="card"><h3 style="margin:0 0 8px">Conversation</h3><div class="acts">
            ${t.blocked_by === "admin" ? `<button type="button" class="b b-line b-sm" data-a="reopen">↺ Reopen</button>` : t.blocked_by === "owner" ? `<button type="button" class="b b-line b-sm" data-a="close">Also close as VOSB</button>` : `<button type="button" class="b b-red b-sm" data-a="close">Close this conversation</button>`}
          </div><p class="muted" style="font-size:.85rem;margin:8px 0 0">Closing stops new messages from both sides. It never deletes anything, and you can reopen it.</p></div>
        </div>
      </div>`;
    const box = $("#cm-msgs", view); if (box) box.scrollTop = box.scrollHeight;
    const again = () => { totals = null; viewThread(view, id); };
    view._h.hide = (b) => busy(b, async () => {
      if (!(await modal({ title: "Hide this message?", body: "The member and the company owner will no longer see its text or file. You can still see it here and show it again later.", ok: "Hide", danger: true }))) return;
      await rpc("admin_chat_hide_message", { p_id: Number(b.dataset.id), p_hidden: true }); toast("Message hidden", "ok"); again();
    });
    view._h.unhide = (b) => busy(b, async () => { await rpc("admin_chat_hide_message", { p_id: Number(b.dataset.id), p_hidden: false }); toast("Message shown again", "ok"); again(); });
    view._h.close = (b) => busy(b, async () => {
      if (!(await modal({ title: "Close this conversation?", body: "Neither side can send new messages until you reopen it. Nothing is deleted.", ok: "Close", danger: true }))) return;
      await rpc("admin_chat_set_blocked", { p_thread: id, p_blocked: true }); toast("Conversation closed", "ok"); again();
    });
    view._h.reopen = (b) => busy(b, async () => { await rpc("admin_chat_set_blocked", { p_thread: id, p_blocked: false }); toast("Conversation reopened", "ok"); again(); });
    view._h.clear = (b) => busy(b, async () => { await rpc("admin_chat_clear_report", { p_thread: id }); toast("Report cleared", "ok"); again(); });
  }

  /* ---------------- router entry ---------------- */
  function handles(h) {
    if (h === "company-messages") return true;
    const p = String(h).split("/");
    return p[0] === "company-messages" && (p[1] === "c" || p[1] === "t") && UUID.test(p[2] || "");
  }
  async function render(h, view) {
    const p = String(h).split("/");
    if (p[1] === "c" && UUID.test(p[2] || "")) return viewCompany(view, p[2]);
    if (p[1] === "t" && UUID.test(p[2] || "")) return viewThread(view, p[2]);
    return viewOverview(view);
  }
  return { handles, render, counts };
};
