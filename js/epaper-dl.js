/* Voice of Startup Bangladesh — ই-পেপার downloads (all in the reader's own browser, no outside service).
   Works from the finished page pictures (<date>-p1..8.jpg, 1500 x 2280 px) that the file job puts in the public "epaper" bucket.
   - whole paper as one PDF (ready-made file)           - any chosen pages as one PDF, or as pictures
   - any chosen PART of a page (drag a box) as JPG / PDF - one story (the block as printed) as JPG / PDF
   The PDF is written here by a tiny writer: each page is a picture inside a PDF sheet (the JPEG bytes are embedded as they are). */
(function () {
  "use strict";
  const EP = window.VOSB_EP; if (!EP) return;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const BN = "০১২৩৪৫৬৭৮৯", bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);
  const ed = () => EP.st.ed;
  const cache = new Map();   // page number -> { bytes, img, w, h }

  /* ---------- loading the page pictures ---------- */
  async function loadPage(n) {
    const e = ed(), key = e.date + ":" + n;
    if (cache.has(key)) return cache.get(key);
    const p = (async () => {
      const r = await fetch(EP.FILES + EP.FP(e.date) + "-p" + n + ".jpg", { cache: "force-cache" });
      if (!r.ok) throw new Error("no file");
      const bytes = new Uint8Array(await r.arrayBuffer());
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" }));
      const img = new Image(); img.src = url; await img.decode();
      return { bytes, img, w: img.naturalWidth, h: img.naturalHeight, url };
    })();
    cache.set(key, p); p.catch(() => cache.delete(key));
    return p;
  }
  const have = (n) => ed() && ed().imgs >= n;

  /* ---------- saving a file ---------- */
  function save(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 8000);
  }
  const fname = (what, ext) => "voice-of-startup-" + ed().date + (EP.EN ? "-en-" : "-") + what + "." + ext;

  /* ---------- a small PDF writer: one JPEG per sheet ---------- */
  function makePdf(pages) {   // pages: [{ bytes: Uint8Array (JPEG), w, h }]
    const enc = new TextEncoder(), parts = [], offs = [];
    let len = 0;
    const put = (x) => { const u = typeof x === "string" ? enc.encode(x) : x; parts.push(u); len += u.length; };
    const obj = (n, body) => { offs[n] = len; put(n + " 0 obj\n"); put(body); put("\nendobj\n"); };
    put("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
    const N = pages.length, W = 595.28;
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [" + pages.map((_, i) => (3 + i * 3) + " 0 R").join(" ") + "] /Count " + N + " >>");
    pages.forEach((p, i) => {
      const pg = 3 + i * 3, ct = pg + 1, im = pg + 2, H = +(W * p.h / p.w).toFixed(2);
      obj(pg, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + W + " " + H + "] /Resources << /XObject << /Im0 " + im + " 0 R >> >> /Contents " + ct + " 0 R >>");
      const c = "q " + W + " 0 0 " + H + " 0 0 cm /Im0 Do Q";
      obj(ct, "<< /Length " + c.length + " >>\nstream\n" + c + "\nendstream");
      offs[im] = len; put(im + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + p.w + " /Height " + p.h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + p.bytes.length + " >>\nstream\n"); put(p.bytes); put("\nendstream\nendobj\n");
    });
    const total = 3 + N * 3, xr = len;
    put("xref\n0 " + total + "\n0000000000 65535 f \n");
    for (let i = 1; i < total; i++) put(String(offs[i]).padStart(10, "0") + " 00000 n \n");
    put("trailer\n<< /Size " + total + " /Root 1 0 R /Info << /Title (Voice of Startup Bangladesh e-paper " + ed().date + ") /Producer (voiceofstartup.bd) >> >>\nstartxref\n" + xr + "\n%%EOF");
    return new Blob(parts, { type: "application/pdf" });
  }

  /* a cut-out of a page picture (fractions 0..1 of the page) as JPEG bytes */
  async function cropJpeg(n, fx, fy, fw, fh) {
    const pg = await loadPage(n), sx = Math.max(0, Math.round(fx * pg.w)), sy = Math.max(0, Math.round(fy * pg.h));
    const sw = Math.max(8, Math.min(pg.w - sx, Math.round(fw * pg.w))), sh = Math.max(8, Math.min(pg.h - sy, Math.round(fh * pg.h)));
    const c = document.createElement("canvas"); c.width = sw; c.height = sh;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, sw, sh); x.drawImage(pg.img, sx, sy, sw, sh, 0, 0, sw, sh);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.93));
    if (!blob) throw new Error("crop");
    return { blob, bytes: new Uint8Array(await blob.arrayBuffer()), w: sw, h: sh };
  }

  /* ---------- the dialog ---------- */
  let ov = null, busy = false;
  function ensureOv() {
    if (ov) return ov;
    ov = document.createElement("div"); ov.id = "ep-dlov"; ov.className = "ep-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "ডাউনলোড");
    ov.innerHTML = '<div class="ep-dlg"></div>';
    ov.addEventListener("click", (e) => { if (e.target === ov) close(); const t = e.target.closest("[data-dl]"); if (t) act(t); });
    document.body.appendChild(ov); return ov;
  }
  const close = () => { if (ov) ov.classList.remove("on"); };
  function say(msg) { const s = ov && ov.querySelector(".dl-st"); if (s) s.textContent = msg || ""; else EP.toast(msg); }
  function openDialog() {
    const e = ed(); if (!e) return;
    ensureOv();
    const n = e.pages.length, ready = Math.min(e.imgs || 0, n), cur = EP.st.page + 1;
    const pageBtns = Array.from({ length: n }, (_, i) => `<label class="dl-pg${i + 1 > ready ? " off" : ""}"><input type="checkbox" value="${i + 1}" ${i + 1 > ready ? "disabled" : i + 1 === cur ? "checked" : ""}><span>${esc(bn(i + 1))}</span></label>`).join("");
    ov.querySelector(".ep-dlg").innerHTML = `<button type="button" class="cx" data-dl="close" aria-label="বন্ধ করুন">✕</button>
      <h2>ডাউনলোড</h2><p class="s">${esc(e.date)} সংখ্যা — পুরো ই-পেপার, বেছে নেওয়া পাতা, অথবা পাতার যেকোনো অংশ।</p>
      ${ready < 1 ? '<p class="dl-warn">এই সংখ্যার ছবি ও পিডিএফ এখনো তৈরি হচ্ছে। কয়েক মিনিট পরে আবার চেষ্টা করুন, অথবা “প্রিন্ট” ব্যবহার করুন।</p>' : ready < n ? `<p class="dl-warn">${esc(bn(ready))}টি পাতার ছবি তৈরি হয়েছে, বাকিগুলো কিছুক্ষণের মধ্যেই হবে।</p>` : ""}
      <div class="dl-box"><h3>১. পুরো ই-পেপার</h3>${e.pdf ? `<a class="ep-b" href="${esc(EP.FILES + EP.FP(e.date) + ".pdf")}" target="_blank" rel="noopener" download>⬇ পুরো পিডিএফ (${esc(bn(n))} পাতা)</a>` : '<span class="dl-mut">পিডিএফ এখনো তৈরি হয়নি</span>'}</div>
      <div class="dl-box"><h3>২. পাতা বেছে নিন</h3><div class="dl-pgs">${pageBtns}</div>
        <div class="dl-row"><button type="button" class="ep-b ln" data-dl="all">সব পাতা</button><button type="button" class="ep-b ln" data-dl="none">কোনোটি নয়</button></div>
        <div class="dl-row"><button type="button" class="ep-b" data-dl="pages-pdf" ${ready < 1 ? "disabled" : ""}>⬇ একটি পিডিএফ</button><button type="button" class="ep-b ln" data-dl="pages-jpg" ${ready < 1 ? "disabled" : ""}>⬇ ছবি (JPG)</button></div></div>
      <div class="dl-box"><h3>৩. পাতার যেকোনো অংশ</h3><p class="dl-mut">পাতার ওপর আঙুল বা মাউস টেনে বাক্স আঁকুন — সেই অংশ ছবি বা পিডিএফ হয়ে নামবে।</p>
        <div class="dl-row"><button type="button" class="ep-b o" data-dl="part" ${have(cur) ? "" : "disabled"}>✂ পাতা ${esc(bn(cur))}-এর অংশ বেছে নিন</button></div></div>
      <p class="dl-st" role="status" aria-live="polite"></p>`;
    ov.classList.add("on");
  }

  async function act(t) {
    const a = t.dataset.dl;
    if (a === "close") return close();
    if (a === "all" || a === "none") { ov.querySelectorAll(".dl-pg input:not(:disabled)").forEach((i) => { i.checked = a === "all"; }); return; }
    if (a === "part") { close(); return startPart(EP.st.page + 1); }
    if (a === "pages-pdf" || a === "pages-jpg") {
      const ns = [...ov.querySelectorAll(".dl-pg input:checked")].map((i) => Number(i.value));
      if (!ns.length) return say("কমপক্ষে একটি পাতা বেছে নিন।");
      if (busy) return; busy = true; say("তৈরি হচ্ছে…");
      try {
        if (a === "pages-pdf") {
          const pgs = []; for (const n of ns) pgs.push(await loadPage(n));
          save(makePdf(pgs), fname(ns.length === ed().pages.length ? "full" : "pages-" + ns.join("-"), "pdf"));
        } else {
          for (const n of ns) { const p = await loadPage(n); save(new Blob([p.bytes], { type: "image/jpeg" }), fname("page-" + n, "jpg")); await new Promise((r) => setTimeout(r, 350)); }
        }
        say("হয়েছে ✓");
      } catch (er) { say("এখন নামানো গেল না। একটু পরে আবার চেষ্টা করুন।"); }
      busy = false;
    }
  }

  /* ---------- choosing a part of a page (drag a box) ---------- */
  let layer = null, bar = null, sel = null, stopL = null;
  function endPart() { if (stopL) stopL(); stopL = null; if (layer) layer.remove(); if (bar) bar.remove(); layer = bar = sel = null; document.body.classList.remove("dl-picking"); }
  function pageRect(n) { const w = document.querySelector('.ep-pgw[data-p="' + (n - 1) + '"].on .ep-pg'); return w ? w.getBoundingClientRect() : null; }
  async function startPart(n) {
    endPart();
    if (!have(n)) return EP.toast("এই পাতার ছবি এখনো তৈরি হয়নি");
    if (EP.st.page !== n - 1) EP.show(n - 1, false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let r = pageRect(n); if (!r) return EP.toast("পাতা খোলা যায়নি");
    document.body.classList.add("dl-picking");
    const place = () => { const g = pageRect(n); if (!g || !layer) return; Object.assign(layer.style, { left: g.left + scrollX + "px", top: g.top + scrollY + "px", width: g.width + "px", height: g.height + "px" }); };
    layer = document.createElement("div"); layer.className = "dl-layer"; place();
    const box = document.createElement("div"); box.className = "dl-rect"; box.hidden = true; layer.appendChild(box);
    bar = document.createElement("div"); bar.className = "dl-bar"; bar.setAttribute("role", "toolbar");
    const hint = () => { bar.innerHTML = `<span>পাতা ${esc(bn(n))}: যে অংশ চান তার ওপর বাক্স টেনে আঁকুন</span><button type="button" class="ep-b ln" data-p="scroll">↕ স্ক্রল</button><button type="button" class="ep-b" data-p="cancel">বাতিল</button>`; };
    hint();
    document.body.append(layer, bar);
    window.addEventListener("resize", place); window.addEventListener("scroll", place, { passive: true }); stopL = () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place); };
    let x0 = 0, y0 = 0, on = false;
    const clampP = (e, g) => [Math.min(Math.max(e.clientX, g.left), g.right), Math.min(Math.max(e.clientY, g.top), g.bottom)];
    layer.addEventListener("pointerdown", (e) => { const g = pageRect(n); if (!g) return; e.preventDefault(); layer.setPointerCapture(e.pointerId); [x0, y0] = clampP(e, g); on = true; sel = null; box.hidden = false; hint(); upd(e); });
    const upd = (e) => { const g = pageRect(n); if (!g) return; const [x1, y1] = clampP(e, g), l = Math.min(x0, x1), t = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0); Object.assign(box.style, { left: l - g.left + "px", top: t - g.top + "px", width: w + "px", height: h + "px" }); sel = { fx: (l - g.left) / g.width, fy: (t - g.top) / g.height, fw: w / g.width, fh: h / g.height, w, h }; };
    layer.addEventListener("pointermove", (e) => { if (on) upd(e); });
    const up = (e) => {
      if (!on) return; on = false; upd(e);
      if (!sel || sel.w < 24 || sel.h < 24) { sel = null; box.hidden = true; return; }
      bar.innerHTML = `<span>বাছাই হয়েছে</span><button type="button" class="ep-b" data-p="jpg">⬇ ছবি (JPG)</button><button type="button" class="ep-b" data-p="pdf">⬇ পিডিএফ</button><button type="button" class="ep-b ln" data-p="redo">আবার আঁকুন</button><button type="button" class="ep-b ln" data-p="cancel">বাতিল</button>`;
    };
    layer.addEventListener("pointerup", up); layer.addEventListener("pointercancel", up);
    bar.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-p]"); if (!t) return; const k = t.dataset.p;
      if (k === "cancel") return endPart();
      if (k === "scroll") { const off = layer.classList.toggle("thru"); t.textContent = off ? "✎ আঁকুন" : "↕ স্ক্রল"; return; }
      if (k === "redo") { sel = null; box.hidden = true; return hint(); }
      if ((k === "jpg" || k === "pdf") && sel) {
        const s = sel, nm = "page-" + n + "-part";
        try { const c = await cropJpeg(n, s.fx, s.fy, s.fw, s.fh); save(k === "jpg" ? c.blob : makePdf([c]), fname(nm, k)); EP.toast("নামছে ✓"); } catch (er) { EP.toast("এখন হচ্ছে না, আবার চেষ্টা করুন"); }
      }
    });
  }

  /* ---------- one story (the block as printed on its page) ---------- */
  async function story(kind) {
    const e = ed(), s = EP.st.sel; if (!e || !s) return EP.toast("আগে একটি খবর বেছে নিন");
    const pi = s[0], ii = s[1], n = pi + 1;
    if (!have(n)) return EP.toast("এই পাতার ছবি এখনো তৈরি হয়নি");
    if (EP.st.page !== pi) EP.show(pi, false);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const g = pageRect(n), els = [...document.querySelectorAll('.ep-pgw[data-p="' + pi + '"] .ep-bk[data-pi="' + pi + '"][data-ii="' + ii + '"]')];
    if (!g || !els.length) return EP.toast("এই খবরের অংশ পাওয়া যায়নি");
    const el = els.find((x) => !x.classList.contains("cont")) || els[0], r = el.getBoundingClientRect();
    if (!(r.width > 20 && r.height > 20)) return EP.toast("এই খবরের অংশ পাওয়া যায়নি");
    const pad = 4;   // a few pixels around, so the rule lines are not cut
    const fx = Math.max(0, (r.left - g.left - pad) / g.width), fy = Math.max(0, (r.top - g.top - pad) / g.height);
    const fw = Math.min(1 - fx, (r.width + pad * 2) / g.width), fh = Math.min(1 - fy, (r.height + pad * 2) / g.height);
    try {
      const c = await cropJpeg(n, fx, fy, fw, fh);
      save(kind === "pdf" ? makePdf([c]) : c.blob, fname("page-" + n + "-story", kind === "pdf" ? "pdf" : "jpg")); EP.toast("নামছে ✓");
    } catch (er) { EP.toast("এখন হচ্ছে না, একটু পরে চেষ্টা করুন"); }
  }

  window.VOSB_DL = { open: openDialog, story, part: () => startPart(EP.st.page + 1), have };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { close(); if (layer) endPart(); } });
})();
