/* Voice of Startup Bangladesh — admin: E-paper desk (owner only).
   Loaded before admin.js. admin.js calls window.VOSB_ADMIN_EPAPER(context) once and delegates these routes:
     epaper (all editions, build one, hold / go live) · epaper/<id> (edit one edition: move stories between pages, add / remove stories, editorial, save)
   Security: this file is only a UI. Everything is read and written through the admin_epaper_* database functions, which check is_admin() themselves
   (the epaper_editions table has no browser access at all). All text is escaped before it is shown. */
window.VOSB_ADMIN_EPAPER = function (X) {
  "use strict";
  const { sb, esc, toast, modal, fmtDT, $ } = X;

  const errMsg = (e) => String((e && (e.message || e.details)) || e || "Something went wrong");
  const must = (res) => { if (res && res.error) throw new Error(errMsg(res.error)); return res ? res.data : null; };
  const rpc = async (name, args) => must(await sb.rpc(name, args || {}));
  async function busy(b, fn) {
    if (b) b.disabled = true;
    try { await fn(); } catch (e) { toast(errMsg(e), "err"); }
    finally { if (b && b.isConnected) b.disabled = false; }
  }
  const handles = (h) => h === "epaper" || h.indexOf("epaper/") === 0;
  const isUuid = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || "");
  const BN = "০১২৩৪৫৬৭৮৯";
  const bn = (v) => String(v).replace(/\d/g, (d) => BN[d]);
  const dayLabel = (d) => { try { return new Date(d + "T00:00:00+06:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }); } catch (e) { return d; } };
  const loadingCard = () => `<div class="card"><p class="muted">Loading…</p></div>`;
  const errorCard = (e) => `<div class="card"><div class="msg err">${esc(errMsg(e))}</div></div>`;
  const statePill = (r) => r.status === "live" ? `<span class="pill live">Live</span>` : r.hold ? `<span class="pill top">On hold</span>` : `<span class="pill sched">Draft · goes live automatically</span>`;

  const filesPill = (r) => r.status !== "live" ? "" : r.pdf && r.imgs >= 8 ? `<span class="pill live">PDF + pictures ready</span>` : `<span class="pill sched">PDF being made (≈ 20 min)</span>`;

  /* ============================== list ============================== */
  async function viewList(view) {
    view.innerHTML = `<div class="page-h"><h1>E-paper</h1><a class="b b-line" href="/epaper" target="_blank" rel="noopener">Open public page ↗</a></div>${loadingCard()}`;
    let o;
    try { o = await rpc("admin_epaper_overview"); } catch (e) { view.innerHTML = `<div class="page-h"><h1>E-paper</h1></div>${errorCard(e)}`; return; }
    const rows = (o && o.rows) || [], today = (o && o.today) || "", cfg = (o && o.cfg) || {};
    const t = rows.find((r) => r.d === today);
    view.innerHTML = `<div class="page-h"><h1>E-paper</h1><a class="b b-line" href="/epaper" target="_blank" rel="noopener">Open public page ↗</a></div>
      <div class="card">
        <h2 style="margin-top:0">Today · ${esc(dayLabel(today))}</h2>
        ${t ? `<p>${statePill(t)} &nbsp; ${esc(String(t.stories))} stories${t.n ? " · issue " + esc(String(t.n)) : ""}</p>
          <div class="acts" style="display:flex;gap:10px;flex-wrap:wrap"><a class="b b-orange" href="#/epaper/${esc(t.id)}">Review &amp; edit today's issue</a>
          ${t.status === "live" ? `<button class="b b-line" data-act="unlive" data-id="${esc(t.id)}">Take down</button>` : `<button class="b b-line" data-act="live" data-id="${esc(t.id)}">Go live now</button>`}</div>`
          : `<p class="muted">Today's issue has not been built yet. It is built automatically from 6:00 am (Dhaka) and goes live at 6:30 am unless you put it on hold.</p>
          <button class="b b-orange" data-act="build" data-d="${esc(today)}">Build today's issue now</button>`}
        ${t && t.status === "live" ? `<p>${filesPill(t)} &nbsp; ${t.announced ? `<span class="pill live">Members told ✓</span>` : `<span class="pill draft">Not announced</span>`}</p>` : ""}
        <p class="hint muted" style="margin-top:14px">How it works: every morning the desk picks the best stories into 8 pages. A draft goes live by itself at 6:30 am unless it is on hold. Open an issue to change pages or stories.</p>
      </div>
      <div class="card"><h2 style="margin-top:0">When an issue goes live</h2>
        <label class="chk" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="ep-cpush" ${cfg.push !== false ? "checked" : ""}> Send a push notification to everyone who allowed notifications</label>
        <label class="chk" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="ep-cmail" ${cfg.mail !== false ? "checked" : ""}> E-mail the issue to members who asked for it (${esc(String(o.mail_members || 0))} member${Number(o.mail_members) === 1 ? "" : "s"} so far)</label>
        <p class="hint muted">Only today's issue is announced, and only once. Members choose the e-mail themselves with the “ইমেইলে ই-পেপার” button on the public page, so no one gets mail they did not ask for.</p></div>
      <div class="card"><h2 style="margin-top:0">Build an older issue</h2>
        <div class="fld"><label for="ep-bd">Date</label><input class="inp" id="ep-bd" type="date" max="${esc(today)}" value="${esc(today)}"></div>
        <button class="b b-line" data-act="build-pick">Build for this date</button>
        <p class="hint muted">Uses the stories published on that day. If an issue already exists for the date, it is kept unless you rebuild it from its edit page.</p></div>
      <div class="card"><h2 style="margin-top:0">All issues</h2>
        ${rows.length ? `<div class="ml-rows">${rows.map((r) => `<a class="ml-row" href="#/epaper/${esc(r.id)}"><span><b>${esc(dayLabel(r.d))}</b><br><span class="muted">${r.n ? "Issue " + esc(String(r.n)) + " · " : ""}${esc(String(r.stories))} stories</span></span><span>${statePill(r)} ${filesPill(r)}</span></a>`).join("")}</div>` : `<p class="muted">No issues yet.</p>`}
      </div>`;
    view.onchange = (e) => {
      if (e.target.id !== "ep-cpush" && e.target.id !== "ep-cmail") return;
      const push = ($("#ep-cpush", view) || {}).checked, mail = ($("#ep-cmail", view) || {}).checked;
      busy(null, async () => { await rpc("admin_epaper_cfg_set", { p_push: !!push, p_mail: !!mail }); toast("Saved ✓", "ok"); });
    };
    view.onclick = async (e) => {
      const b = e.target.closest("[data-act]"); if (!b) return;
      const act = b.dataset.act;
      if (act === "live") return busy(b, async () => { await rpc("admin_epaper_live", { p_id: b.dataset.id }); toast("Issue is live ✓", "ok"); viewList(view); });
      if (act === "unlive") { if (!(await modal({ title: "Take down this issue?", body: "It will disappear from the public e-paper and stay as a draft on hold.", ok: "Take down", danger: true }))) return; return busy(b, async () => { await rpc("admin_epaper_unlive", { p_id: b.dataset.id }); toast("Taken down", "ok"); viewList(view); }); }
      if (act === "build" || act === "build-pick") {
        const d = act === "build" ? b.dataset.d : ($("#ep-bd", view) || {}).value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return toast("Choose a date", "err");
        return busy(b, async () => { const r = await rpc("admin_epaper_build", { p_date: d, p_force: false }); toast(r && r.skipped ? "An issue already exists for that date" : "Issue built ✓", "ok"); viewList(view); });
      }
    };
  }

  /* ============================== editor ============================== */
  async function viewEdit(view, id) {
    view.innerHTML = `<div class="page-h"><h1>E-paper issue</h1><a class="b b-line" href="#/epaper">← All issues</a></div>${loadingCard()}`;
    let ed;
    try { ed = await rpc("admin_epaper_get", { p_id: id }); } catch (e) { view.innerHTML = `<div class="page-h"><h1>E-paper issue</h1><a class="b b-line" href="#/epaper">← All issues</a></div>${errorCard(e)}`; return; }
    if (!ed || !ed.pages) { view.innerHTML = `<div class="page-h"><h1>E-paper issue</h1><a class="b b-line" href="#/epaper">← All issues</a></div><div class="card"><p class="muted">Issue not found.</p></div>`; return; }
    const st = { ed, pages: JSON.parse(JSON.stringify(ed.pages)), editorial: ed.editorial ? { title: ed.editorial.title || "", body: ed.editorial.body || "", author: ed.editorial.author || "VOSB Team" } : { title: "", body: "", author: "VOSB Team" }, hold: !!ed.hold, open: 0, dirty: false, edit: null, sum: null };
    const mark = () => { st.dirty = true; const s = $("#ep-save", view); if (s) s.textContent = "Save changes ●"; };

    const storyRow = (it, pi, ii, n) => `<div class="ml-row" style="align-items:flex-start;gap:10px"><div style="flex:1;min-width:0"><b>${esc(it.t)}</b><br><span class="muted">${esc(it.s || "")}${it.q ? " · short card" : ""}</span></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        <button class="b b-line b-sm" data-a="up" data-pi="${pi}" data-ii="${ii}" ${ii === 0 ? "disabled" : ""} aria-label="Move up">↑</button>
        <button class="b b-line b-sm" data-a="down" data-pi="${pi}" data-ii="${ii}" ${ii === n - 1 ? "disabled" : ""} aria-label="Move down">↓</button>
        <select class="sel" data-a="move" data-pi="${pi}" data-ii="${ii}" aria-label="Move to page" style="max-width:130px"><option value="">Move to…</option>${st.pages.map((p, k) => k === pi ? "" : `<option value="${k}">Page ${k + 1}</option>`).join("")}</select>
        <button class="b b-line b-sm" data-a="edit" data-pi="${pi}" data-ii="${ii}" aria-label="Edit story">✎ Edit</button>
        <button class="b b-line b-sm" data-a="del" data-pi="${pi}" data-ii="${ii}" aria-label="Remove story">✕</button></div></div>${st.edit && st.edit.pi === pi && st.edit.ii === ii ? editBox(it) : ""}`;
    const editBox = (it) => `<div class="card" style="margin:6px 0 12px;background:#faf8f2">
        <div class="fld"><label for="ep-ft">Headline (max 220)</label><input class="inp" id="ep-ft" maxlength="220" value="${esc(it.t || "")}"></div>
        <div class="fld"><label for="ep-fx">Short intro under the headline (optional, max 420)</label><textarea class="txt" id="ep-fx" rows="3" maxlength="420">${esc(it.x || "")}</textarea></div>
        <div class="fld"><label for="ep-fs">Source name</label><input class="inp" id="ep-fs" maxlength="60" value="${esc(it.s || "")}"></div>
        <div class="fld"><label for="ep-fi">Picture address (https only; leave empty for no picture)</label><input class="inp" id="ep-fi" maxlength="600" value="${esc(it.img || "")}" placeholder="https://…"></div>
        ${it.img && /^https:\/\//.test(it.img) ? `<p><img src="${esc(it.img)}" alt="" style="max-width:220px;max-height:130px;border-radius:6px;border:1px solid #ddd" referrerpolicy="no-referrer"></p>` : ""}
        ${it.id ? `<div class="fld"><label for="ep-fsum">Printed summary (100–2400 characters; empty = print the article text, cut at sentences)</label>
          <textarea class="txt" id="ep-fsum" rows="9" maxlength="2400" ${st.sum === null ? "disabled placeholder=\"Loading…\"" : ""}>${esc(st.sum || "")}</textarea>
          <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="b b-orange b-sm" data-a="sumsave" ${st.sum === null ? "disabled" : ""}>Save summary now</button><span class="muted" id="ep-sumn"></span></div></div>` : `<p class="muted">This story has no linked article, so it has no separate summary.</p>`}
        <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button class="b b-line b-sm" data-a="editdone">Done</button><span class="muted">Headline, intro, source and picture are saved with “Save changes” at the top.</span></div></div>`;

    function draw() {
      const live = st.ed.status === "live";
      view.innerHTML = `<div class="page-h"><h1>${esc(dayLabel(st.ed.date))}</h1><a class="b b-line" href="#/epaper">← All issues</a></div>
        <div class="card"><p>${live ? `<span class="pill live">Live</span>` : st.hold ? `<span class="pill top">On hold</span>` : `<span class="pill sched">Draft · goes live automatically at 6:30 am</span>`}
          ${st.ed.issue_no ? ` &nbsp; Issue ${esc(String(st.ed.issue_no))}` : ` &nbsp; <span class="muted">Issue ${esc(String(st.ed.next_issue || ""))} when it goes live</span>`}</p>
          <label class="chk" style="display:flex;gap:8px;align-items:center;margin:8px 0"><input type="checkbox" id="ep-hold" ${st.hold ? "checked" : ""}> Don't go live automatically (I will press “Go live” myself)</label>
          <div class="acts" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
            <button class="b b-orange" id="ep-save">${st.dirty ? "Save changes ●" : "Save changes"}</button>
            ${live ? `<button class="b b-line" id="ep-unlive">Take down</button>` : `<button class="b b-line" id="ep-live">Save &amp; go live now</button>`}
            <a class="b b-line" href="/epaper?d=${esc(st.ed.date)}" target="_blank" rel="noopener">Preview ↗</a>
            <button class="b b-line" id="ep-remake">Remake PDF &amp; page pictures</button>
            <button class="b b-line" id="ep-rebuild">Rebuild from scratch</button></div></div>
        ${st.pages.map((p, pi) => `<div class="card" style="padding:0"><button type="button" class="ml-row" data-a="toggle" data-pi="${pi}" style="border:0;border-radius:inherit"><span><b>Page ${pi + 1}</b> · ${esc(p.name)}</span><span class="muted">${esc(String((p.items || []).length))} stories ${st.open === pi ? "▲" : "▼"}</span></button>
          ${st.open === pi ? `<div style="padding:0 16px 16px"><div class="fld"><label for="ep-nm">Page name</label><input class="inp" id="ep-nm" maxlength="60" value="${esc(p.name)}"></div>
            <div class="acts" style="display:flex;gap:8px;margin-bottom:10px"><button class="b b-line b-sm" data-a="pup" data-pi="${pi}" ${pi === 0 ? "disabled" : ""}>Move page earlier</button><button class="b b-line b-sm" data-a="pdown" data-pi="${pi}" ${pi === st.pages.length - 1 ? "disabled" : ""}>Move page later</button></div>
            <div class="ml-rows">${(p.items || []).map((it, ii) => storyRow(it, pi, ii, p.items.length)).join("") || `<p class="muted">No stories on this page.</p>`}</div>
            <div class="fld" style="margin-top:14px"><label for="ep-q">Add a story (type part of its Bangla title)</label><input class="inp" id="ep-q" maxlength="60" placeholder="e.g. ফান্ডিং"></div><div id="ep-hits" class="ml-rows"></div></div>` : ""}</div>`).join("")}
        <div class="card"><h2 style="margin-top:0">Editorial (optional, shown on the last page)</h2>
          <p class="hint muted">Leave the title or text empty to show no editorial. Plain text only; a blank line starts a new paragraph.</p>
          <div class="fld"><label for="ep-et">Title</label><input class="inp" id="ep-et" maxlength="200" value="${esc(st.editorial.title)}"></div>
          <div class="fld"><label for="ep-eb">Text</label><textarea class="txt" id="ep-eb" rows="8" maxlength="4000">${esc(st.editorial.body)}</textarea></div>
          <div class="fld"><label for="ep-ea">Written by</label><input class="inp" id="ep-ea" maxlength="80" value="${esc(st.editorial.author)}"></div></div>`;
    }
    const grab = () => {   // copy what is typed in the fields into the state
      const g = (s) => $(s, view);
      const nm = g("#ep-nm"); if (nm && st.pages[st.open]) st.pages[st.open].name = nm.value.trim().slice(0, 60) || st.pages[st.open].name;
      const t = g("#ep-et"), b = g("#ep-eb"), a = g("#ep-ea"), h = g("#ep-hold");
      if (st.edit && st.pages[st.edit.pi] && st.pages[st.edit.pi].items[st.edit.ii]) {
        const it = st.pages[st.edit.pi].items[st.edit.ii], ft = g("#ep-ft"), fx = g("#ep-fx"), fsr = g("#ep-fs"), fi = g("#ep-fi"), fm = g("#ep-fsum");
        if (ft) { const v = ft.value.trim().slice(0, 220); if (v) it.t = v; }
        if (fx) it.x = fx.value.trim().slice(0, 420);
        if (fsr) it.s = fsr.value.trim().slice(0, 60) || "VOSB";
        if (fi) { const v = fi.value.trim(); if (!v) delete it.img; else if (/^https:\/\/[^\s"<>]{3,590}$/.test(v)) it.img = v; }
        if (fm && !fm.disabled) st.sum = fm.value;
      }
      if (t) st.editorial.title = t.value; if (b) st.editorial.body = b.value; if (a) st.editorial.author = a.value; if (h) st.hold = h.checked;
    };
    const payload = () => { grab(); return { p_id: id, p_pages: st.pages.map((p, i) => ({ n: i + 1, name: p.name, items: p.items || [] })), p_editorial: st.editorial.title.trim() && st.editorial.body.trim() ? st.editorial : null, p_hold: st.hold }; };
    const save = async () => { await rpc("admin_epaper_save", payload()); st.dirty = false; };

    draw();
    view.oninput = (e) => {
      if (e.target.id === "ep-q") { clearTimeout(view._t); const q = e.target.value; view._t = setTimeout(() => search(q), 300); return; }
      if (e.target.id === "ep-fsum") { st.sum = e.target.value; return; }
      mark();
    };
    view.onchange = (e) => {
      const el = e.target;
      if (el.id === "ep-hold") { grab(); mark(); return; }
      if (el.dataset && el.dataset.a === "move" && el.value !== "") {
        grab(); const pi = +el.dataset.pi, ii = +el.dataset.ii, to = +el.value;
        st.edit = null; const [it] = st.pages[pi].items.splice(ii, 1); st.pages[to].items = (st.pages[to].items || []).concat([it]); mark(); draw();
      }
    };
    async function search(q) {
      const box = $("#ep-hits", view); if (!box) return;
      if (q.trim().length < 2) { box.innerHTML = ""; return; }
      try {
        const hits = await rpc("admin_epaper_search", { p_q: q });
        view._hits = hits || [];
        box.innerHTML = view._hits.length ? view._hits.map((h, i) => `<div class="ml-row"><span style="flex:1;min-width:0"><b>${esc(h.t)}</b><br><span class="muted">${esc(h.s || "")}</span></span><button class="b b-line b-sm" data-a="add" data-i="${i}">Add</button></div>`).join("") : `<p class="muted">No matching stories.</p>`;
      } catch (e) { box.innerHTML = `<div class="msg err">${esc(errMsg(e))}</div>`; }
    }
    view.onclick = async (e) => {
      const b = e.target.closest("button[data-a],#ep-save,#ep-live,#ep-unlive,#ep-rebuild,#ep-remake"); if (!b) return;
      const a = b.dataset.a, pi = +b.dataset.pi, ii = +b.dataset.ii;
      if (b.id === "ep-save") return busy(b, async () => { await save(); toast("Saved ✓", "ok"); draw(); });
      if (b.id === "ep-live") return busy(b, async () => { await save(); await rpc("admin_epaper_live", { p_id: id }); toast("Issue is live ✓", "ok"); viewEdit(view, id); });
      if (b.id === "ep-unlive") { if (!(await modal({ title: "Take down this issue?", body: "It will disappear from the public e-paper and stay as a draft on hold.", ok: "Take down", danger: true }))) return; return busy(b, async () => { await rpc("admin_epaper_unlive", { p_id: id }); toast("Taken down", "ok"); viewEdit(view, id); }); }
      if (b.id === "ep-remake") return busy(b, async () => { await rpc("admin_epaper_files_remake", { p_id: id }); toast("Done — the PDF and page pictures will be remade within about 20 minutes", "ok"); });
      if (b.id === "ep-rebuild") { if (!(await modal({ title: "Rebuild from scratch?", body: "Your changes to this issue will be replaced by a fresh automatic pick (it goes on hold). Only do this if you want to start again.", ok: "Rebuild", danger: true }))) return; return busy(b, async () => { await rpc("admin_epaper_build", { p_date: st.ed.date, p_force: true }); toast("Rebuilt ✓", "ok"); const o = await rpc("admin_epaper_overview"); const r = ((o && o.rows) || []).find((x) => x.d === st.ed.date); if (r) location.hash = "#/epaper/" + r.id; viewEdit(view, r ? r.id : id); }); }
      grab();
      if (a === "toggle") { st.edit = null; st.open = st.open === pi ? -1 : pi; return draw(); }
      if (a === "up" || a === "down") { st.edit = null; const arr = st.pages[pi].items, j = a === "up" ? ii - 1 : ii + 1; [arr[ii], arr[j]] = [arr[j], arr[ii]]; mark(); return draw(); }
      if (a === "del") { st.edit = null; st.pages[pi].items.splice(ii, 1); mark(); return draw(); }
      if (a === "edit") {
        if (st.edit && st.edit.pi === pi && st.edit.ii === ii) { st.edit = null; return draw(); }
        st.edit = { pi, ii }; st.sum = null; draw();
        const it = st.pages[pi].items[ii];
        if (it && it.id) { try { const r = await rpc("admin_epaper_summary_get", { p_post: it.id }); if (st.edit && st.edit.pi === pi && st.edit.ii === ii) { st.sum = (r && r.summary) || ""; draw(); } } catch (e) { toast(errMsg(e), "err"); st.sum = ""; draw(); } }
        return;
      }
      if (a === "editdone") { st.edit = null; return draw(); }
      if (a === "sumsave") {
        const it = st.edit && st.pages[st.edit.pi].items[st.edit.ii]; if (!it || !it.id) return;
        const txt = (st.sum || "").trim();
        if (!txt && !(await modal({ title: "Remove the printed summary?", body: "The page will print the article text (cut at sentences) instead.", ok: "Remove", danger: true }))) return;
        return busy(b, async () => { await rpc("admin_epaper_summary_set", { p_post: it.id, p_text: txt }); toast(txt ? "Summary saved ✓ (files will be remade)" : "Summary removed ✓", "ok"); });
      }
      if (a === "pup" || a === "pdown") { st.edit = null; const j = a === "pup" ? pi - 1 : pi + 1; [st.pages[pi], st.pages[j]] = [st.pages[j], st.pages[pi]]; st.open = j; mark(); return draw(); }
      if (a === "add") {
        const hit = (view._hits || [])[+b.dataset.i]; if (!hit) return;
        if (st.pages.some((p) => (p.items || []).some((x) => x.id === hit.id))) return toast("That story is already in this issue", "err");
        if ((st.pages[st.open].items || []).length >= 30) return toast("A page can hold at most 30 stories", "err");
        st.pages[st.open].items = (st.pages[st.open].items || []).concat([hit]); mark(); return draw();
      }
    };
  }

  async function render(h, view) {
    const p = h.split("/").filter(Boolean);
    if (p.length === 1) return viewList(view);
    if (isUuid(p[1])) return viewEdit(view, p[1]);
    location.hash = "#/epaper";
  }
  return { handles, render };
};
