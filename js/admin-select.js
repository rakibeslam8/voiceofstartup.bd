/* Voice of Startup Bangladesh — admin: nicer pop-up list for a <select>.
 *
 * The browser's own list (very plain on iPad / phone) is replaced by a styled pop-up: one row per option with the
 * emoji, the English name and the Bangla name, a tick on the chosen one, and a bottom sheet on small screens.
 * The real <select> stays in the page (hidden), so saving, reading `.value` and `onchange` work exactly as before,
 * and setting `select.value = "x"` from code also updates what is shown.
 *
 *     window.VOSB_ENH_SELECT(document.getElementById("f-cat"));
 *
 * All texts are put in with textContent (never innerHTML). */
(function () {
  "use strict";
  var valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

  function parts(text) {            // "🏆 Funding & Competitions — ফান্ডিং ও প্রতিযোগিতা"  ->  icon, main, second
    var t = String(text || "").trim(), icon = "", rest = t;
    var m = t.match(/^(\S+)\s+([\s\S]+)$/);
    if (m && !/^[A-Za-z0-9ঀ-৿]/.test(m[1])) { icon = m[1]; rest = m[2]; }
    var bits = rest.split(/\s+—\s+/);
    return { icon: icon, main: bits[0] || rest, second: bits.length > 1 ? bits.slice(1).join(" — ") : "" };
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function enhance(sel) {
    if (!sel || sel.dataset.enh === "1" || !sel.parentNode) return;
    sel.dataset.enh = "1";
    var wrap = el("div", "dd");
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    sel.classList.add("dd-native");
    sel.tabIndex = -1;
    sel.setAttribute("aria-hidden", "true");

    var btn = el("button", "dd-btn");
    btn.type = "button";
    btn.setAttribute("aria-haspopup", "listbox");
    btn.setAttribute("aria-expanded", "false");
    if (sel.id) btn.id = sel.id + "-dd";
    var bd = el("div", "dd-backdrop"); bd.hidden = true;
    var pop = el("div", "dd-pop"); pop.setAttribute("role", "listbox"); pop.hidden = true;
    if (sel.id) pop.setAttribute("aria-labelledby", btn.id);
    wrap.appendChild(btn); wrap.appendChild(bd); wrap.appendChild(pop);
    // a <label for="id"> should focus the visible button
    if (sel.id) { var lb = document.querySelector('label[for="' + sel.id + '"]'); if (lb) lb.addEventListener("click", function (e) { e.preventDefault(); btn.focus(); }); }

    var rows = [];
    function build() {
      pop.textContent = ""; rows = [];
      Array.prototype.forEach.call(sel.options, function (o) {
        var p = parts(o.textContent);
        var r = el("button", "dd-o"); r.type = "button"; r.setAttribute("role", "option"); r.dataset.v = o.value;
        if (p.icon) r.appendChild(el("span", "dd-ic", p.icon));
        var tx = el("span", "dd-t"); tx.appendChild(el("b", "", p.main)); if (p.second) tx.appendChild(el("small", "", p.second));
        r.appendChild(tx); r.appendChild(el("span", "dd-ck", "✓"));
        pop.appendChild(r); rows.push(r);
      });
    }
    function refresh() {
      var o = sel.options[sel.selectedIndex], p = parts(o ? o.textContent : "");
      btn.textContent = "";
      if (p.icon) btn.appendChild(el("span", "dd-ic", p.icon));
      var tx = el("span", "dd-t"); tx.appendChild(el("b", "", p.main || "—")); if (p.second) tx.appendChild(el("small", "", p.second));
      btn.appendChild(tx);
      var chev = el("span", "dd-chev", "▾"); chev.setAttribute("aria-hidden", "true"); btn.appendChild(chev);
      rows.forEach(function (r) { var on = r.dataset.v === sel.value; r.classList.toggle("on", on); r.setAttribute("aria-selected", on ? "true" : "false"); });
    }
    // open downwards when there is room, upwards when the space below is too small (not on phones: there it is a bottom sheet)
    function place() {
      pop.classList.remove("up"); pop.style.maxHeight = "";
      if (window.matchMedia("(max-width: 760px)").matches) return;
      var r = btn.getBoundingClientRect(), bar = document.querySelector(".topbar"), top = bar ? Math.max(0, bar.getBoundingClientRect().bottom) : 0;
      var below = window.innerHeight - r.bottom - 8 - 12, above = r.top - top - 8 - 12;
      var need = Math.min(pop.scrollHeight + 2, 420), up = need > below && above > below;
      pop.classList.toggle("up", up);
      pop.style.maxHeight = Math.max(160, Math.min(420, up ? above : below)) + "px";
    }
    function open(v) {
      pop.hidden = !v; bd.hidden = !v;
      if (v) place();
      btn.setAttribute("aria-expanded", v ? "true" : "false");
      document.body.classList.toggle("dd-open", v);
      if (v) { var cur = pop.querySelector(".dd-o.on") || rows[0]; if (cur) { try { cur.scrollIntoView({ block: "nearest" }); cur.focus({ preventScroll: true }); } catch (e) {} } }
    }
    function choose(v) {
      valueDesc.set.call(sel, v);
      refresh(); open(false); btn.focus({ preventScroll: true });
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // setting select.value from code (auto-picked topic, loading an article) updates the shown choice
    Object.defineProperty(sel, "value", { configurable: true, get: function () { return valueDesc.get.call(this); }, set: function (v) { valueDesc.set.call(this, v); refresh(); } });

    btn.addEventListener("click", function () { open(pop.hidden); });
    bd.addEventListener("click", function () { open(false); });
    pop.addEventListener("click", function (e) { var r = e.target.closest(".dd-o"); if (r) choose(r.dataset.v); });
    wrap.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !pop.hidden) { e.stopPropagation(); open(false); btn.focus({ preventScroll: true }); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      if (pop.hidden) { open(true); return; }
      var i = rows.indexOf(document.activeElement), n = rows.length;
      i = e.key === "ArrowDown" ? (i + 1) % n : (i - 1 + n) % n;
      rows[i].focus({ preventScroll: false });
    });
    document.addEventListener("click", function (e) { if (!pop.hidden && !wrap.contains(e.target)) open(false); });
    window.addEventListener("resize", function () { if (!pop.hidden) place(); });
    build(); refresh();
  }
  window.VOSB_ENH_SELECT = enhance;
})();
