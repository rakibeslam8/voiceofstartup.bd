// Voice of Startup Bangladesh — PDF files that go with e-mails (update-113): the invoice and the competition certificate.
// Free libraries only (pdf-lib, fontkit, qrcode-generator). The libraries and the font loader are handed in by index.ts, so this file has no network code of its own.
// Fonts: Noto Sans / Noto Serif (Latin) and Noto Sans Bengali, loaded once per function start. If a font cannot be loaded the PDF still works (Helvetica / Times,
// characters outside Latin are replaced by "?"), so an e-mail is never held back because of a font.

// deno-lint-ignore-file no-explicit-any
export type Deps = {
  PDFDocument: any; rgb: (r: number, g: number, b: number) => any; StandardFonts: any; fontkit: any; qrcode: any;
  font: (name: "sans" | "sansb" | "bn" | "bnb" | "serifb" | "serifi") => Promise<Uint8Array | null>;
  image: (name: "mark") => Promise<Uint8Array | null>;
};

const hex = (D: Deps, h: string) => { const n = parseInt(h.replace("#", ""), 16); return D.rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); };
const isBn = (c: string) => /[ঀ-৿]/.test(c);
const isLatin = (c: string) => /[\u0000-\u00ff\u2000-\u206f\u2212\u20ac\u2122]/.test(c);

type FontSet = { lat: any; bn: any; fallback: boolean };

async function makeFonts(D: Deps, doc: any, latin: "sans" | "sansb" | "serifb" | "serifi", bengali: "bn" | "bnb"): Promise<FontSet> {
  doc.registerFontkit(D.fontkit);
  const [l, b] = await Promise.all([D.font(latin).catch(() => null), D.font(bengali).catch(() => null)]);
  let lat: any = null, bn: any = null, fallback = false;
  try { if (l) lat = await doc.embedFont(l, { subset: true }); } catch (_) { lat = null; }
  try { if (b) bn = await doc.embedFont(b, { subset: true }); } catch (_) { bn = null; }
  if (!lat) { lat = await doc.embedFont(latin === "serifb" ? D.StandardFonts.TimesRomanBold : latin === "serifi" ? D.StandardFonts.TimesRomanItalic : latin === "sansb" ? D.StandardFonts.HelveticaBold : D.StandardFonts.Helvetica); fallback = true; }
  return { lat, bn, fallback };
}

// split text into runs: Bengali letters use the Bengali font, everything else the Latin font
function runs(F: FontSet, text: string): { t: string; f: any }[] {
  const out: { t: string; f: any }[] = [];
  const push = (t: string, f: any) => { if (!t) return; const last = out[out.length - 1]; if (last && last.f === f) last.t += t; else out.push({ t, f }); };
  for (const ch of Array.from(String(text ?? "").replace(/[\r\n\t]+/g, " "))) {
    if (isBn(ch) || ((ch === "\u200c" || ch === "\u200d") && out.length && out[out.length - 1].f === F.bn)) { if (F.bn) push(ch, F.bn); else push("?", F.lat); }
    else if (F.fallback) push(/[ -~\u00a0-\u00ff]/.test(ch) ? ch : "?", F.lat);
    else if (isLatin(ch)) push(ch, F.lat);
    else push("?", F.lat);
  }
  return out;
}
// a run that the font cannot shape or measure must never break the PDF: it falls back to "?" in the Latin font
const rw = (F: FontSet, r: { t: string; f: any }, size: number) => { try { return r.f.widthOfTextAtSize(r.t, size); } catch (_) { return F.lat.widthOfTextAtSize("?".repeat(Array.from(r.t).length), size); } };
const widthOf = (F: FontSet, text: string, size: number, sp = 0) => runs(F, text).reduce((w, r) => w + rw(F, r, size), 0) + sp * Math.max(0, Array.from(text).length - 1);
const draw1 = (page: any, F: FontSet, r: { t: string; f: any }, x: number, y: number, size: number, color: any) => {
  try { page.drawText(r.t, { x, y, size, font: r.f, color }); } catch (_) { page.drawText("?".repeat(Array.from(r.t).length), { x, y, size, font: F.lat, color }); }
};

function put(page: any, F: FontSet, text: string, x: number, y: number, size: number, color: any, align: "l" | "c" | "r" = "l", sp = 0, maxW = 0) {
  let s = size; if (maxW) while (s > 8 && widthOf(F, text, s, sp) > maxW) s -= 0.5;
  const w = widthOf(F, text, s, sp); let cx = align === "c" ? x - w / 2 : align === "r" ? x - w : x;
  if (!sp) { for (const r of runs(F, text)) { draw1(page, F, r, cx, y, s, color); cx += rw(F, r, s); } return s; }
  for (const ch of Array.from(text)) { for (const r of runs(F, ch)) { draw1(page, F, r, cx, y, s, color); cx += rw(F, r, s); } cx += sp; }
  return s;
}
function wrap(F: FontSet, text: string, size: number, maxW: number): string[] {
  const words = String(text ?? "").replace(/\s+/g, " ").trim().split(" "), lines: string[] = []; let cur = "";
  for (const w of words) { const t = cur ? cur + " " + w : w; if (widthOf(F, t, size) <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
  if (cur) lines.push(cur); return lines;
}

const bdt = (n: unknown) => { const v = Math.round(Number(n || 0) * 100) / 100; return "BDT " + v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }); };
const fdate = (d: string) => { const t = new Date(d); return isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" }); };
const METHODS: Record<string, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", bank: "Bank transfer", coupon: "Coupon" };

export type InvoiceData = { invoice_no: string; bill_name: string | null; bill_email: string | null; bill_org: string | null; ref_no: string | null;
  lines: { d?: string; s?: string; q?: number; u?: number; a?: number }[] | null; subtotal: number | string; discount: number | string; discount_note: string | null;
  total: number | string; method: string | null; trx_id: string | null; paid_at: string };

/* ---------------------------------------------------------------------- INVOICE (A4 portrait) */
export async function invoicePdf(D: Deps, inv: InvoiceData): Promise<Uint8Array> {
  const doc = await D.PDFDocument.create();
  doc.setTitle("Invoice " + inv.invoice_no); doc.setAuthor("Voice of Startup Bangladesh"); doc.setCreator("voiceofstartup.bd"); doc.setSubject("Invoice");
  const R = await makeFonts(D, doc, "sans", "bn"), B = await makeFonts(D, doc, "sansb", "bnb");
  const W = 595.28, H = 841.89, M = 46, c = (h: string) => hex(D, h);
  const INK = c("#1d1d1b"), MUTE = c("#6b6b66"), ORANGE = c("#d9570c"), GREEN = c("#137a3a"), LINE = c("#e3e3df"), SOFT = c("#fff5ee");
  let page = doc.addPage([W, H]); let y = H - M;
  let mark: any = null; try { const b = await D.image("mark"); if (b) mark = await doc.embedPng(b); } catch (_) { mark = null; }

  // header: mark + name on the left, INVOICE + number on the right
  let tx = M; if (mark) { page.drawImage(mark, { x: M, y: y - 34, width: 34, height: 34 }); tx = M + 44; }
  put(page, B, "Voice of Startup Bangladesh", tx, y - 14, 14, INK); put(page, R, "Bangladesh Startup & Business News", tx, y - 28, 8.5, MUTE);
  put(page, B, "INVOICE", W - M, y - 12, 10, ORANGE, "r", 2.2);
  put(page, B, inv.invoice_no, W - M, y - 30, 17, INK, "r");
  y -= 54;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 2, color: ORANGE });
  y -= 24;
  const free = Number(inv.total || 0) <= 0; // coupon covered everything: no "paid" wording
  put(page, R, free ? "Date" : "Date of payment", M, y, 8.5, MUTE); put(page, B, fdate(inv.paid_at), M, y - 13, 11, INK);
  // PAID stamp
  const sx = W - M - 70; page.drawRectangle({ x: sx, y: y - 22, width: 70, height: 30, borderColor: GREEN, borderWidth: 2, color: undefined, opacity: 0, borderOpacity: 1 });
  put(page, B, free ? "FREE" : "PAID", sx + 35, y - 12, 15, GREEN, "c", 2);
  y -= 46;

  // billed to / issued by
  const colW = (W - 2 * M - 20) / 2;
  put(page, R, "BILLED TO", M, y, 8, MUTE, "l", 1.2); put(page, R, "ISSUED BY", M + colW + 20, y, 8, MUTE, "l", 1.2);
  let by = y - 15; put(page, B, inv.bill_name || "", M, by, 11.5, INK, "l", 0, colW); by -= 14;
  if (inv.bill_org) { put(page, R, inv.bill_org, M, by, 10, INK, "l", 0, colW); by -= 13; }
  put(page, R, inv.bill_email || "", M, by, 9.5, MUTE, "l", 0, colW);
  let iy = y - 15; put(page, B, "Voice of Startup Bangladesh", M + colW + 20, iy, 11.5, INK); iy -= 14;
  put(page, R, "www.voiceofstartup.bd", M + colW + 20, iy, 10, MUTE); iy -= 13; put(page, R, "editor@voiceofstartup.bd", M + colW + 20, iy, 10, MUTE);
  y = Math.min(by, iy) - 28;

  // items
  const qx = W - M - 130, ax = W - M, dw = qx - M - 30;
  const head = () => { put(page, B, "DESCRIPTION", M, y, 8, MUTE, "l", 1); put(page, B, "QTY", qx, y, 8, MUTE, "c", 1); put(page, B, "AMOUNT", ax, y, 8, MUTE, "r", 1); y -= 7; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1.2, color: INK }); y -= 17; };
  head();
  for (const l of (Array.isArray(inv.lines) ? inv.lines : []).slice(0, 14)) {
    const q = Number(l.q || 1), sub = [l.s || "", q > 1 ? `${bdt(l.u)} each` : ""].filter(Boolean).join(" · ");
    const dl = wrap(B, String(l.d || ""), 10.5, dw), sl = sub ? wrap(R, sub, 8.5, dw) : [];
    const need = dl.length * 13 + sl.length * 11 + 14;
    if (y - need < M + 150) { page = doc.addPage([W, H]); y = H - M; head(); }
    let ly = y; for (const t of dl) { put(page, B, t, M, ly, 10.5, INK); ly -= 13; } for (const t of sl) { put(page, R, t, M, ly + 1, 8.5, MUTE); ly -= 11; }
    put(page, R, String(q), qx, y, 10.5, INK, "c"); put(page, B, bdt(l.a), ax, y, 10.5, INK, "r");
    y = ly - 4; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE }); y -= 15;
  }
  y -= 2;
  const row = (label: string, val: string) => { put(page, R, label, ax - 130, y, 10, MUTE, "r"); put(page, B, val, ax, y, 10.5, INK, "r"); y -= 18; };
  row("Subtotal", bdt(inv.subtotal));
  if (Number(inv.discount || 0) > 0) row(inv.discount_note ? `Discount (${inv.discount_note})` : "Discount", "- " + bdt(inv.discount));
  y -= 10; page.drawRectangle({ x: ax - 250, y: y - 9, width: 250, height: 28, color: SOFT }); page.drawLine({ start: { x: ax - 250, y: y + 19 }, end: { x: ax, y: y + 19 }, thickness: 1.6, color: ORANGE });
  put(page, B, free ? "Total to pay" : "Total paid", ax - 140, y + 1, 11.5, INK, "r"); put(page, B, bdt(inv.total), ax - 10, y + 1, 13, INK, "r"); y -= 44;

  // payment details
  const pay = [["Payment method", inv.method ? (METHODS[String(inv.method).toLowerCase()] || inv.method) : ""], ["Transaction ID", inv.trx_id || ""], [free ? "Confirmed on" : "Paid on", fdate(inv.paid_at)], ["Reference", inv.ref_no || ""]].filter((x) => x[1]);
  if (pay.length) {
    put(page, R, free ? "ORDER DETAILS" : "PAYMENT DETAILS", M, y, 8, MUTE, "l", 1.2); y -= 15;
    for (const [k, v] of pay) { put(page, R, k, M, y, 9.5, MUTE); put(page, B, v, M + 110, y, 10, INK, "l", 0, W - 2 * M - 110); y -= 15; }
  }
  y -= 14;
  for (const t of wrap(R, "This invoice was generated automatically and is valid without a signature. All amounts are in Bangladeshi Taka (BDT). If you notice a mistake in the details above, write to editor@voiceofstartup.bd and we will correct it.", 8.5, W - 2 * M)) { put(page, R, t, M, y, 8.5, MUTE); y -= 12; }
  put(page, R, "Voice of Startup Bangladesh  ·  www.voiceofstartup.bd  ·  editor@voiceofstartup.bd", W / 2, M - 14, 8, MUTE, "c");
  return await doc.save();
}

/* ---------------------------------------------------------------------- CERTIFICATE (A4 landscape) */
export type CertData = { code: string; kind: string; holder_name: string; holder_role: string | null; startup_name: string | null; award_en: string | null; rank: number | null; issued_at: string; batch_en: string };
export type CertInfo = { title_en?: string; signatory_name?: string; signatory_title_en?: string };

const LOOKS: Record<string, { l2: string; acc: string; frame: string; line: string; band: string; paper: string; ribbon: [string, string] | null; laurel: boolean }> = {
  participant: { l2: "OF PARTICIPATION", acc: "#0b6b3a", frame: "#0b6b3a", line: "#b8892a", band: "#0b6b3a", paper: "#fffdf6", ribbon: null, laurel: false },
  finalist: { l2: "OF EXCELLENCE", acc: "#0a3d2b", frame: "#0a3d2b", line: "#8e9aa7", band: "#8e9aa7", paper: "#fbfdfc", ribbon: ["#8e9aa7", "#26323d"], laurel: true },
  winner: { l2: "OF ACHIEVEMENT", acc: "#9a6f12", frame: "#8a6516", line: "#b8892a", band: "#b8892a", paper: "#fffbee", ribbon: ["#b8892a", "#3a2a00"], laurel: true },
};

export async function certificatePdf(D: Deps, cert: CertData, info: CertInfo, origin: string): Promise<Uint8Array> {
  const doc = await D.PDFDocument.create();
  doc.setTitle("Certificate " + cert.code); doc.setAuthor("Voice of Startup Bangladesh"); doc.setCreator("voiceofstartup.bd"); doc.setSubject("Certificate");
  const SB = await makeFonts(D, doc, "sansb", "bnb"), SR = await makeFonts(D, doc, "sans", "bn"), SF = await makeFonts(D, doc, "serifb", "bnb"), SI = await makeFonts(D, doc, "serifi", "bn");
  const W = 841.89, H = 595.28, c = (h: string) => hex(D, h);
  const k = LOOKS[cert.kind] || LOOKS.participant, win = cert.kind === "winner", fin = cert.kind === "finalist";
  const INK = c("#1d2a22"), MUTE = c("#5b665f"), GREEN = c("#0b6b3a"), RED = c("#d8262b"), GOLD = c("#b8892a");
  const page = doc.addPage([W, H]);
  let mark: any = null; try { const b = await D.image("mark"); if (b) mark = await doc.embedPng(b); } catch (_) { mark = null; }
  const Y = (t: number) => H - t;                                   // measure from the top
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: c(k.paper) });
  page.drawCircle({ x: W / 2, y: H / 2 - 6, size: 108, color: RED, opacity: 0.05 });
  // frame: thick coloured, thin line, wave band, hairline
  page.drawRectangle({ x: 14, y: 14, width: W - 28, height: H - 28, borderColor: c(k.frame), borderWidth: 6.5, opacity: 0, borderOpacity: 1 });
  page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: c(k.line), borderWidth: 1.4, opacity: 0, borderOpacity: 1 });
  const wave = (x0: number, y0: number, len: number, vertical: boolean) => {
    for (const ph of [0, Math.PI]) {
      let d = ""; for (let i = 0; i <= 160; i++) { const t = (i / 160) * len, o = 6 * Math.sin((t / len) * Math.PI * 34 + ph); d += (i ? "L" : "M") + (vertical ? (x0 + 6 + o) : (x0 + t)).toFixed(2) + " " + (vertical ? (y0 + t) : (y0 + 6 + o)).toFixed(2) + " "; }
      page.drawSvgPath(d, { x: 0, y: H, borderColor: c(k.band), borderWidth: 0.8, borderOpacity: 0.85 });
    }
  };
  wave(48, 28, W - 96, false); wave(48, H - 40, W - 96, false); wave(28, 48, H - 96, true); wave(W - 40, 48, H - 96, true);
  page.drawRectangle({ x: 44, y: 44, width: W - 88, height: H - 88, borderColor: c(k.frame), borderWidth: 0.8, opacity: 0, borderOpacity: 1 });
  for (const [cx, cy] of [[44, 44], [W - 44, 44], [44, H - 44], [W - 44, H - 44]] as number[][]) { /* corner dots */ page.drawCircle({ x: cx, y: cy, size: 3.2, color: c(k.line) }); }
  const accent = k.acc === "#9a6f12" ? GREEN : c(k.acc);

  // 1 — organiser
  if (mark) page.drawImage(mark, { x: W / 2 - 15, y: Y(78), width: 30, height: 30 });
  put(page, SB, "VOICE OF STARTUP BANGLADESH", W / 2, Y(92), 9.5, MUTE, "c", 2.6);
  put(page, SF, String(info.title_en || "National Startup Competition").toUpperCase(), W / 2, Y(110), 12.5, accent, "c", 2, W - 160);
  // 2 — title
  put(page, SF, "CERTIFICATE", W / 2, Y(160), 40, c(k.acc), "c", 8);
  put(page, SB, k.l2, W / 2, Y(182), 14, INK, "c", 5.5);
  const ly = Y(196); page.drawLine({ start: { x: W / 2 - 130, y: ly }, end: { x: W / 2 - 16, y: ly }, thickness: 1.1, color: c(k.line) }); page.drawLine({ start: { x: W / 2 + 16, y: ly }, end: { x: W / 2 + 130, y: ly }, thickness: 1.1, color: c(k.line) });
  page.drawSvgPath("M0 -7 L2 -2.4 L7 -2.2 L3.1 0.9 L4.4 5.8 L0 3 L-4.4 5.8 L-3.1 0.9 L-7 -2.2 L-2 -2.4 Z", { x: W / 2, y: ly, color: c(k.line) });
  // 3 — recipient
  put(page, SR, "This certificate is proudly presented to", W / 2, Y(228), 12, MUTE, "c");
  const nm = String(cert.holder_name || "");
  const used = put(page, SF, nm, W / 2, Y(268), 40, INK, "c", 0, W - 200);
  const nw = Math.min(W - 180, widthOf(SF, nm, used) + 70); page.drawLine({ start: { x: W / 2 - nw / 2, y: Y(278) }, end: { x: W / 2 + nw / 2, y: Y(278) }, thickness: 1.1, color: c(k.line) });
  put(page, SF, `${cert.holder_role || "Founder"}  ·  ${cert.startup_name || ""}`, W / 2, Y(300), 15, accent, "c", 0, W - 220);
  let t = 328;
  if (k.ribbon) {
    const rw = 250, rh = 22; page.drawRectangle({ x: W / 2 - rw / 2, y: Y(312 + rh), width: rw, height: rh, color: c(k.ribbon[0]) });
    put(page, SF, win ? `${cert.award_en || "Winner"}${cert.rank ? "  ·  #" + cert.rank : ""}` : "Finalist  ·  Final Round", W / 2, Y(312 + 15), 12, c(k.ribbon[1]), "c", 0, rw - 20); t = 352;
  }
  // 4 — what for
  const bt = String(cert.batch_en || "");
  const body = win ? `has been declared ${cert.award_en || "a Winner"} of the ${bt}` : fin ? `has reached the final round of the ${bt}` : `has successfully participated in the ${bt}`;
  const lines = wrap(SR, body + ", organised by Voice of Startup Bangladesh.", 13, W - 240);
  lines.forEach((s, i) => put(page, SR, s, W / 2, Y(t + i * 17), 13, INK, "c"));
  put(page, SI, win ? "In recognition of outstanding vision, innovation and entrepreneurial excellence." : fin ? "In recognition of an outstanding entry that reached the final round." : "In recognition of entrepreneurial effort and commitment.", W / 2, Y(t + lines.length * 17 + 4), 10.5, MUTE, "c", 0, W - 200);
  // 5 — signature · seal · QR
  const fy = 452, sName = String(info.signatory_name || "").trim(), sTitle = String(info.signatory_title_en || "").trim() || "Voice of Startup Bangladesh";
  const sx = 200; page.drawLine({ start: { x: sx - 92, y: Y(fy) }, end: { x: sx + 92, y: Y(fy) }, thickness: 0.8, color: INK });
  let sy = fy + 16; if (sName) { put(page, SF, sName, sx, Y(sy), 13, INK, "c", 0, 190); sy += 14; }
  put(page, SB, sTitle, sx, Y(sy), 9.5, MUTE, "c", 0, 190);
  if (!/voice of startup/i.test(sTitle)) put(page, SR, "Voice of Startup Bangladesh", sx, Y(sy + 12), 8.5, MUTE, "c");
  const scx = W / 2, scy = Y(448), SR_ = 38;                            // seal
  page.drawCircle({ x: scx, y: scy, size: SR_, color: c(k.laurel ? k.band : "#0b6b3a") }); page.drawCircle({ x: scx, y: scy, size: SR_ - 4, borderColor: c("#e6c36a"), borderWidth: 1.1, opacity: 0, borderOpacity: 1 });
  page.drawCircle({ x: scx, y: scy, size: SR_ - 10, color: c(k.laurel ? "#0a3d2b" : "#0b6b3a") });
  page.drawSvgPath("M0 -15 L4.4 -4.8 L15.6 -4.6 L6.7 2.1 L9.9 12.7 L0 6.5 L-9.9 12.7 L-6.7 2.1 L-15.6 -4.6 L-4.4 -4.8 Z", { x: scx, y: scy + 5, color: c("#e6c36a") });
  put(page, SB, "VOSB", scx, scy - 20, 8.5, c("#ffffff"), "c", 1);
  const verify = `${origin}/competition#/verify/${cert.code}`, qs = 62, qx = W - 200 - qs / 2, qy = Y(fy + 8) - qs + 0;
  try {
    const q = D.qrcode(0, "M"); q.addData(verify); q.make(); const n = q.getModuleCount(), m = qs / n;
    page.drawRectangle({ x: qx - 3, y: qy - 3, width: qs + 6, height: qs + 6, color: c("#ffffff") });
    for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (q.isDark(r, col)) page.drawRectangle({ x: qx + col * m, y: qy + qs - (r + 1) * m, width: m + 0.15, height: m + 0.15, color: c("#111111") });
    put(page, SB, "Scan to verify", qx + qs / 2, qy - 13, 8, MUTE, "c");
  } catch (_) { /* the number below still lets anyone check it */ }
  // 6 — number, date, verify line
  put(page, SB, "No. " + cert.code, W / 2, Y(H - 70), 12, INK, "c", 1.4);
  put(page, SR, `Issued on ${fdate(cert.issued_at)}   ·   Check authenticity at voiceofstartup.bd/competition`, W / 2, Y(H - 56), 9, MUTE, "c");
  return await doc.save();
}
