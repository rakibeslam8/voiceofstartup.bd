/* Voice of Startup Bangladesh — certificate maker (National Startup Competition).
   Draws an A4-landscape certificate on a canvas (English only, Bangladesh green / red / gold), with a unique number and a QR code that opens the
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
  /* three looks: participant = green + soft gold · finalist = deep green + silver, laurel, silver ribbon · winner = gold frame, gold laurel + ribbon, warm paper */
  const SILVER = "#8e9aa7", SILVER2 = "#e3e8ed", DEEP = "#0a3d2b", GOLDD = "#9a6f12";
  const KIND = {
    participant: { l1: "CERTIFICATE", l2: "OF PARTICIPATION", acc: GREEN, frame: GREEN, line: GOLD, band: GREEN, s1: GOLD2, s2: GOLD, disc: GREEN, paper: PAPER, laurel: null, ribbon: null },
    finalist: { l1: "CERTIFICATE", l2: "OF EXCELLENCE", acc: DEEP, frame: DEEP, line: SILVER, band: SILVER, s1: SILVER2, s2: SILVER, disc: DEEP, paper: "#fbfdfc", laurel: SILVER, ribbon: [SILVER, SILVER2, "#26323d"] },
    winner: { l1: "CERTIFICATE", l2: "OF ACHIEVEMENT", acc: GOLDD, frame: "#8a6516", line: GOLD, band: GOLD, s1: GOLD2, s2: GOLD, disc: DEEP, paper: "#fffbee", laurel: GOLD, ribbon: [GOLD, GOLD2, "#3a2a00"] },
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
  function arcText(ctx, text, cx, cy, r, mid, sp, bottom) {          // text along a circle (top arc reads left→right; bottom arc stays upright)
    const ch = [...text], w = ch.map((c) => ctx.measureText(c).width + sp), tot = w.reduce((x, y) => x + y, 0) - sp;
    let a = bottom ? mid + tot / r / 2 : mid - tot / r / 2;
    ch.forEach((c, i) => { const half = w[i] / 2 / r; a += bottom ? -half : half; ctx.save(); ctx.translate(cx, cy); ctx.rotate(bottom ? a - Math.PI / 2 : a + Math.PI / 2); ctx.textAlign = "center"; ctx.fillText(c, 0, bottom ? r : -r); ctx.restore(); a += bottom ? -(w[i] / 2 / r) : w[i] / 2 / r; });
  }
  function laurel(ctx, cx, cy, R, col) {
    ctx.save(); ctx.fillStyle = col;
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
      const th = Math.PI / 2 + side * (0.75 + i * 0.2), rr = R + 20 + (i % 2 ? 4 : -2);
      ctx.save(); ctx.translate(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr); ctx.rotate(th + Math.PI / 2 + side * 0.55); ctx.beginPath(); ctx.ellipse(0, 0, 8, 23, 0, 0, 7); ctx.fill(); ctx.restore();
    }
    ctx.restore();
  }
  function seal(ctx, cx, cy, R, t) {
    if (t.laurel) laurel(ctx, cx, cy, R, t.laurel);
    const g = ctx.createRadialGradient(cx - R * .3, cy - R * .3, R * .1, cx, cy, R);
    g.addColorStop(0, t.s1); g.addColorStop(1, t.s2);
    ctx.beginPath(); const N = 48;
    for (let i = 0; i < N * 2; i++) { const a = (Math.PI / N) * i, r = i % 2 ? R * .94 : R; ctx[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
    ctx.closePath(); ctx.fillStyle = g; ctx.shadowColor = "rgba(0,0,0,.25)"; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6; ctx.fill(); ctx.shadowColor = "transparent"; ctx.shadowOffsetY = 0;
    ctx.beginPath(); ctx.arc(cx, cy, R * .86, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = "rgba(60,40,0,.35)"; ctx.stroke();           // text ring
    ctx.fillStyle = "#3a2a00"; ctx.font = `800 ${R * .115}px ${SANS}`;
    arcText(ctx, "NATIONAL STARTUP COMPETITION", cx, cy, R * .735, -Math.PI / 2, 2.2, false);
    arcText(ctx, "★  OFFICIALLY VERIFIED  ★", cx, cy, R * .735 + R * .075, Math.PI / 2, 2.2, true);
    ctx.beginPath(); ctx.arc(cx, cy, R * .56, 0, 7); ctx.fillStyle = t.disc; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = t.s1; ctx.beginPath(); ctx.arc(cx, cy, R * .5, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy - R * .12, R * .17, 0, 7); ctx.fillStyle = RED; ctx.fill();         // the red sun of the flag
    star(ctx, cx, cy - R * .12, R * .125, R * .05, 5); ctx.fillStyle = "#fff"; ctx.fill();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = `800 ${R * .2}px ${SANS}`; ctx.fillText("VOSB", cx, cy + R * .3);
  }
  function qr(ctx, text, x, y, size) {
    ctx.fillStyle = "#fff"; ctx.fillRect(x - 14, y - 14, size + 28, size + 28); ctx.strokeStyle = GOLD; ctx.lineWidth = 3; ctx.strokeRect(x - 14, y - 14, size + 28, size + 28);
    if (typeof window.qrcode !== "function") return false;
    const q = window.qrcode(0, "M"); q.addData(text); q.make(); const n = q.getModuleCount(), m = size / n;
    ctx.fillStyle = "#0b1f14"; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) ctx.fillRect(Math.round(x + c * m), Math.round(y + r * m), Math.ceil(m), Math.ceil(m));
    return true;
  }
  function guilloche(ctx, x0, y0, len, thick, col) {             // fine interlaced wave band — the classic banknote-style security pattern
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.globalAlpha = .6;
    for (let k = 0; k < 4; k++) { ctx.beginPath(); for (let x = 0; x <= len; x += 3) { const y = y0 + thick / 2 + Math.sin(x / 26 + k * Math.PI / 2) * (thick / 2 - 3) * Math.cos(x / 210 + k * .5); ctx[x ? "lineTo" : "moveTo"](x0 + x, y); } ctx.stroke(); }
    ctx.restore();
  }
  function micro(ctx, text, x, y, len, col) {                       // tiny repeated text line (hard to copy cleanly)
    ctx.save(); ctx.font = `700 12px ${SANS}`; ctx.fillStyle = col; ctx.globalAlpha = .75; ctx.textAlign = "left";
    let line = ""; while (ctx.measureText(line).width < len) line += text; ctx.rect(x, y - 16, len, 22); ctx.clip(); ctx.fillText(line, x, y); ctx.restore();
  }
  const dateTxt = (iso) => { const d = new Date(iso); if (isNaN(d)) return ""; return d.toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "long", year: "numeric" }); };

  /* English-only certificate. One clear reading order: organiser → title → name → what for → signature · seal · QR → certificate number.
     Trust marks: guilloche border, micro-text, ringed seal with laurel (finalist, winner), unique number, QR that opens the public check page. */
  async function draw(cert, info) {
    info = info || {};
    const k = KIND[cert.kind] || KIND.participant, win = cert.kind === "winner", fin = cert.kind === "finalist";
    const batchEn = cert.batch_en || "";
    await Promise.all([fonts([cert.holder_name, cert.startup_name, batchEn].join(" ")), loadLogo()]);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const ctx = cv.getContext("2d");
    ctx.textBaseline = "alphabetic"; ctx.textAlign = "center";
    ctx.fillStyle = k.paper; ctx.fillRect(0, 0, W, H);
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * .35, W / 2, H / 2, W * .62); vg.addColorStop(0, "rgba(255,255,255,0)"); vg.addColorStop(1, "rgba(184,137,42,.10)"); ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(W / 2, H / 2 + 20); ctx.globalAlpha = .026; ctx.fillStyle = k.frame;       // faint sunburst + red sun watermark
    for (let i = 0; i < 36; i++) { ctx.rotate(Math.PI / 18); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(1400, -46); ctx.lineTo(1400, 46); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = .05; ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(0, 0, 300, 0, 7); ctx.fill(); ctx.restore();
    // frame: thick coloured, thin line, guilloche band, hairline, corners
    let fs = k.frame; if (win) { const fg = ctx.createLinearGradient(0, 0, W, H); fg.addColorStop(0, "#8a6516"); fg.addColorStop(.5, "#d9b04a"); fg.addColorStop(1, "#8a6516"); fs = fg; }
    ctx.lineWidth = 18; ctx.strokeStyle = fs; ctx.strokeRect(40, 40, W - 80, H - 80);
    ctx.lineWidth = 4; ctx.strokeStyle = k.line; ctx.strokeRect(68, 68, W - 136, H - 136);
    const bt = 34, bx = 78;                                            // band thickness / offset
    guilloche(ctx, bx + 40, bx, W - 2 * (bx + 40), bt, k.band); guilloche(ctx, bx + 40, H - bx - bt, W - 2 * (bx + 40), bt, k.band);
    ctx.save(); ctx.translate(bx, H - bx - 40); ctx.rotate(-Math.PI / 2); guilloche(ctx, 0, 0, H - 2 * (bx + 40), bt, k.band); ctx.restore();
    ctx.save(); ctx.translate(W - bx, bx + 40); ctx.rotate(Math.PI / 2); guilloche(ctx, 0, 0, H - 2 * (bx + 40), bt, k.band); ctx.restore();
    ctx.lineWidth = 2; ctx.strokeStyle = k.frame; ctx.strokeRect(122, 122, W - 244, H - 244);
    corner(ctx, 122, 122, 1, 1, k.line); corner(ctx, W - 122, 122, -1, 1, k.line); corner(ctx, 122, H - 122, 1, -1, k.line); corner(ctx, W - 122, H - 122, -1, -1, k.line);
    const mt = "VOICE OF STARTUP BANGLADESH  •  NATIONAL STARTUP COMPETITION  •  AUTHENTIC  •  VERIFY ONLINE  •  ";
    micro(ctx, mt, 300, 141, W - 600, k.frame); micro(ctx, mt, 300, H - 130, W - 600, k.frame);

    // 1 — organiser
    let y = 158;
    if (logoImg) { const lh = 92, lw = logoImg.width * (lh / logoImg.height); ctx.drawImage(logoImg, W / 2 - lw / 2, y, lw, lh); y += lh; }
    ctx.fillStyle = MUTE; ctx.font = `700 28px ${SANS}`; spaced(ctx, "VOICE OF STARTUP BANGLADESH", W / 2, y + 46, 8);
    ctx.fillStyle = k.acc === GOLDD ? GREEN : k.acc; ctx.font = `700 40px ${SERIF}`; spaced(ctx, String(info.title_en || "National Startup Competition").toUpperCase(), W / 2, y + 108, 6);

    // 2 — title
    y += 246; ctx.fillStyle = k.acc; ctx.font = `800 132px ${SERIF}`; spaced(ctx, k.l1, W / 2, y, 22);
    const ty = y + 78; ctx.fillStyle = INK; ctx.font = `700 46px ${SANS}`; spaced(ctx, k.l2, W / 2, ty, 16);
    const oy = ty + 44; ctx.strokeStyle = k.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W / 2 - 360, oy); ctx.lineTo(W / 2 - 40, oy); ctx.moveTo(W / 2 + 40, oy); ctx.lineTo(W / 2 + 360, oy); ctx.stroke();
    star(ctx, W / 2, oy, 20, 8, 5); ctx.fillStyle = k.line; ctx.fill();

    // 3 — recipient
    y = oy + 80; ctx.fillStyle = MUTE; ctx.font = `600 36px ${SANS}`; ctx.fillText("This certificate is proudly presented to", W / 2, y);
    y += win || fin ? 128 : 140; const nm = String(cert.holder_name || "");
    fit(ctx, nm, W - 560, win || fin ? 140 : 150, 800, SERIF); ctx.fillStyle = INK; ctx.fillText(nm, W / 2, y);
    const nw = Math.min(W - 500, ctx.measureText(nm).width + 180); ctx.strokeStyle = k.line; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(W / 2 - nw / 2, y + 30); ctx.lineTo(W / 2 + nw / 2, y + 30); ctx.stroke();
    y += 92; ctx.fillStyle = k.acc === GOLDD ? GREEN : k.acc; const rs = `${cert.holder_role || "Founder"}  ·  ${cert.startup_name || ""}`; fit(ctx, rs, W - 640, 50, 700, SERIF); ctx.fillText(rs, W / 2, y);
    if (k.ribbon) {                                                                      // finalist (silver) / winner (gold) ribbon
      y += 30; const rw = 680, g = ctx.createLinearGradient(W / 2 - rw / 2, 0, W / 2 + rw / 2, 0); g.addColorStop(0, k.ribbon[0]); g.addColorStop(.5, k.ribbon[1]); g.addColorStop(1, k.ribbon[0]);
      ctx.fillStyle = g; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(W / 2 - rw / 2, y, rw, 66, 33); else ctx.rect(W / 2 - rw / 2, y, rw, 66); ctx.fill();
      ctx.fillStyle = k.ribbon[2]; ctx.font = `800 36px ${SERIF}`; ctx.fillText(win ? `${cert.award_en || "Winner"}${cert.rank ? "  ·  #" + cert.rank : ""}` : "Finalist  ·  Final Round", W / 2, y + 47); y += 66;
    }

    // 4 — what for (organiser named once, here)
    y += 80; ctx.fillStyle = INK; ctx.font = `500 40px ${SANS}`;
    const body = win ? `has been declared ${cert.award_en || "a Winner"} of the ${batchEn}` : fin ? `has reached the final round of the ${batchEn}` : `has successfully participated in the ${batchEn}`;
    const lines = wrap(ctx, body + ", organised by Voice of Startup Bangladesh.", W - 600); lines.forEach((t, i) => ctx.fillText(t, W / 2, y + i * 56));
    ctx.fillStyle = MUTE; ctx.font = `italic 500 32px ${SERIF}`;
    ctx.fillText(win ? "In recognition of outstanding vision, innovation and entrepreneurial excellence." : fin ? "In recognition of an outstanding entry that reached the final round." : "In recognition of entrepreneurial effort and commitment.", W / 2, y + lines.length * 56 + 4);

    // 5 — signature (left) · seal (centre) · QR (right)
    const fy = H - 372;
    const sName = String(info.signatory_name || "").trim(), sTitle = String(info.signatory_title_en || "").trim() || "Voice of Startup Bangladesh";
    const sx = 560; ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx - 260, fy + 30); ctx.lineTo(sx + 260, fy + 30); ctx.stroke();
    ctx.fillStyle = INK; let sy = fy + 78;
    if (sName) { ctx.font = `800 40px ${SERIF}`; ctx.fillText(sName, sx, sy); sy += 44; }
    ctx.font = `600 29px ${SANS}`; ctx.fillStyle = MUTE; ctx.fillText(sTitle, sx, sy);                       // title only — never the organiser name twice
    if (!/voice of startup/i.test(sTitle)) { ctx.font = `500 26px ${SANS}`; ctx.fillText("Voice of Startup Bangladesh", sx, sy + 38); }
    seal(ctx, W / 2, fy + 6, 124, k);
    const verify = `${ORIGIN}/competition#/verify/${cert.code}`, qs = 184, qx = W - 560 - qs / 2;
    qr(ctx, verify, qx, fy - 56, qs);
    ctx.fillStyle = MUTE; ctx.font = `600 24px ${SANS}`; ctx.fillText("Scan to verify", qx + qs / 2, fy + 168);

    // 6 — certificate number + issue date + verify line
    ctx.fillStyle = INK; ctx.font = `800 34px ui-monospace,Menlo,Consolas,monospace`; spaced(ctx, "No. " + cert.code, W / 2, H - 206, 3);
    ctx.fillStyle = MUTE; ctx.font = `500 26px ${SANS}`; ctx.fillText(`Issued on ${dateTxt(cert.issued_at)}   ·   Check authenticity at voiceofstartup.bd/competition`, W / 2, H - 166);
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
