/* Voice of Startup Bangladesh — ই-পেপার page maker.
   Turns one issue (pages with stories) and the stories' text into real newspaper pages: a 6-column page, headline + picture + justified text in columns,
   every page filled down to the bottom. A story is never cut in the middle of a sentence: it ends at a whole sentence and the leftover height is spread
   over the lines (vertical justification). The biggest story of each page (two on the front page) carries on at the top of the next page
   ("এরপর ২ এর পাতায়" … "প্রথম পাতার পর"); other long stories end with a pointer to the full story on the website. It measures real text in a hidden box, so it fits whatever font the visitor's device ends up using.
   Nothing here talks to the network. All text is escaped before it is put into the page. */
(function () {
  "use strict";

  /* lines that are not news text: related-link lines, photo credits, "read more" */
  const BOILER = /^(আরও পড়ুন|আরো পড়ুন|আরও দেখুন|বিজ্ঞাপন|ছবি\s*:|ছবি:|সূত্র\s*:|ফাইল ছবি|Read more|Also read|Advertisement|Photo\s*:|Source\s*:)/i;
  /* English sentences: split after . ? ! when a capital letter / digit / quote follows, but not after "Mr.", "Tk.", "U.S.", initials … */
  const ABBR = /^(mr|mrs|ms|dr|prof|sr|jr|st|vs|inc|ltd|co|corp|no|nos|md|mt|etc|tk|rs|fig|approx|dept|est|gov|sen|rep|gen|col|lt|capt|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|u\.s|u\.k|u\.n|a\.m|p\.m|e\.g|i\.e)$/i;
  function splitEn(t) {
    const w = t.split(/\s+/), out = []; let cur = [];
    for (let i = 0; i < w.length; i++) {
      cur.push(w[i]);
      const nx = w[i + 1]; if (!nx) break;
      const m = /^(.*?)([.?!]+)(["”’')\]]*)$/.exec(w[i]); if (!m) continue;
      const core = m[1].replace(/^[("“‘'\[]+/, "");
      if (m[2] === "." && (ABBR.test(core) || /(^|\.)[A-Za-z]$/.test(core))) continue;
      if (!/^["“‘'(\[]?[A-Z0-9]/.test(nx)) continue;
      out.push(cur.join(" ")); cur = [];
    }
    if (cur.length) out.push(cur.join(" "));
    return out;
  }
  /* ---- text: markdown article -> sentences (units) ---- */
  function parse(md, fallback, X) {
    const esc = X.esc;
    const raw = String(md || "").replace(/\r/g, "").trim();
    const chunks = raw ? raw.split(/\n{2,}/).flatMap((c) => (/^\s*[-*•]\s/m.test(c) ? c.split(/\n(?=\s*[-*•]\s)/) : [c])) : [];   // every list item is a line of its own
    const paras = [];
    for (let c of chunks) {
      c = c.trim(); if (!c) continue;
      if (/^!\[/.test(c) || /^[-*_]{3,}$/.test(c)) continue;
      let head = false, m;
      if ((m = /^#{1,4}\s+(.+)$/.exec(c))) { head = true; c = m[1]; }
      else if ((m = /^\*\*([^*]+?)\*\*:?\s*$/.exec(c))) { head = true; c = m[1]; }
      c = c.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^>\s?/gm, "").replace(/^\s*[-*•]\s+/gm, "").replace(/`/g, "");
      c = c.replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
      if (!c) continue;
      if (!head && BOILER.test(c)) continue;
      paras.push({ h: head, t: head ? c.replace(/\*/g, "") : c });
    }
    if (!paras.length && fallback) paras.push({ h: false, t: String(fallback).replace(/\s+/g, " ").trim() });
    const units = [];
    paras.forEach((p, pi) => {
      if (p.h) { units.push({ pi, h: true, html: esc(p.t), n: p.t.length }); return; }
      const sents = X.en ? splitEn(p.t) : p.t.match(/[^।?!]+[।?!]*["”’']?\s*/g) || [p.t];
      sents.forEach((s) => {
        const t = s.trim(); if (!t) return;
        let html = esc(t);
        if ((t.match(/\*\*/g) || []).length % 2) html = html.replace(/\*\*/g, "");
        html = html.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*/g, "");
        if (t.length < 14 && !/[।.?!]$/.test(t)) return;
        if (BOILER.test(t)) return;
        units.push({ pi, h: false, html, n: t.length, open: /[:：—–,;]\s*["”’']?$/.test(t) });
      });
    });
    return units;
  }
  /* the same text as whole paragraphs (for the full-story view) */
  function paras(md, fallback, X) {
    const out = []; let last = -1;
    parse(md, fallback, X).forEach((u) => {
      if (u.h) { out.push({ h: true, html: u.html, pi: u.pi }); last = -1; return; }
      if (u.pi !== last || !out.length || out[out.length - 1].h) out.push({ h: false, html: u.html, pi: u.pi });
      else out[out.length - 1].html += " " + u.html;
      last = u.pi;
    });
    return out;
  }
  let X = null;
  function render(units, byline, o) {
    o = o || {};
    let out = "", cur = -1, open = false, first = true;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.fig) { if (open) { out += "</p>"; open = false; } if (o.img || u.col) { const lk = figLook(u.src, u.fr, o.meas); out += `<figure class="ep-fig ${u.col ? "colp" : "mid"}${lk.c}" style="aspect-ratio:${u.fr};--fr:${u.fr}${X.esc(lk.st)}">${o.meas ? "" : `<img src="${X.esc(u.src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`}</figure>`; } cur = -1; continue; }
      if (u.pq) { if (open) { out += "</p>"; open = false; } out += `<div class="ep-pq">${u.html}</div>`; cur = -1; continue; }
      if (u.h) { if (open) { out += "</p>"; open = false; } out += `<h4>${u.html}</h4>`; cur = -1; continue; }
      if (!open || u.pi !== cur) {
        if (open) out += "</p>";
        out += `<p${u.mid || first ? ' class="c"' : ""}>`;
        if (u.mid && first && o.cont) out += "… ";
        if (first && byline) out += `<b class="by">${byline}</b> `;
        open = true; cur = u.pi; first = false;
      } else out += " ";
      out += u.html;
    }
    if (open) out += "</p>";
    return out;
  }
  /* first k whole units, then w words of the next one */
  function cut(units, k, w) {
    const shown = units.slice(0, k); let rest = units.slice(k);
    if (w > 0 && rest.length && !rest[0].h && !rest[0].pq && !rest[0].fig) {
      const u = rest[0], parts = u.html.split(" ");
      if (w < parts.length) {
        let h = parts.slice(0, w).join(" "), t = parts.slice(w).join(" ");
        if ((h.match(/<b>/g) || []).length > (h.match(/<\/b>/g) || []).length) { h += "</b>"; t = "<b>" + t; }
        shown.push({ pi: u.pi, h: false, html: h, n: h.length, mid: u.mid });
        rest = [{ pi: u.pi, h: false, html: t, n: t.length, mid: true }].concat(rest.slice(1));
      }
    }
    return { shown, rest };
  }
  const upto = (units, chars) => { let n = 0, k = 0; while (k < units.length && n < chars) { n += units[k].n; k++; } while (k > 0 && units[k - 1].h) k--; return k; };

  /* ---- rows: first [4+2], then three or two stories across, one alone at the end ---- */
  function planRows(n) {
    const rows = []; let rem = n;
    if (rem >= 2) { rows.push([4, 2]); rem -= 2; } else if (rem === 1) { rows.push([6]); rem = 0; }
    while (rem > 0) {
      if (rem === 1) { rows.push([6]); rem = 0; }
      else if (rem === 2 || rem === 4) { rows.push([3, 3]); rem -= 2; }
      else { rows.push([2, 2, 2]); rem -= 3; }
    }
    return rows;
  }
  const ORD = ["প্রথম পাতার", "২য় পাতার", "৩য় পাতার", "৪র্থ পাতার", "৫ম পাতার", "৬ষ্ঠ পাতার", "৭ম পাতার", "৮ম পাতার", "৯ম পাতার", "১০ম পাতার"];
  const MH = { 6: 180, 4: 175, 3: 112, 2: 92 };
  /* a picture fills its box: nearly the same proportions = cropped a little (no bars at the sides); very different = shown whole over a blurred copy of itself */
  function figLook(url, fr, meas) {
    const dm = X.dims && X.dims[url], f = parseFloat(fr);
    if (!(dm && dm.w && dm.h && f > 0)) return { c: "", st: "" };
    const nat = dm.w / dm.h, r = f / nat;
    if (r >= 0.55) return { c: " cv", st: "" };   // box as wide or wider than the picture: crop top/bottom a little more rather than show blurred side bars
    if (r > 0.97 && r < 1.03) return { c: "", st: "" };
    return { c: " bl", st: meas ? "" : `;--bg:url('${url}')` };
  }

  function create(X0, stage) {
    X = X0;
    const { esc, safeImg, KICK, DESK, srcName, bn } = X;

    // text size of the page: one scale for every block, with whole-pixel line heights
    const BASEFS = X.en ? 10.4 : 11.2, SAFE = 8;
    let curFs = BASEFS, curLh = 17;
    function setScale(k) {
      curFs = Math.round(BASEFS * k * 20) / 20; curLh = Math.round(curFs * (X.en ? 1.44 : 1.5));
      wrap.style.setProperty("--fs", curFs + "px"); wrap.style.setProperty("--lh", curLh + "px");
    }

    function blockHtml(s, cr, o) {
      o = o || {};
      const shown = cr ? cr.shown : [];
      const left = cr ? cr.rest.length > 0 || !!s.trunc : false;
      const by = s.cont || s.editorial ? "" : esc(X.loc(DESK[s.it.cat] || "ভিওএসবি ডেস্ক:"));
      let body = shown.length ? render(shown, by, { img: s.img, meas: o.measure, cont: s.cont }) : "";
      let marker = "";
      if (shown.length && cr.rest[0] && cr.rest[0].mid) body = body.replace(/<\/p>$/, " …</p>");   // only the rare very long opening sentence is cut at a word
      if (shown.length && left) {
        if (s.jump && !s.cont) marker = `<div class="ep-jump" role="button" tabindex="0" data-act="jump" data-to="${s.jump - 1}" data-pi="${s.pi}" data-ii="${s.ii}">${X.en ? "Continued on page " + esc(bn(s.jump)) : "এরপর " + esc(bn(s.jump)) + " এর পাতায়"}</div>`;
      }
      const cover = s.img && !s.mid ? safeImg(s.it.img) : "";
      const kick = s.cont ? `<div class="ep-kk">${X.en ? "Continued from page " + esc(bn(s.from + 1)) : esc(ORD[s.from] || bn(s.from + 1) + " পাতার") + " পর"}</div>` : s.editorial ? `<div class="ep-kk">${X.loc("সম্পাদকীয়")}</div>` : `<div class="ep-kk">${esc(X.loc(KICK[s.it.cat] || "খবর"))} · ${X.loc("ভিওএসবি")}</div>`;
      const lk = cover ? figLook(cover, s.fr, o.measure) : null;
      const fig = cover ? `<figure class="ep-fig${lk.c}" style="aspect-ratio:${s.fr}${esc(lk.st)}">${o.measure ? "" : `<img src="${esc(cover)}" alt="" loading="${o.eager ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer">`}</figure>` : "";
      const head = `<div class="ep-kh">${kick}<h3 class="${s.hcls}">${esc(s.it.t)}</h3>${s.sf ? `<div class="ep-sf">${s.sf}</div>` : ""}</div>`;
      const top = !fig ? head : s.sideBy ? `<div class="ep-top${s.flip ? " rt" : ""}">${fig}${head}</div>` : s.pf ? fig + head : head + fig;
      const attrs = s.ii != null ? ` data-pi="${s.pi}" data-ii="${s.ii}" tabindex="0" role="button" aria-label="${esc(s.it.t)}"` : "";
      const cls = `ep-bk ${s.cls || ""}`;
      return `<article class="${cls}"${attrs} style="grid-column:span ${s.span}">${top}${shown.length ? `<div class="ep-tx${s.bal ? " bal" : ""}${s.fz ? " big" : ""}" style="column-count:${s.cc || s.span};--cc:${s.cc || s.span}${s.ws != null ? `;word-spacing:${s.ws}em;letter-spacing:${s.ls || 0}em` : ""}${s.lh || s.fz ? (s.editorial ? "" : `;--tl:${Math.round(Math.round(curLh * (s.fz || 1)) * (1 + (s.lh || 0)))}px`) : ""}${s.fz || s.fn ? `;font-size:${(curFs * (s.fz || 1) * (s.fn || 1)).toFixed(2)}px` : ""}${s.lh || s.fz ? `;line-height:${s.editorial ? ((1.6 * (1 + (s.lh || 0))).toFixed(3)) : Math.round(Math.round(curLh * (s.fz || 1)) * (1 + (s.lh || 0))) + "px"}` : ""}">${body}${marker}</div>` : ""}</article>`;
    }

    // a hidden row to measure blocks in (same CSS as the real rows)
    const wrap = document.createElement("div");
    wrap.className = "ep-pg ep-mwrap"; if (X.en) wrap.setAttribute("lang", "en");
    const mrow = document.createElement("div");
    mrow.className = "ep-row";
    wrap.appendChild(mrow); stage.appendChild(wrap);
    function put(s, R, cr) {
      mrow.style.height = R == null ? "auto" : R + "px";
      mrow.classList.toggle("nat", R == null);
      mrow.innerHTML = blockHtml(s, cr, { measure: true });
      return mrow.firstElementChild;
    }
    const natural = (s, cr) => put(s, null, cr).offsetHeight;
    function fits0(s, R, cr) {
      const el = put(s, R, cr), tx = el.querySelector(".ep-tx");
      if (el.scrollHeight > el.clientHeight + 1) return false;
      if (tx && tx.scrollWidth > tx.clientWidth + 1) return false;
      return true;
    }
    /* the most text that fits a block of height R: whole sentences only, then the spare height is spread over the lines */
    const LH_MAX = 0.08;   // at most +10 % line height (more looks airy)
    function fit(s, R0) {
      const R = R0 - SAFE, n = s.units.length;
      const fits = (cr_) => fits0(s, R, cr_);
      s.lh = 0; s.fz = 0;
      if (!fits(cut(s.units, 0, 0))) { if (s.img) { s.img = false; return fit(s, R0); } return { k: 0, w: 0 }; }
      let lo = 0, hi = n, k = 0;
      if (fits(cut(s.units, n, 0))) k = n;   // the usual case: the whole text fits
      else while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(cut(s.units, mid, 0))) { k = mid; lo = mid + 1; } else hi = mid - 1; }
      // a summary must not end on a sub-head or on a sentence that announces something ("… বলেন:")
      while (k > 0 && (s.units[k - 1].h || (k < n && s.units[k - 1].open))) k--;
      // not even the first sentence fits beside the picture: the words matter more than the picture
      if (k === 0 && s.img) { s.img = false; return fit(s, R0); }
      let w = 0;
      // a story that carries on to the next page runs down to the very bottom of its box, like a printed paper: the last line is cut at a word and the next page goes on from there
      if (s.jump && k > 0 && k < n && !s.units[k].h && !s.units[k].pq && !s.units[k].fig) {
        const words = s.units[k].html.split(" ").length; lo = 1; hi = words - 3; let bw = 0;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(cut(s.units, k, mid))) { bw = mid; lo = mid + 1; } else hi = mid - 1; }
        if (bw >= 3) w = bw;
      }
      if (k === 0 && n && !s.units[0].h) {   // last resort: a long opening sentence that fills the whole block — show its first words rather than nothing
        const words = s.units[0].html.split(" ").length; lo = 1; hi = words - 1;
        while (lo <= hi) { const mid = (lo + hi) >> 1; if (fits(cut(s.units, 0, mid))) { w = mid; lo = mid + 1; } else hi = mid - 1; }
      }
      // spread what is left over the lines so the column runs down to the bottom of the row (whole-pixel line heights: only a few steps to try)
      if (k > 0 || w > 0) {
        const cr = cut(s.units, k, w);
        // a short story in a tall box: set it a little bigger (whole story only, never more than +18 %) before the lines are spread
        s.fz = 0;
        if (k === n && !s.editorial) {
          let zl = 1, zh = 1.16, bz = 1; const tryz = (z) => { s.fz = z; return fits(cr) && fits0(s, R0, cr); };
          for (let i = 0; i < 5; i++) { const zm = (zl + zh) / 2; if (tryz(zm)) { bz = zm; zl = zm; } else zh = zm; }
          s.fz = bz > 1.015 ? Math.round(bz * 1000) / 1000 : 0;
        }
        const baseLh = Math.round(curLh * (s.fz || 1)), maxPx = Math.round(baseLh * (1 + LH_MAX));
        lo = baseLh + 1; hi = maxPx; let best = baseLh;
        while (lo <= hi) { const mid = (lo + hi) >> 1; s.lh = (mid - 0.4) / baseLh - 1; if (fits(cr)) { best = mid; lo = mid + 1; } else hi = mid - 1; }
        s.lh = best > baseLh ? (best - 0.4) / baseLh - 1 : 0;
        // the printed box is a little taller than the safe one: it must fit there too (breaks that must stay together can lay out differently)
        while (s.lh > 0 && !fits0(s, R0, cr)) { best--; s.lh = best > baseLh ? (best - 0.4) / baseLh - 1 : 0; }
      }
      return { k, w };
    }

    /* all the columns of a story should end on the same line, like a printed page: when the last column comes out shorter, nudge the word spacing by a hair
       (the lines wrap a little differently) and keep the first setting that makes the columns equal and still fits */
    const WS_TRY = [[-0.085, 0, 1], [-0.035, 0, 1], [-0.06, 0.01, 1], [-0.06, -0.01, 1], [-0.105, 0, 1], [-0.01, 0, 1], [-0.085, 0.015, 1], [-0.035, -0.015, 1], [0.01, 0, 1], [-0.06, 0.02, 1], [-0.06, -0.02, 1], [-0.12, 0.01, 1],
      /* then the type itself gets a hair smaller or bigger (1.5-4.5 %), which changes the number of lines */
      [-0.06, 0, 0.985], [-0.06, 0, 1.015], [-0.06, 0, 0.97], [-0.06, 0, 1.03], [-0.085, 0, 0.955], [-0.035, 0, 1.045], [-0.1, 0, 0.94], [0, 0, 1.06]];   // [word spacing em, letter spacing em, type size factor]
    function colSpread(tx) {
      const cc = parseInt(getComputedStyle(tx).columnCount, 10) || 1; if (cc < 2) return 0;
      const r = tx.getBoundingClientRect(), colw = r.width / cc, bots = new Array(cc).fill(0);
      const wk = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT); let n;
      while ((n = wk.nextNode())) {
        if (!n.nodeValue.trim()) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) { if (q.height < 3) continue; const c = Math.min(cc - 1, Math.max(0, Math.floor((q.left + q.width / 2 - r.left) / colw))); if (q.bottom > bots[c]) bots[c] = q.bottom; }
      }
      const used = bots.filter((b) => b > 0); return used.length < 2 ? 0 : Math.max(...used) - Math.min(...used);
    }
    function evenCols(s, R, cr) {
      if ((s.jump && cr.rest.length) || s.editorial || (s.cc || s.span) < 2) return;
      s.ws = null; s.ls = null; s.fn = 0;
      const tx0 = put(s, R, cr).querySelector(".ep-tx"); if (!tx0) return;
      const lh = parseFloat(getComputedStyle(tx0).lineHeight) || curLh, tol = lh * 0.5;
      let best = colSpread(tx0);
      const cu = s.cimg ? s.units.find((u) => u.col) : null, fr0 = cu ? parseFloat(cu.fr) : 0;
      if (best < tol || best > lh * (cu ? 12 : 6.5)) return;   // already level, or the gap is a matter of layout (very short text), not of a line or two
      let bw = null, bf = fr0;
      const FRS = cu ? [1.09, 1.18, 1.3, 1.45, 0.92, 0.85, 0.78] : [];   // a picture in a text column: a line more or less of picture moves the end of the text columns
      let cands = [...FRS.map((m) => [null, null, 1, m]), ...WS_TRY.map((w) => [w[0], w[1], w[2], 1])];
      // the daily file job (X.deep) has time: it also tries a fine grid of word spacing x letter spacing x type size, so more blocks end level
      if (X.deep) {
        const grid = []; for (const f of [1, 0.985, 1.015, 0.97, 1.03, 0.955, 1.045, 0.94, 1.06]) for (const w of [-0.06, -0.085, -0.035, -0.11, -0.01, 0.02]) for (const l of [0, 0.012, -0.012, 0.024]) grid.push([w, l, f, 1]);
        cands = cands.concat(grid);
      }
      for (const w of cands) {
        s.ws = w[0]; s.ls = w[1]; s.fn = w[2] === 1 ? 0 : w[2]; if (cu) cu.fr = String(Math.round(fr0 * w[3] * 1000) / 1000);
        if (!fits0(s, R, cr)) continue;
        const sp = colSpread(mrow.querySelector(".ep-tx"));
        if (sp < tol) return;
        if (sp < best) { best = sp; bw = w; }
      }
      if (bw) { s.ws = bw[0]; s.ls = bw[1]; s.fn = bw[2] === 1 ? 0 : bw[2]; if (cu) cu.fr = String(Math.round(fr0 * bw[3] * 1000) / 1000); }
      else { s.ws = null; s.ls = null; s.fn = 0; if (cu) cu.fr = String(fr0); }
    }

    const TINTS = ["t1", "t2", "t3", "t4"];
    function spec(it, pi, ii, span, rank, bodies, side) {
      // below the lead stories the page prints the hand-written summary (written each morning); no summary yet = the article text, cut at sentences
      const sm = X.sums && X.sums[it.id], useSum = !!sm && !side && rank >= (pi === 0 ? 2 : 1);
      const units = parse(useSum ? sm : bodies[it.id], it.x, X);
      while (units.length && units[0].h) units.shift();
      const lead = rank === 0, wide = span >= 6;
      const url = safeImg(it.img), dm = url ? X.dims[url] : undefined;
      const hasImg = !!url && dm !== null;   // every story that has a picture shows it (whole, never cropped); the page squeezes the size to the space it has
      // look of this story: the page keeps its rhythm (plain, centred, boxed, picture beside the headline, pull-quote)
      const v = lead ? -1 : (pi * 3 + rank) % 5;
      let cls = lead && pi === 0 ? "lead " : lead ? "lead2 v-c " : "", hcls = lead ? (pi === 0 ? "h-xl" : "h-xl2") : wide ? "h-w" : span >= 3 || side ? "h-l" : "h-m";
      let sideBy = false, pf = false, pq = false, sf = "";
      if (lead && span >= 4 && units.length > 2 && units[0].n <= 170 && !units[0].open) sf = units.shift().html;
      if (!lead && !side) {
        if (v === 1) { cls += "v-c "; pf = true; }
        else if (v === 2 && span >= 2) cls += "v-bx " + TINTS[(pi + rank) % 4] + " ";
        else if (v === 3 && span >= 3 && hasImg) { sideBy = true; }
        else if (v === 4 && span >= 2) { pq = !hasImg; cls += "v-c "; }
        if (wide && hasImg && units.length < 6) sideBy = true;
      }
      if (span >= 3 && !lead && !sideBy && !hasImg && units.length >= 6) pq = true;
      // picture set inside the text columns (the text runs across the page above it and carries on below it)
      let mid = false;
      if (!lead && !side && !sideBy && !pf && hasImg && span >= 3 && units.length >= 6 && (wide || v === 0 || v === 3 || v === 2) && false) { mid = true; }   // (the band inside the text is off: the top picture and the small column picture share the space better)
      if (side) cls += "box ";
      if (pq) {   // a highlighted line taken from the story, set in a tinted box inside the text
        let j = -1; for (let i = 4; i < units.length; i++) { const u = units[i]; if (!u.h && !u.pq && u.n >= 55 && u.n <= 150 && !u.open && /[।.?!”’"']$/.test(u.html.replace(/<[^>]+>/g, "")) && (j < 0 || /[০-৯0-9‘“]/.test(u.html) && !/[০-৯0-9‘“]/.test(units[j].html))) { if (j < 0) j = i; else if (/[০-৯0-9‘“]/.test(u.html)) { j = i; break; } } }
        if (j > 0) units.splice(3, 0, { pi: 7000 + rank, h: false, pq: true, open: true, html: units[j].html.replace(/<\/?b>/g, ""), n: units[j].n + 24 });
      }
      let ar = dm ? dm.h / dm.w : 0.62; ar = Math.min(span >= 4 ? 0.53 : span === 3 ? 0.8 : 0.95, Math.max(0.42, ar));
      if (mid) ar = Math.min(ar, 0.6);
      const fr = (Math.round(1000 / ar) / 1000).toString();
      if (mid) units.splice(Math.min(units.length - 3, pq ? 4 : 3), 0, { pi: 8000 + rank, h: false, fig: true, open: true, src: url, fr, html: "", n: Math.round(span * 120) });
      return { it, pi, ii, span, rank, units, trunc: useSum, hcls, cap: Math.round(span * (lead ? 380 : 270)), img: hasImg, mid, fr, cc: span, side, sf, pf, sideBy, flip: pi % 2 === 1,
        cls };
    }

    /* lay out the stories of one page into Hb pixels; opt.conts = stories carried over from the front page */
    function body(pg, pi, Hb, bodies, opt) {
      opt = opt || {};
      const items = (pg.items || []).map((it, ii) => ({ it, ii }));
      const out = { html: "", conts: [] };
      const rows = [];
      const conts = opt.conts || [];
      if (conts.length) {
        const per = conts.length >= 3 ? 3 : conts.length;
        for (let i = 0; i < conts.length; i += per) {
          const grp = conts.slice(i, i + per), span = 6 / grp.length;
          rows.push({ blocks: grp.map((c) => ({ it: c.it, pi: c.pi, ii: c.ii, from: c.pi, units: c.units, trunc: c.trunc, span, rank: 5, cap: 1e9, mh: 0, img: false, cls: "cont", hcls: "h-c", cont: true, cc: span })) });
        }
      }
      if (opt.editorial) {
        const E = opt.editorial, units = parse(String(E.body || ""), "", X);
        units.push({ pi: 9999, h: false, html: `<i>— ${esc(E.author || "VOSB Team")}</i>`, n: 20 });
        rows.push({ blocks: [{ it: { t: E.title || "সম্পাদকীয়", cat: "editorial", s: "VOSB", id: "ed" }, pi, ii: null, span: 6, rank: 9, units, hcls: "h-w", cap: 1600, img: false, mh: 0, cls: "edit", editorial: true, cc: 3 }] });
      }
      let rank = 0;
      // below the first row, stories with about the same amount of text share a row (a short story next to a long one leaves a blank under its text)
      if (items.length > 3) {
        const tl = (o) => { const sm = X.sums && X.sums[o.it.id]; return (sm ? sm.length : (bodies[o.it.id] || "").length) || (o.it.x || "").length; };
        const rest = items.splice(2).map((o) => ({ o, n: tl(o) })).sort((a, b) => b.n - a.n).map((z) => z.o);
        items.push(...rest);
      }
      planRows(items.length).forEach((spans, ri) => {
        rows.push({ blocks: spans.map((span, j) => {
          const o = items.shift();
          const s = spec(o.it, pi, o.ii, span, rank, bodies, ri === 0 && spans.length === 2 && j === 1);
          if (opt.canJump && rank < (pi === 0 ? 2 : 1)) s.jump = pi + 2;
          rank++;
          return s;
        }) });
      });
      if (!rows.length) { out.html = `<div class="ep-none">${X.loc("এই পাতায় আজ নতুন খবর নেই।")}</div>`; return out; }

      const dropPic = () => {
        for (let i = rows.length - 1; i >= 0; i--) {
          const bs = rows[i].blocks.filter((s) => s.img && s.rank > 0);
          if (bs.length) { bs.forEach((s) => { s.img = false; }); return true; }
        }
        return false;
      };

      // first the pictures of the lower stories get flatter (the whole picture stays, only smaller), in two steps, before any picture is taken away
      const flatLower = () => {
        let did = false;
        rows.forEach((r) => r.blocks.forEach((s) => {
          if (!s.img || s.mid || s.rank === 0) return;
          const fr = parseFloat(s.fr), cap = s.span >= 6 ? 3 : s.span >= 3 ? 2.2 : 1.8;
          if (fr < cap - 0.01) { s.fr = (Math.round(Math.min(cap, fr * 1.5) * 1000) / 1000).toString(); did = true; }
        }));
        return did;
      };
      // then the picture of a lower story moves INTO its first text column (one column wide, whole, in its own proportions): it costs a third of the height of a band
      const colPics = () => {
        let did = false;
        rows.forEach((r) => r.blocks.forEach((s) => {
          if (s.rank === 0 || s.cont || s.mid || !s.img || s.span < 2) return;
          const url = safeImg(s.it.img), dm = url ? X.dims[url] : null;
          const ar = Math.min(0.85, Math.max(0.55, dm && dm.w ? dm.h / dm.w : 0.65));
          s.img = false; s.cimg = true;
          s.units.unshift({ pi: 6000 + s.rank, h: false, fig: true, col: true, open: false, src: url, fr: (Math.round(1000 / ar) / 1000).toString(), html: "", n: 60 });
          did = true;
        }));
        return did;
      };
      // then the summaries of the lower stories lose their last sentence or two (the opening, which carries the news, stays), down to 60 %, before a picture goes
      const trimLower = () => {
        let did = false;
        rows.forEach((r) => r.blocks.forEach((s) => {
          if (s.rank === 0 || s.cont || s.jump || s.mid || !(s.img || s.cimg)) return;
          const tot = s.units.reduce((a, u) => a + (u.h || u.pq || u.fig ? 0 : u.n), 0);
          if (!s.n0) s.n0 = tot;
          if (tot <= Math.max(480, s.n0 * 0.6)) return;
          let cutn = 0;
          while (s.units.length > 3 && cutn < s.n0 * 0.12) { const u = s.units.pop(); if (!u.h && !u.pq && !u.fig) cutn += u.n; }
          while (s.units.length > 3 && (s.units[s.units.length - 1].h || s.units[s.units.length - 1].open || s.units[s.units.length - 1].pq)) s.units.pop();
          did = true;
        }));
        return did;
      };
      const flatten = () => {   // the main picture becomes a flatter strip (still whole)
        let did = false;
        rows.forEach((r) => r.blocks.forEach((s) => {
          if (!s.img || s.mid) return;
          const fr = parseFloat(s.fr);
          if (fr < 3.3) { s.fr = (Math.round(Math.min(3.4, fr * 1.25) * 1000) / 1000).toString(); did = true; }
        }));
        return did;
      };
      const dropCol = () => {   // a small column picture goes, bottom rows first
        for (let i = rows.length - 1; i >= 0; i--) {
          const bs = rows[i].blocks.filter((s) => s.cimg);
          if (bs.length) { bs.forEach((s) => { s.cimg = false; s.units = s.units.filter((u) => !u.col); }); return true; }
        }
        return false;
      };
      const dropLead = () => {   // last of all: the main picture
        let did = false;
        rows.forEach((r) => r.blocks.forEach((s) => { if (s.img && !s.mid) { s.img = false; did = true; } }));
        return did;
      };

      // A) the way a newspaper is made: every story is printed COMPLETE and each row is as tall as its text needs.
      //    The story that carries on next page ("এরপর ... পাতায়") takes all the height that is left. Text size: the biggest (up to +14 %) at which this works.
      const flexRow = (r) => r.blocks.some((s) => s.jump);
      let hs = null;
      // one try at text scale k: how tall must each row be? (rows of balanced columns first, then the same text in fixed-height columns, the way it is printed)
      const settle = (k, verify) => {
        setScale(k);
        let lmin = 0;
        const nat = rows.map((r) => {
          if (flexRow(r)) { lmin = Math.max(lmin, Math.max.apply(null, r.blocks.map((s) => natural(s, cut(s.units, Math.min(2, s.units.length), 0)))) + 70); return 0; }
          let h = Math.ceil(Math.max.apply(null, r.blocks.map((s) => natural(s, cut(s.units, s.units.length, 0))))) + SAFE;
          for (let g = 0; verify && g < 30 && !r.blocks.every((s) => { s.lh = 0; s.fz = 0; const all = cut(s.units, s.units.length, 0); return fits0(s, h - SAFE, all) && fits0(s, h, all); }); g++) h += 4;
          return h;
        });
        const fixed = nat.reduce((a, b) => a + b, 0), hasFlex = rows.some(flexRow);
        if (fixed + lmin > Hb) return null;
        const slack = Hb - fixed;
        const res = rows.map((r, i) => (flexRow(r) ? slack : nat[i] + (hasFlex ? 0 : Math.floor(slack * nat[i] / Math.max(fixed, 1)))));
        res[res.length - 1] += Hb - res.reduce((a, b) => a + b, 0);
        return res;
      };
      const KS = [0.84, 0.9, 0.96, 1.02, 1.08, 1.14];
      for (let attempt = 0; attempt < 28 && !hs; attempt++) {
        if (settle(KS[0])) {   // fits at the smallest text size: find the biggest size that still does
          let lo = 0, hi = KS.length - 1;
          while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (settle(KS[mid])) lo = mid; else hi = mid - 1; }
          for (; lo >= 0 && !hs; lo--) hs = settle(KS[lo], true);   // the chosen size is checked in fixed-height columns; one size smaller if not
          if (hs) break;
        }
        // too much text for the page: take pictures away from the bottom rows first, then make the main picture a wide, flat strip, last of all drop it
        if (!flatLower() && !colPics() && !trimLower() && !flatten() && !dropCol() && !dropPic() && !dropLead()) break;
      }

      if (!hs) {
        // B) more text than the page can hold: smaller text, then the longest stories are cut at whole sentences
        setScale(0.94);
        // how tall would each row like to be? F = headline + picture, T = text
        const measure = (f) => {
          rows.forEach((r) => {
            r.F = 0; r.T = 0; r.M = 0; r.sat = true;
            r.blocks.forEach((s) => {
              const h0 = natural(s, null), k = upto(s.units, s.cap * f), hk = k ? natural(s, cut(s.units, k, 0)) : h0;
              let k1 = 0; while (k1 < s.units.length && s.units[k1].h) k1++;
              const hm = k1 < s.units.length ? natural(s, cut(s.units, Math.min(k1 + 1, k || 1), 0)) : h0;   // room for the opening sentence at least
              if (k < s.units.length) r.sat = false;
              r.F = Math.max(r.F, h0); r.T = Math.max(r.T, hk - h0); r.M = Math.max(r.M, Math.min(hm - h0, hk - h0));
            });
          });
        };
        let f = 1, sumF, sumT, sumM, tries = 0;
        for (;;) {
          measure(f);
          sumF = rows.reduce((a, r) => a + r.F, 0); sumT = rows.reduce((a, r) => a + r.T, 0); sumM = rows.reduce((a, r) => a + r.M, 0);
          if (sumF + sumT >= Hb || rows.every((r) => r.sat) || f >= 5 || ++tries > 7) break;
          f *= 1.35;
        }
        // too crowded (the text must keep at least a quarter of the page): take pictures away from the bottom rows first; the main picture of the page stays
        let guard = 0;
        while ((sumF + sumM > Hb * 0.8 || sumF > Hb * 0.66) && guard++ < 40) {
          if (!dropPic()) { if (rows.length > 1 && sumF > Hb * 0.9) rows.pop(); else break; }
          measure(f);
          sumF = rows.reduce((a, r) => a + r.F, 0); sumT = rows.reduce((a, r) => a + r.T, 0); sumM = rows.reduce((a, r) => a + r.M, 0);
        }
        // share Hb between the rows
        const total = sumF + sumT;
        if (total <= Hb) {
          const wts = rows.map((r) => (r.sat ? 0 : r.F + r.T)), ws = wts.reduce((a, b) => a + b, 0), extra = Hb - total;
          hs = rows.map((r, i) => r.F + r.T + (ws ? extra * wts[i] / ws : extra / rows.length));
        } else {
          const spare = Hb - sumF - sumM;   // every row keeps room for its opening sentence; the rest is shared by need
          if (spare >= 0) { const sh = Math.min(1, spare / Math.max(sumT - sumM, 1)); hs = rows.map((r) => r.F + r.M + (r.T - r.M) * sh); }
          else { const share = Math.max(0.12, (Hb - sumF) / Math.max(sumT, 1)); hs = rows.map((r) => r.F + r.T * share); }
        }
        let acc = 0;
        hs = hs.map((h, i) => { const v = i === rows.length - 1 ? Hb - acc : Math.floor(h); acc += v; return v; });

      }

      // the picture of a story takes the height its text leaves over (up to its own proportions): small beside a long story, big beside a short one
      const growPic = (s, R0) => {
        if (!(s.img || s.cimg) || s.mid) return;
        const all = cut(s.units, s.units.length, 0), R = R0 - SAFE;
        if (s.jump && !fits0(s, R, all)) return;   // a story that carries on to the next page keeps its picture; one that fits whole may grow its picture
        const cu = s.cimg ? s.units.find((u) => u.col) : null;
        if (s.cimg && !cu) return;
        const url = safeImg(s.it.img), dm = url ? X.dims[url] : null, arN = dm && dm.w ? dm.h / dm.w : 0.65;
        const cur = parseFloat(cu ? cu.fr : s.fr), lowest = Math.max(X.deep ? 0.3 : 0.5, (1 / Math.min(s.cimg ? 1.1 : 1, arN)) / (X.deep ? 5 : 1.7));
        if (!(lowest < cur - 0.02)) return;
        const set = (f) => { if (cu) cu.fr = String(f); else s.fr = String(f); };
        s.lh = 0; s.fz = 0;
        set(lowest);
        if (fits0(s, R, all)) return;
        let lo = lowest, hi = cur;
        for (let i = 0; i < 5; i++) { const mid = (lo + hi) / 2; set(mid); if (fits0(s, R, all)) hi = mid; else lo = mid; }
        set(Math.round(hi * 1000) / 1000);
      };

      // 3) fill every block down to the bottom of its row
      let html = "";
      rows.forEach((r, i) => {
        const R = hs[i];
        const cells = r.blocks.map((s) => {
          growPic(s, R);
          const res = fit(s, R), cr = cut(s.units, res.k, res.w);
          // text still shorter than the box: even columns look better than one full column and one nearly empty
          if (!s.jump && res.k === s.units.length && !s.editorial && R - SAFE - natural(s, cr) > 24) s.bal = true;
          if (s.jump && cr.rest.length) {
            let n = 0, kk = 0;
            while (kk < cr.rest.length && n < 1100) { n += cr.rest[kk].n; kk++; }
            while (kk > 0 && cr.rest[kk - 1].h) kk--;
            if (kk > 0) out.conts.push({ it: s.it, pi: s.pi, ii: s.ii, units: cr.rest.slice(0, kk).filter((u) => !u.pq && !u.fig), trunc: kk < cr.rest.length });
          }
          evenCols(s, R - SAFE, cr);
          return blockHtml(s, cr, { eager: pi === 0 });
        });
        html += `<div class="ep-row" style="height:${R}px">${cells.join("")}</div>`;
      });
      out.html = html; out.fs = curFs; out.lh = curLh;
      return out;
    }
    return { body, destroy() { wrap.remove(); } };
  }
  window.VOSB_EP_LAYOUT = { create, paras };
})();
