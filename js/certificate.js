/* Voice of Startup Bangladesh — certificate maker (National Startup Competition).
   Draws an A4-landscape certificate on a canvas (Bangla + English, Bangladesh green / red / gold), with a unique number and a QR code that opens the
   public check page. Works offline once the page is loaded; nothing is sent anywhere. The certificate number itself is issued by the database
   (comp_certificates) — this file only draws it. Opened with window.VOSB_CERT.open(cert, info.cert).
   Needs js/vendor/qrcode.js (MIT, "qrcode-generator") for the QR code. */
(function () {
  "use strict";
  const W = 2339, H = 1654;                       // A4 landscape at 200 dpi
  const GREEN = "#0b6b3a", GREEN2 = "#0b8a4b", RED = "#d8262b", GOLD = "#b8892a", GOLD2 = "#e6c36a", INK = "#1d2a22", MUTE = "#5b665f", PAPER = "#fffdf6";
  const SERIF = '"VOSB Digits","Noto Serif","Noto Serif Bengali","Hind Siliguri",Georgia,serif';
  const SANS = '"VOSB Digits","Hind Siliguri","Noto Sans Bengali","Source Sans 3",Inter,system-ui,sans-serif';
  const ORIGIN = ((window.VOSB || {}).site || {}).origin || "https://www.voiceofstartup.bd";
  const bn = (s) => (window.VOSB_UI && window.VOSB_UI.bnDigits ? window.VOSB_UI.bnDigits(String(s)) : String(s));
  const T = (b, e) => (window.VOSB_UI ? window.VOSB_UI.T(b, e) : e);
  const KIND = {
    participant: { bn: "অংশগ্রহণ সনদ", en: "CERTIFICATE OF PARTICIPATION", acc: GREEN },
    finalist: { bn: "ফাইনালিস্ট সনদ", en: "CERTIFICATE OF EXCELLENCE", acc: GREEN },
    winner: { bn: "বিজয়ী সনদ", en: "CERTIFICATE OF ACHIEVEMENT", acc: GOLD },
  };
  let logoImg = null;
  const loadLogo = () => logoImg ? Promise.resolve(logoImg) : new Promise((res) => { const i = new Image(); i.onload = () => { logoImg = i; res(i); }; i.onerror = () => res(null); i.src = "/assets/logo.png"; });
  const fonts = (txt) => {
    if (!document.fonts || !document.fonts.load) return Promise.resolve();
    const faces = ['700 60px "Noto Serif Bengali"', '800 60px "Noto Serif"', '600 40px "Hind Siliguri"', '600 40px "Source Sans 3"', '700 40px "VOSB Digits"'];
    return Promise.race([Promise.all(faces.map((f) => document.fonts.load(f, txt).catch(() => null))), new Promise((r) => setTimeout(r, 2500))]);
  };

  function spaced(ctx, text, x, y, sp) {                  // centred text with letter spacing (works where ctx.letterSpacing is missing)
    if ("letterSpacing" in ctx) { ctx.letterSpacing = sp + "px"; const w = ctx.measureText(text).width - sp; ctx.textAlign = "left"; ctx.fillText(text, x - w / 2, y); ctx.letterSpacing = "0px"; ctx.textAlign = "center"; return; }
    let w = 0; for (const ch of text) w += ctx.measureText(ch).width + sp; w -= sp; let cx = x - w / 2; ctx.textAlign = "left";
    for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + sp; }
    ctx.textAlign = "center";
  }
  function fit(ctx, text, maxW, size, weight, family) {   // biggest font size that fits the width
    let s = size; ctx.font = `${weight} ${s}px ${family}`;
    while (ctx.measureText(text).width > maxW && s > 34) { s -= 3; ctx.font = `${weight} ${s}px ${family}`; }
    return s;
  }
  function wrap(ctx, text, maxW) {
    const words = String(text).split(/\s+/), out = []; let line = "";
    for (const w of words) { const t = line ? line + " " + w : w; if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    if (line) out.push(line); return out;
  }
  function star(ctx, cx, cy, r, ri, n) { ctx.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (Math.PI / n) * i - Math.PI / 2, rr = i % 2 ? ri : r; ctx[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } ctx.closePath(); }
  function corner(ctx, x, y, sx, sy, col) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sx, sy); ctx.strokeStyle = col; ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, 0, 70 + i * 26, 0, Math.PI / 2); ctx.stroke(); }
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(26, 26, 9, 0, 7); ctx.fill(); ctx.restore();
  }
  function seal(ctx, cx, cy, R, acc) {
    const g = ctx.createRadialGradient(cx - R * .3, cy - R * .3, R * .1, cx, cy, R);
    g.addColorStop(0, GOLD2); g.addColorStop(1, GOLD);
    ctx.beginPath(); const N = 40;
    for (let i = 0; i < N * 2; i++) { const a = (Math.PI / N) * i, r = i % 2 ? R * .93 : R; ctx[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = g; ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6; ctx.fill(); ctx.shadowColor = "transparent";
    ctx.beginPath(); ctx.arc(cx, cy, R * .78, 0, 7); ctx.fillStyle = acc === GOLD ? GREEN : GREEN; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = GOLD2; ctx.beginPath(); ctx.arc(cx, cy, R * .7, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy - R * .18, R * .2, 0, 7); ctx.fillStyle = RED; ctx.fill();         // the red sun of the flag
    star(ctx, cx, cy - R * .18, R * .15, R * .06, 5); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = `800 ${R * .21}px ${SANS}`; ctx.fillText("VOSB", cx, cy + R * .27);
    ctx.font = `700 ${R * .115}px ${SANS}`; ctx.fillStyle = GOLD2; spaced(ctx, "VERIFIED", cx, cy + R * .46, 3);
  }
  function qr(ctx, text, x, y, size) {
    ctx.fillStyle = "#fff"; ctx.fillRect(x - 14, y - 14, size + 28, size + 28); ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.strokeRect(x - 14, y - 14, size + 28, size + 28);
    if (typeof window.qrcode !== "function") return false;
    const q = window.qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(), m = size / n;
    ctx.fillStyle = "#0b1f14"; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect(Math.round(x + c * m), Math.round(y + r * m), Math.ceil(m), Math.ceil(m));
    return true;
  }
  const dateTxt = (iso, lang) => { const d = new Date(iso); if (isNaN(d)) return ""; const s = d.toLocaleDateString(lang === "bn" ? "bn-BD" : "en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "long", year: "numeric" }); return lang === "bn" ? bn(s) : s; };

  async function draw(cert, info) {
    info = info || {};
    const k = KIND[cert.kind] || KIND.participant, acc = k.acc, win = cert.kind === "winner";
    const batchEn = cert.batch_en || "", batchBn = cert.batch_bn || batchEn;
    await Promise.all([fonts([cert.holder_name, cert.startup_name, batchBn, k.bn, "০১২৩৪৫৬৭৮৯জাতীয় স্টার্টআপ প্রতিযোগিতা"].join(" ")), loadLogo()]);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const ctx = cv.getContext("2d");
    ctx.textBaseline = "alphabetic";
    // paper
    ctx.fillStyle = PAPER; ctx.fillRect(0, 0, W, H);
    // faint sunburst + red sun (flag) watermark
    ctx.save(); ctx.translate(W / 2, H / 2 + 40); ctx.globalAlpha = .045; ctx.fillStyle = GREEN;
    for (let i = 0; i < 36; i++) { ctx.rotate(Math.PI / 18); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1400, -46); ctx.lineTo(1400, 46); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = .06; ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(0, 0, 330, 0, 7); ctx.fill(); ctx.restore();
    // borders
    ctx.lineWidth = 16; ctx.strokeStyle = GREEN; ctx.strokeRect(44, 44, W - 88, H - 88);
    ctx.lineWidth = 4; ctx.strokeStyle = GOLD; ctx.strokeRect(74, 74, W - 148, H - 148);
    ctx.lineWidth = 2; ctx.strokeStyle = GREEN; ctx.strokeRect(90, 90, W - 180, H - 180);
    corner(ctx, 90, 90, 1, 1, GOLD); corner(ctx, W - 90, 90, -1, 1, GOLD); corner(ctx, 90, H - 90, 1, -1, GOLD); corner(ctx, W - 90, H - 90, -1, -1, GOLD);
    ctx.textAlign = "center";
    // logo + organiser
    let y = 150;
    if (logoImg) { const lh = 112, lw = logoImg.width * (lh / logoImg.height); ctx.drawImage(logoImg, W / 2 - lw / 2, y, lw, lh); y += lh + 6; }
    ctx.fillStyle = MUTE; ctx.font = `700 30px ${SANS}`; spaced(ctx, "VOICE OF STARTUP BANGLADESH", W / 2, y + 26, 7);
    ctx.fillStyle = GREEN; ctx.font = `700 34px ${SERIF}`; ctx.fillText(`${(info.title_bn || "জাতীয় স্টার্টআপ প্রতিযোগিতা")}  ·  ${(info.title_en || "National Startup Competition")}`, W / 2, y + 78);
    // title
    y += 192; ctx.fillStyle = acc; ctx.font = `800 120px ${SERIF}`; ctx.fillText(k.bn, W / 2, y);
    ctx.fillStyle = INK; ctx.font = `700 44px ${SANS}`; spaced(ctx, k.en, W / 2, y + 66, 12);
    // ornament line with star
    const oy = y + 110; ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W / 2 - 330, oy); ctx.lineTo(W / 2 - 40, oy); ctx.moveTo(W / 2 + 40, oy); ctx.lineTo(W / 2 + 330, oy); ctx.stroke();
    star(ctx, W / 2, oy, 20, 8, 5); ctx.fillStyle = GOLD; ctx.fill();
    // certify
    y = oy + 74; ctx.fillStyle = MUTE; ctx.font = `600 34px ${SANS}`; ctx.fillText("এই মর্মে প্রত্যয়ন করা যাচ্ছে যে  ·  This is to certify that", W / 2, y);
    // name
    y += 134; const nm = String(cert.holder_name || "");
    const ns = fit(ctx, nm, W - 520, 150, 800, SERIF); ctx.fillStyle = INK; ctx.fillText(nm, W / 2, y);
    const nw = Math.min(W - 460, ctx.measureText(nm).width + 160); ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W / 2 - nw / 2, y + 28); ctx.lineTo(W / 2 + nw / 2, y + 28); ctx.stroke();
    // role · startup
    y += 88; ctx.fillStyle = GREEN; const rs = `${cert.holder_role || "Founder"}  ·  ${cert.startup_name || ""}`; fit(ctx, rs, W - 600, 50, 700, SERIF); ctx.fillText(rs, W / 2, y);
    // winner ribbon (between the name and the text)
    if (win) {
      y += 34; const rw = 660, g = ctx.createLinearGradient(W / 2 - rw / 2, 0, W / 2 + rw / 2, 0); g.addColorStop(0, GOLD); g.addColorStop(.5, GOLD2); g.addColorStop(1, GOLD);
      ctx.fillStyle = g; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(W / 2 - rw / 2, y, rw, 70, 35); else ctx.rect(W / 2 - rw / 2, y, rw, 70); ctx.fill();
      ctx.fillStyle = "#3a2a00"; ctx.font = `800 36px ${SERIF}`; ctx.fillText(`${cert.award_en || "Winner"}${cert.rank ? "  ·  #" + cert.rank : ""}`, W / 2, y + 49); y += 70;
    }
    // body
    y += 70; ctx.fillStyle = INK;
    const bodyEn = win ? `has been declared ${cert.award_en || "a Winner"} of the ${batchEn}` : cert.kind === "finalist" ? `has reached the finals of the ${batchEn}` : `has successfully participated in the ${batchEn}`;
    const bodyBn = win ? `${batchBn}-এ ${cert.award_bn || cert.award_en || "বিজয়ী"} ঘোষিত হয়েছেন` : cert.kind === "finalist" ? `${batchBn}-এর ফাইনালে উঠেছেন` : `${batchBn}-এ সফলভাবে অংশগ্রহণ করেছেন`;
    ctx.font = `600 40px ${SERIF}`; const l1 = wrap(ctx, bodyBn, W - 640); l1.forEach((t, i) => ctx.fillText(t, W / 2, y + i * 56)); y += l1.length * 56 + 6;
    ctx.fillStyle = MUTE; ctx.font = `500 34px ${SANS}`; const l2 = wrap(ctx, bodyEn + ", organised by Voice of Startup Bangladesh.", W - 640); l2.forEach((t, i) => ctx.fillText(t, W / 2, y + i * 46));
    // footer: signature (left) · seal (centre) · QR (right)
    const fy = H - 350;
    const s1 = info.signatory_name || "", t1bn = info.signatory_title_bn || "ভয়েস অব স্টার্টআপ বাংলাদেশ", t1en = info.signatory_title_en || "Voice of Startup Bangladesh";
    const sx = 520; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx - 250, fy + 20); ctx.lineTo(sx + 250, fy + 20); ctx.stroke();
    ctx.fillStyle = INK; ctx.textAlign = "center";
    if (s1) { ctx.font = `800 36px ${SERIF}`; ctx.fillText(s1, sx, fy + 66); }
    ctx.font = `600 28px ${SERIF}`; ctx.fillStyle = MUTE; ctx.fillText(t1bn, sx, fy + (s1 ? 106 : 70)); ctx.font = `500 26px ${SANS}`; ctx.fillText(t1en, sx, fy + (s1 ? 142 : 106));
    ctx.font = `500 26px ${SANS}`; ctx.fillStyle = MUTE; ctx.fillText(`${dateTxt(cert.issued_at, "bn")}  ·  ${dateTxt(cert.issued_at, "en")}`, sx, fy - 26);
    seal(ctx, W / 2, fy + 20, 118, acc);
    const verify = `${ORIGIN}/competition#/verify/${cert.code}`, qx = W - 520 - 95, qs = 190;
    qr(ctx, verify, qx, fy - 40, qs);
    ctx.fillStyle = MUTE; ctx.font = `600 24px ${SANS}`; ctx.textAlign = "center"; ctx.fillText("Scan to verify  ·  যাচাই করুন", qx + qs / 2, fy + 212);
    // certificate number (the anti-fake number)
    ctx.fillStyle = INK; ctx.font = `800 34px ui-monospace,Menlo,Consolas,monospace`; spaced(ctx, "No. " + cert.code, W / 2, H - 180, 3);
    ctx.fillStyle = MUTE; ctx.font = `500 24px ${SANS}`; ctx.fillText("voiceofstartup.bd/competition  →  সনদ যাচাই  ·  Verify a certificate", W / 2, H - 138);
    return cv;
  }

  function fileName(cert) { return ("VOSB-certificate-" + String(cert.code || "") + ".png").replace(/[^A-Za-z0-9._-]/g, "_"); }
  async function open(cert, info) {
    const AC = window.VOSB_AC; if (!AC || !cert) return;
    const { esc, dialog, toast } = AC, t = (b, e) => AC.T(b, e);
    const dlg = dialog(`<button type="button" class="ac-dlg-x" data-x aria-label="${t("বন্ধ করুন", "Close")}">✕</button><h2>🎓 ${t("আপনার সনদ", "Your certificate")}</h2>
      <p class="muted cert-no">${esc(cert.code)}</p><div class="cert-stage" id="cert-stage"><div class="ac-skel" aria-hidden="true"></div></div>
      <div class="ac-acts cert-acts"><button type="button" class="btn btn-orange" data-dl disabled>⬇ ${t("ছবি ডাউনলোড (PNG)", "Download image (PNG)")}</button><button type="button" class="btn btn-outline" data-pr disabled>🖨 ${t("প্রিন্ট / PDF সেভ", "Print / Save as PDF")}</button><button type="button" class="btn btn-outline" data-x>${t("বন্ধ", "Close")}</button></div>
      <p class="cp-fine">${t("যে কেউ সনদের নম্বর বা QR কোড দিয়ে সনদটি আসল কি না যাচাই করতে পারবেন।", "Anyone can check this certificate with its number or QR code.")}</p>`);
    dlg.el.classList.add("cert-modal");
    let cv = null;
    dlg.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-x]")) return dlg.close();
      if (!cv) return;
      if (e.target.closest("[data-dl]")) cv.toBlob((b) => { if (!b) return toast(t("ডাউনলোড করা যায়নি।", "Could not create the image."), "err"); const u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = fileName(cert); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }, "image/png");
      if (e.target.closest("[data-pr]")) printIt(cv);
    });
    try {
      cv = await draw(cert, info);
      const stage = dlg.el.querySelector("#cert-stage"); if (!stage.isConnected) return;
      cv.className = "cert-canvas"; cv.setAttribute("role", "img"); cv.setAttribute("aria-label", `${cert.holder_name} — ${cert.startup_name} — ${cert.code}`);
      stage.innerHTML = ""; stage.appendChild(cv); dlg.el.querySelectorAll("[data-dl],[data-pr]").forEach((b) => (b.disabled = false));
    } catch (e) { const s = dlg.el.querySelector("#cert-stage"); if (s) s.innerHTML = `<div class="ac-msg err">${t("সনদ আঁকা যায়নি — পেজ রিফ্রেশ করে আবার চেষ্টা করুন।", "Could not draw the certificate — refresh and try again.")}</div>`; }
  }
  function printIt(cv) {
    const old = document.getElementById("cert-print"); if (old) old.remove();
    const wrap = document.createElement("div"); wrap.id = "cert-print"; const img = new Image(); img.alt = "Certificate";
    img.onload = () => { document.body.classList.add("cert-printing"); setTimeout(() => { try { window.print(); } catch (e) {} }, 60); };
    const done = () => { document.body.classList.remove("cert-printing"); wrap.remove(); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    cv.toBlob((b) => { img.src = URL.createObjectURL(b); wrap.appendChild(img); document.body.appendChild(wrap); }, "image/png");
  }
  window.VOSB_CERT = { open, draw };
})();
