// Voice of Startup Bangladesh — comp-mail (Supabase Edge Function)
// Sends the e-mail copy of member notices: National Startup Competition updates (kind comp), monthly-subscription notices (sub),
// the welcome e-mail (welcome), PR order / payment notices (order), company-directory / account notices (company),
// updates the owner sends from Admin → Mail center (update), invoices after a verified payment (invoice, update-110) and alerts to the owner (admin, update-112).
// PDF copies (update-113): an invoice mail carries the invoice as a PDF, a certificate mail carries each certificate as a PDF (see pdf.ts).
// The PDF libraries are loaded only when a PDF is needed, so a problem there can never stop the other e-mails; the mail then goes out without the PDF and says so in its note.
// Outreach (update-199, 25 Dec 2026): kinds outreach / outreach_fast are letters to pasted outside addresses sent from Admin → Mail center (plain letter look, clickable links, a "stop mail from us" link and a List-Unsubscribe header).
// The database queues one row per person in comp_mail_outbox (trigger on notifications; update-101); this function sends the queue.
// Callers: pg_cron (every minute, only when something is queued; x-cron-secret checked in the database vault) or the signed-in owner
// ("Send a test e-mail to me" / "Send now" in Admin → Competition → Updates).
// Uses the SAME e-mail secrets as the newsletter: BREVO_API_KEY (or RESEND_API_KEY), MAIL_FROM, optional MAIL_REPLY_TO, DAILY_LIMIT (one shared 24-hour limit for all mail), ADMIN_EMAIL, SITE_ORIGIN.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { certificatePdf, invoicePdf, type Deps, type InvoiceData } from "./pdf.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") || "rakib@voiceofstartup.bd").toLowerCase();
const ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGIN = (Deno.env.get("SITE_ORIGIN") || "https://www.voiceofstartup.bd").replace(/\/+$/, "");
const CORS = { "Access-Control-Allow-Origin": "https://www.voiceofstartup.bd", "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const DAILY = Math.max(0, parseInt(Deno.env.get("DAILY_LIMIT") || "0", 10) || 0);

function parseFrom(from: string) { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from || ""); return m ? { name: m[1].trim(), email: m[2].trim() } : { name: "", email: String(from || "").trim() }; }
const safeLink = (l: string | null, fb = "/competition#/my") => { const s = String(l || ""); return /^\/[A-Za-z0-9\/_#?=&.-]{0,200}$/.test(s) ? ORIGIN + s : ORIGIN + fb; };

// One look for every kind of member e-mail. The text itself (title + message) is written in the database (update-105 / update-106); e-mails are English only.
type Look = { tag: string; btnEn: string; btnBn: string; link: string; footEn: string; footBn: string; subject: string };
const LOOK: Record<string, Look> = {
  comp: { tag: "National Startup Competition", btnEn: "Open My competition", btnBn: "আমার প্রতিযোগিতা খুলুন", link: "/competition#/my", subject: "Competition update",
    footEn: "You are receiving this because you joined the National Startup Competition on voiceofstartup.bd. You can also see every update in <b>My competition</b> after you sign in.", footBn: "" },
  sub: { tag: "Monthly subscription", btnEn: "Open My subscription", btnBn: "আমার সাবস্ক্রিপশন খুলুন", link: "/pr#subs", subject: "Subscription notice",
    footEn: "You are receiving this because you have a monthly subscription on voiceofstartup.bd. You can also see every notice in <b>My subscription</b> and in the bell after you sign in.", footBn: "" },
  update: { tag: "Update", btnEn: "Read more", btnBn: "বিস্তারিত দেখুন", link: "/account", subject: "News from Voice of Startup Bangladesh",
    footEn: "You are receiving this because you are a member of voiceofstartup.bd.", footBn: "আপনি voiceofstartup.bd-এর সদস্য, তাই এই ই-মেইল পাঠানো হয়েছে।" },
  welcome: { tag: "Welcome", btnEn: "Open my account", btnBn: "আমার অ্যাকাউন্ট খুলুন", link: "/account", subject: "Welcome to Voice of Startup Bangladesh",
    footEn: "You are receiving this once because you created an account on voiceofstartup.bd.", footBn: "আপনি voiceofstartup.bd-তে অ্যাকাউন্ট খুলেছেন, তাই এই ই-মেইল একবার পাঠানো হলো।" },
  order: { tag: "Your order", btnEn: "Open my orders", btnBn: "আমার অর্ডার খুলুন", link: "/pr#orders", subject: "Update on your order",
    footEn: "You are receiving this because of your order or payment on voiceofstartup.bd. Every update is also in <b>My orders</b> and in the bell after you sign in.", footBn: "voiceofstartup.bd-তে আপনার অর্ডার বা পেমেন্টের কারণে এই ই-মেইল পাঠানো হয়েছে। সব আপডেট সাইন ইন করে “আমার অর্ডার”-এও দেখা যাবে।" },
  company: { tag: "Company directory & account", btnEn: "Open my account", btnBn: "আমার অ্যাকাউন্ট খুলুন", link: "/account", subject: "Update on your account",
    footEn: "You are receiving this because of your company or account activity on voiceofstartup.bd. Every update is also in <b>My account</b> and in the bell after you sign in.", footBn: "voiceofstartup.bd-তে আপনার কোম্পানি বা অ্যাকাউন্টের কারণে এই ই-মেইল পাঠানো হয়েছে। সব আপডেট সাইন ইন করে “আমার অ্যাকাউন্ট”-এও দেখা যাবে।" },
};
LOOK.invoice = { tag: "Invoice", btnEn: "Open my account", btnBn: "আমার অ্যাকাউন্ট খুলুন", link: "/account", subject: "Your invoice",
  footEn: "You are receiving this invoice because of a payment on voiceofstartup.bd. Please keep it as your record of payment.", footBn: "" };
LOOK.admin = { tag: "Admin alert", btnEn: "Open the admin panel", btnBn: "অ্যাডমিন প্যানেল খুলুন", link: "/admin#/today", subject: "Admin alert",
  footEn: "This is an automatic message for the site owner. You can switch admin e-mails off in Admin → Mail center → Edit e-mails.", footBn: "" };
LOOK.outreach = { tag: "", btnEn: "", btnBn: "", link: "/", subject: "News from Voice of Startup Bangladesh", footEn: "", footBn: "" };
LOOK.outreach_fast = LOOK.outreach;
const isOut = (k?: string | null) => k === "outreach" || k === "outreach_fast";
const lookOf = (k?: string | null) => LOOK[String(k || "")] || LOOK.comp;

// Professional signature shown under every member e-mail (text only, no images, so it looks the same in every mail app).
// Only the public contact address (editor@) is used — see claude/public-contact-emails.md.
const SIG_HTML = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;border-top:2px solid #ff7522;width:100%"><tr><td style="padding-top:14px;font-family:Arial,Helvetica,sans-serif">
    <div style="font-size:15px;font-weight:700;color:#111;line-height:1.3">Voice of Startup Bangladesh</div>
    <div style="font-size:13px;color:#555;line-height:1.5;margin-top:2px">Bangladesh Startup &amp; Business News</div>
    <div style="font-size:12px;color:#888;line-height:1.5">Verified insights · Funding updates · Founder stories</div>
    <div style="font-size:13px;line-height:1.7;margin-top:8px;color:#333"><a href="https://www.voiceofstartup.bd" style="color:#d9570c;text-decoration:none;font-weight:600">www.voiceofstartup.bd</a> &nbsp;·&nbsp; <a href="mailto:editor@voiceofstartup.bd" style="color:#d9570c;text-decoration:none">editor@voiceofstartup.bd</a></div>
    <div style="font-size:12px;line-height:1.7;color:#888"><a href="https://www.facebook.com/voiceofstartupbd" style="color:#666;text-decoration:none">Facebook</a> &nbsp;|&nbsp; <a href="https://www.linkedin.com/company/voiceofstartupbd/" style="color:#666;text-decoration:none">LinkedIn</a> &nbsp;|&nbsp; <a href="https://www.youtube.com/@voiceofstartup-bd/" style="color:#666;text-decoration:none">YouTube</a> &nbsp;|&nbsp; <a href="https://www.instagram.com/voiceofstartupbd/" style="color:#666;text-decoration:none">Instagram</a></div>
  </td></tr></table>`;

// Plain text -> real HTML paragraphs / lists. Some mail apps (Zoho) ignore the CSS "white-space: pre-line", so line breaks must be real tags.
function textHtml(text: string, color: string, size = 15, fmt: (s: string) => string = esc): string {
  const P = `margin:0 0 14px;font-size:${size}px;line-height:1.65;color:${color}`;
  const out: string[] = []; let para: string[] = [], list: string[] = [], ord = false;
  const flushP = () => { if (para.length) { out.push(`<p style="${P}">${para.map(fmt).join("<br>")}</p>`); para = []; } };
  const flushL = () => { if (list.length) { const t = ord ? "ol" : "ul"; out.push(`<${t} style="margin:0 0 14px;padding-left:22px;font-size:${size}px;line-height:1.65;color:${color}">${list.map((x) => `<li style="margin:0 0 5px">${fmt(x)}</li>`).join("")}</${t}>`); list = []; } };
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    const ln = raw.trim();
    if (!ln) { flushP(); flushL(); continue; }
    const b = /^[•*-]\s+(.*)$/.exec(ln), n = /^[0-9]+[.)]\s+(.*)$/.exec(ln), m = b || n;
    if (m) { flushP(); const isO = !!n; if (list.length && isO !== ord) flushL(); ord = isO; list.push(m[1]); }
    else { flushL(); para.push(ln); }
  }
  flushP(); flushL();
  return out.join("");
}

// "Related links" under every e-mail: topic pages of the site (full links, text only). [English label, Bangla label, site path]
type Rel = [string, string, string];
const REL: Record<string, Rel[]> = {
  comp: [["National Startup Competition", "জাতীয় স্টার্টআপ প্রতিযোগিতা", "/competition"], ["Funding and startup news", "ফান্ডিং ও স্টার্টআপ সংবাদ", "/funding"], ["Talk to our team", "আমাদের টিমের সাথে কথা বলুন", "/contact"]],
  pr: [["PR and promotion services", "PR ও প্রচার সেবা", "/pr"], ["Latest startup news", "সর্বশেষ স্টার্টআপ সংবাদ", "/news"], ["Talk to our team", "আমাদের টিমের সাথে কথা বলুন", "/contact"]],
  company: [["Startup directory", "স্টার্টআপ ডিরেক্টরি", "/companies"], ["List your company", "আপনার কোম্পানি লিস্ট করুন", "/list-your-company"], ["Funding and startup news", "ফান্ডিং ও স্টার্টআপ সংবাদ", "/funding"], ["Talk to our team", "আমাদের টিমের সাথে কথা বলুন", "/contact"]],
  welcome: [["Latest startup news", "সর্বশেষ স্টার্টআপ সংবাদ", "/news"], ["Funding updates", "ফান্ডিং আপডেট", "/funding"], ["Founder stories", "ফাউন্ডার স্টোরি", "/founder-stories"], ["List your company", "আপনার কোম্পানি লিস্ট করুন", "/list-your-company"], ["National Startup Competition", "জাতীয় স্টার্টআপ প্রতিযোগিতা", "/competition"]],
  general: [["Latest startup news", "সর্বশেষ স্টার্টআপ সংবাদ", "/news"], ["Startup directory", "স্টার্টআপ ডিরেক্টরি", "/companies"], ["Promote with us", "আমাদের সাথে প্রচার করুন", "/pr"]],
};
function relatedFor(kind: string | null | undefined, path: string | null | undefined): string {
  const p = String(path || "").split("#")[0].split("?")[0];
  const k = String(kind || "");
  let set = "general";
  if (k === "comp") set = "comp"; else if (k === "sub" || k === "order") set = "pr"; else if (k === "company") set = "company"; else if (k === "welcome") set = "welcome";
  else if (p.startsWith("/pr")) set = "pr"; else if (p.startsWith("/competition")) set = "comp"; else if (p === "/account" || p.startsWith("/list-your-company") || p.startsWith("/companies")) set = "company";
  return set;
}
function relatedHtml(set: string, skipPath: string | null | undefined, bn = false): string {
  const skip = String(skipPath || "").split("#")[0].split("?")[0];
  const items = (REL[set] || REL.general).filter((r) => r[2] !== skip);
  if (!items.length) return "";
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0;width:100%"><tr><td style="padding-top:12px;border-top:1px solid #e5e5e5;font-family:Arial,Helvetica,'Noto Sans Bengali',sans-serif">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#777;margin:0 0 6px">${bn ? "সম্পর্কিত লিংক" : "Related links"}</div>
    <div style="font-size:14px;line-height:1.9">${items.map((r) => `<a href="${esc(ORIGIN + r[2])}" style="color:#d9570c;text-decoration:none">&rarr; ${esc(bn ? r[1] : r[0])}</a>`).join("<br>")}</div>
  </td></tr></table>`;
}

function page(m: { subject_en?: string | null; subject_bn?: string | null; body_en?: string | null; body_bn?: string | null; link?: string | null; kind?: string | null }) {
  // English only: every member e-mail is one clean English block (the Bangla text stays on the site and in the bell).
  const L = lookOf(m.kind);
  const title = m.subject_en || m.subject_bn || "", body = m.body_en || m.body_bn || "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:580px;margin:auto;padding:22px;color:#111">
  <p style="margin:0 0 14px;font-size:12px;letter-spacing:.08em;color:#777;text-transform:uppercase">Voice of Startup Bangladesh · ${esc(L.tag)}</p>
  <h2 style="margin:0 0 12px;font-size:19px;line-height:1.35;color:#111">${esc(title)}</h2>
  ${body ? textHtml(body, "#333") : ""}
  ${m.kind === "admin" ? "" : SIG_HTML}
  <p style="margin:22px 0 6px"><a href="${esc(safeLink(m.link || null, L.link))}" style="background:#ff7522;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;display:inline-block">${esc(L.btnEn)}</a></p>
  ${m.kind === "admin" ? "" : relatedHtml(relatedFor(m.kind, m.link), m.link || L.link)}
  <p style="margin:22px 0 0;font-size:12px;color:#888;line-height:1.5">${L.footEn}</p></div>`;
}

// ---- Outreach letter (update-199): the owner's own words, links made clickable, signature, and a clear way to stop ----
const linkEsc = (t: string) => String(t ?? "").split(/(https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+)/g).map((part, i) => {
  if (i % 2 === 0) return esc(part);
  const m = /^(.*?)([.,;:!?)]*)$/.exec(part) as RegExpExecArray, u = m[1], tail = m[2];
  return `<a href="${esc(u)}" style="color:#d9570c">${esc(u)}</a>${esc(tail)}`;
}).join("");
const optOutUrl = (id: string) => `${ORIGIN}/unsubscribe?m=${encodeURIComponent(id)}`;
function outreachPage(m: { id: string; body_en?: string | null; body_bn?: string | null }) {
  const body = m.body_en || m.body_bn || "", url = esc(optOutUrl(m.id));
  return `<div style="font-family:Arial,Helvetica,'Noto Sans Bengali',sans-serif;max-width:580px;margin:auto;padding:22px;color:#111">
  ${textHtml(body, "#222", 15, linkEsc)}
  ${SIG_HTML}
  <p style="margin:22px 0 0;font-size:12px;color:#888;line-height:1.6">আপনার ব্যবসার সম্ভাব্য আগ্রহের কথা ভেবে এই ইমেইলটি পাঠানো হয়েছে। এ ধরনের ইমেইল আর না পেতে চাইলে <a href="${url}" style="color:#888">এখানে ক্লিক করুন</a> অথবা এই ইমেইলের উত্তরে STOP লিখুন।<br>You are receiving this message because your business may be interested in what we do. If you do not want e-mails like this, <a href="${url}" style="color:#888">click here to stop</a> or reply STOP.</p></div>`;
}

// ---- Invoice e-mail (update-110): the written text comes from the outbox row, the table from the invoices row ----
type InvLine = { d?: string; s?: string; q?: number; u?: number; a?: number };
type Inv = { invoice_no: string; bill_name: string | null; bill_email: string | null; bill_org: string | null; ref_no: string | null; lines: InvLine[] | null;
  subtotal: number | string; discount: number | string; discount_note: string | null; total: number | string; method: string | null; trx_id: string | null; paid_at: string };
const bdt = (n: unknown) => { const v = Math.round(Number(n || 0) * 100) / 100; return "BDT " + v.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }); };
const fdate = (d: string) => { const t = new Date(d); return isNaN(t.getTime()) ? "" : t.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dhaka" }); };
const METHODS: Record<string, string> = { bkash: "bKash", nagad: "Nagad", rocket: "Rocket", bank: "Bank transfer", coupon: "Coupon" };
const invBtn = (link: string | null) => { const p = String(link || ""); return p.startsWith("/pr#orders") ? "Open my orders" : p.startsWith("/pr#subs") ? "Open my subscription" : p.startsWith("/competition") ? "Open My competition" : "Open my account"; };

function invoiceHtml(inv: Inv): string {
  const F = "font-family:Arial,Helvetica,sans-serif";
  const td = (extra: string) => `style="padding:11px 10px;border-bottom:1px solid #eee;${F};font-size:14px;color:#111;line-height:1.45;vertical-align:top;${extra}"`;
  const lines = (Array.isArray(inv.lines) ? inv.lines : []).slice(0, 12);
  const rows = lines.map((l) => {
    const q = Number(l.q || 1), sub = [l.s || "", q > 1 ? `${bdt(l.u)} each` : ""].filter(Boolean).join(" · ");
    return `<tr><td ${td("")}>${esc(l.d || "")}${sub ? `<div style="font-size:12px;color:#777;margin-top:3px;line-height:1.5">${esc(sub)}</div>` : ""}</td><td align="center" ${td("white-space:nowrap")}>${esc(q)}</td><td align="right" ${td("white-space:nowrap;font-weight:700")}>${bdt(l.a)}</td></tr>`;
  }).join("");
  const tot = (label: string, val: string, strong = false) => `<tr><td colspan="2" align="right" style="padding:${strong ? "12px" : "6px"} 10px;${F};font-size:${strong ? 15 : 13}px;color:${strong ? "#111" : "#555"};${strong ? "font-weight:700;background:#fff5ee;border-top:2px solid #ff7522;" : ""}">${label}</td><td align="right" style="padding:${strong ? "12px" : "6px"} 10px;${F};font-size:${strong ? 16 : 13}px;white-space:nowrap;color:#111;font-weight:${strong ? 800 : 600};${strong ? "background:#fff5ee;border-top:2px solid #ff7522;" : ""}">${val}</td></tr>`;
  const disc = Number(inv.discount || 0), free = Number(inv.total || 0) <= 0; // coupon covered everything: no "paid" wording
  const pay = [["Payment method", inv.method ? (METHODS[String(inv.method).toLowerCase()] || inv.method) : ""], ["Transaction ID", inv.trx_id || ""], [free ? "Confirmed on" : "Paid on", fdate(inv.paid_at)], ["Reference", inv.ref_no || ""]].filter((x) => x[1]);
  const kv = (k: string, v: string) => `<tr><td style="padding:3px 0;${F};font-size:13px;color:#777;width:42%;vertical-align:top">${esc(k)}</td><td style="padding:3px 0;${F};font-size:13px;color:#111;font-weight:600;vertical-align:top;word-break:break-word">${esc(v)}</td></tr>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%;border:1px solid #e3e3e3;border-radius:10px;border-collapse:separate;margin:6px 0 18px">
  <tr><td style="padding:16px 16px 12px;border-bottom:1px solid #eee"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
    <td style="${F}"><div style="font-size:11px;letter-spacing:.14em;color:#d9570c;font-weight:700">INVOICE</div><div style="font-size:18px;font-weight:800;color:#111;margin-top:2px">${esc(inv.invoice_no)}</div><div style="font-size:12px;color:#777;margin-top:2px">${esc(fdate(inv.paid_at))}</div></td>
    <td align="right" valign="top"><span style="display:inline-block;${F};font-size:12px;font-weight:800;letter-spacing:.08em;color:#137a3a;border:2px solid #137a3a;border-radius:6px;padding:4px 10px">${free ? "FREE" : "PAID"}</span></td>
  </tr></table></td></tr>
  <tr><td style="padding:14px 16px 6px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%"><tr>
    <td width="50%" valign="top" style="${F};padding-right:10px"><div style="font-size:11px;letter-spacing:.1em;color:#777;text-transform:uppercase;margin-bottom:4px">Billed to</div><div style="font-size:14px;color:#111;font-weight:700;line-height:1.4">${esc(inv.bill_name || "")}</div>${inv.bill_org ? `<div style="font-size:13px;color:#333;line-height:1.4">${esc(inv.bill_org)}</div>` : ""}<div style="font-size:13px;color:#555;line-height:1.4;word-break:break-all">${esc(inv.bill_email || "")}</div></td>
    <td width="50%" valign="top" style="${F}"><div style="font-size:11px;letter-spacing:.1em;color:#777;text-transform:uppercase;margin-bottom:4px">Issued by</div><div style="font-size:14px;color:#111;font-weight:700;line-height:1.4">Voice of Startup Bangladesh</div><div style="font-size:13px;color:#555;line-height:1.4">www.voiceofstartup.bd</div><div style="font-size:13px;color:#555;line-height:1.4">editor@voiceofstartup.bd</div></td>
  </tr></table></td></tr>
  <tr><td style="padding:8px 6px 0"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse">
    <tr><td style="padding:8px 10px;border-bottom:2px solid #111;${F};font-size:11px;letter-spacing:.08em;color:#555;text-transform:uppercase">Description</td><td align="center" style="padding:8px 10px;border-bottom:2px solid #111;${F};font-size:11px;letter-spacing:.08em;color:#555;text-transform:uppercase">Qty</td><td align="right" style="padding:8px 10px;border-bottom:2px solid #111;${F};font-size:11px;letter-spacing:.08em;color:#555;text-transform:uppercase">Amount</td></tr>
    ${rows}
    ${tot("Subtotal", bdt(inv.subtotal))}
    ${disc > 0 ? tot(esc(inv.discount_note ? `Discount (${inv.discount_note})` : "Discount"), "− " + bdt(disc)) : ""}
    ${tot(free ? "Total to pay" : "Total paid", bdt(inv.total), true)}
  </table></td></tr>
  ${pay.length ? `<tr><td style="padding:14px 16px 14px"><div style="font-size:11px;letter-spacing:.1em;color:#777;text-transform:uppercase;margin-bottom:4px;${F}">${free ? "Order details" : "Payment details"}</div><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${pay.map((x) => kv(x[0], x[1])).join("")}</table></td></tr>` : ""}
</table>`;
}

function invoicePage(m: { subject_en?: string | null; body_en?: string | null; link?: string | null; kind?: string | null }, inv: Inv) {
  const L = LOOK.invoice;
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:580px;margin:auto;padding:22px;color:#111">
  <p style="margin:0 0 14px;font-size:12px;letter-spacing:.08em;color:#777;text-transform:uppercase">Voice of Startup Bangladesh · ${esc(L.tag)}</p>
  <h2 style="margin:0 0 12px;font-size:19px;line-height:1.35;color:#111">${esc(m.subject_en || "Your invoice")}</h2>
  ${m.body_en ? textHtml(m.body_en, "#333") : ""}
  ${invoiceHtml(inv)}
  ${textHtml("This invoice was generated automatically and is valid without a signature. All amounts are in Bangladeshi Taka (BDT). If you notice a mistake in the details above, write to editor@voiceofstartup.bd or use the help chat on our site, and we will correct it.", "#666", 13)}
  ${SIG_HTML}
  <p style="margin:22px 0 6px"><a href="${esc(safeLink(m.link || null, L.link))}" style="background:#ff7522;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;display:inline-block">${esc(invBtn(m.link || null))}</a></p>
  ${relatedHtml(relatedFor(m.kind, m.link), m.link || L.link)}
  <p style="margin:22px 0 0;font-size:12px;color:#888;line-height:1.5">${Number(inv.total || 0) <= 0 ? "You are receiving this invoice because of an order on voiceofstartup.bd. Please keep it as your record of the order." : L.footEn}</p></div>`;
}

// ---- PDF support (loaded on first use; never blocks the other e-mails) ----
const FONTS: Record<string, string> = {
  sans: "https://cdn.jsdelivr.net/npm/@fontsource/noto-sans@5/files/noto-sans-latin-400-normal.woff",
  sansb: "https://cdn.jsdelivr.net/npm/@fontsource/noto-sans@5/files/noto-sans-latin-700-normal.woff",
  bn: "https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-bengali@5/files/noto-sans-bengali-bengali-400-normal.woff",
  bnb: "https://cdn.jsdelivr.net/npm/@fontsource/noto-sans-bengali@5/files/noto-sans-bengali-bengali-700-normal.woff",
  serifb: "https://cdn.jsdelivr.net/npm/@fontsource/noto-serif@5/files/noto-serif-latin-700-normal.woff",
  serifi: "https://cdn.jsdelivr.net/npm/@fontsource/noto-serif@5/files/noto-serif-latin-400-italic.woff",
};
const bytesCache = new Map<string, Promise<Uint8Array | null>>();
function getBytes(url: string): Promise<Uint8Array | null> {
  let p = bytesCache.get(url);
  if (!p) {
    p = fetch(url, { signal: AbortSignal.timeout(9000) }).then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null)).catch(() => null);
    bytesCache.set(url, p);
    p.then((v) => { if (!v) bytesCache.delete(url); });          // a failed download is tried again next time
  }
  return p;
}
let depsP: Promise<Deps> | null = null;
function pdfDeps(): Promise<Deps> {
  if (!depsP) {
    depsP = (async () => {
      const reg = await import("https://esm.sh/regenerator-runtime@0.13.11");       // fontkit needs it to shape Bangla letters
      (globalThis as unknown as Record<string, unknown>).regeneratorRuntime = (reg as { default?: unknown }).default ?? reg;
      const [lib, fk, qr] = await Promise.all([import("https://esm.sh/pdf-lib@1.17.1"), import("https://esm.sh/@pdf-lib/fontkit@1.1.1"), import("https://esm.sh/qrcode-generator@1.4.4")]);
      return {
        PDFDocument: lib.PDFDocument, rgb: lib.rgb, StandardFonts: lib.StandardFonts,
        fontkit: (fk as { default?: unknown }).default ?? fk, qrcode: (qr as { default?: unknown }).default ?? qr,
        font: (n: string) => getBytes(FONTS[n]), image: () => getBytes(ORIGIN + "/assets/icon-192.png"),
      } as Deps;
    })();
    depsP.catch(() => { depsP = null; });                          // try again on the next mail
  }
  return depsP;
}
function b64(u: Uint8Array): string { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
const fileSafe = (s: string) => String(s || "file").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);
type Attach = { name: string; content: string };

async function sendOne(provider: string, key: string, from: string, replyTo: string, to: string, subject: string, html: string, files: Attach[] = [], extra: Record<string, string> = {}) {
  let r: Response;
  if (provider === "resend") {
    r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo || undefined, headers: Object.keys(extra).length ? extra : undefined, attachments: files.length ? files.map((f) => ({ filename: f.name, content: f.content })) : undefined }) });
  } else {
    const f = parseFrom(from);
    r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: { name: f.name || undefined, email: f.email }, to: [{ email: to }], subject, htmlContent: html, replyTo: replyTo ? { email: replyTo } : undefined, headers: Object.keys(extra).length ? extra : undefined, attachment: files.length ? files.map((f) => ({ name: f.name, content: f.content })) : undefined }) });
  }
  if (r.ok) return { ok: true, status: 200, error: "" };
  const t = await r.text().catch(() => "");
  return { ok: false, status: r.status, error: `${provider} ${r.status}: ${t.slice(0, 200)}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let allowed = false, isAdmin = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("comp_mail_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); isAdmin = !!u?.user && (u.user.email || "").toLowerCase() === ADMIN_EMAIL && u.user.id === ADMIN_ID; allowed = isAdmin; }
  }
  if (!allowed) return json({ ok: false, error: "Not allowed" }, 403);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch (_) { /* cron sends {} */ }
  const provider = Deno.env.get("BREVO_API_KEY") ? "brevo" : Deno.env.get("RESEND_API_KEY") ? "resend" : "";
  const key = Deno.env.get("BREVO_API_KEY") || Deno.env.get("RESEND_API_KEY") || "";
  const from = Deno.env.get("MAIL_FROM") || "", replyTo = Deno.env.get("MAIL_REPLY_TO") || "";
  const configured = !!(provider && key && from);

  if (body.action === "status") return json({ ok: true, configured, provider, daily_limit: DAILY });
  if (!configured) {
    await db.from("comp_mail_outbox").update({ error: "E-mail is not set up yet (add RESEND_API_KEY and MAIL_FROM in Supabase → Edge Functions → Secrets)." }).eq("status", "queued").is("error", null);
    return json({ ok: false, error: "not_configured", message: "E-mail is not set up yet. In Supabase → Edge Functions → Secrets add BREVO_API_KEY (or RESEND_API_KEY) and MAIL_FROM — the same ones the newsletter uses." });
  }

  if (body.action === "test") {
    if (!isAdmin) return json({ ok: false, error: "Not allowed" }, 403);
    const r = await sendOne(provider, key, from, replyTo, ADMIN_EMAIL, "[TEST] Competition e-mail", page({ subject_en: "Test: competition updates by e-mail work", body_en: "Hello,\n\nThis is a test of the e-mail copy that startups receive.\n\nWarm regards,\nVoice of Startup Bangladesh Competition team", link: "/competition#/my" }));
    return json(r.ok ? { ok: true } : { ok: false, error: "send_failed", message: r.error });
  }

  // how many may still go out today (Dhaka day)
  let room = Infinity;
  if (DAILY) {
    // shared with the newsletter and the other mail workers: everything sent in the last 24 hours counts against DAILY_LIMIT
    const { data: used, error: ue } = await db.rpc("mail_sent_24h");
    let n = typeof used === "number" ? used : -1;
    if (ue || n < 0) { const since = new Date(Date.now() - 24 * 3600e3).toISOString(); const { count } = await db.from("comp_mail_outbox").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since); n = count || 0; }
    room = Math.max(0, DAILY - n);
    if (room <= 0) return json({ ok: true, sent: 0, paused: "daily_limit" });
  }

  const started = Date.now(); let sent = 0, failed = 0, requeued = 0, lastError = "";
  while (Date.now() - started < 45000 && room > 0) {
    const { data: ids } = await db.from("comp_mail_outbox").select("id").eq("status", "queued").order("lane").order("created_at").limit(Math.min(20, Number.isFinite(room) ? room : 20));
    if (!ids || !ids.length) break;
    // claim: only rows still 'queued' flip to 'sending' (two runs never send the same mail)
    const { data: rows } = await db.from("comp_mail_outbox").update({ status: "sending" }).in("id", ids.map((x) => x.id)).eq("status", "queued").select("*");
    if (!rows || !rows.length) break;
    let fatal = false;
    for (const m of rows) {
      const subject = (m.subject_en || m.subject_bn || lookOf(m.kind).subject).slice(0, 190);
      let html = "", files: Attach[] = [], note = "";
      if (m.kind === "invoice" && m.invoice_id) {
        const { data: inv } = await db.from("invoices").select("invoice_no,bill_name,bill_email,bill_org,ref_no,lines,subtotal,discount,discount_note,total,method,trx_id,paid_at").eq("id", m.invoice_id).maybeSingle();
        html = inv ? invoicePage(m, inv as Inv) : page(m);
        if (inv) { try { const pdf = await invoicePdf(await pdfDeps(), inv as unknown as InvoiceData); files.push({ name: `Invoice-${fileSafe((inv as Inv).invoice_no)}.pdf`, content: b64(pdf) }); } catch (e) { note = ("Sent without the PDF: " + ((e as Error).message || e)).slice(0, 200); } }
      } else {
        html = isOut(m.kind) ? outreachPage(m) : page(m);
        if (m.kind === "comp" && Array.isArray(m.cert_ids) && m.cert_ids.length) {
          try {
            const { data: cs } = await db.from("comp_certificates").select("code,kind,holder_name,holder_role,startup_name,award_en,rank,issued_at,batch_id").in("id", m.cert_ids).eq("status", "valid").limit(4);
            const { data: st } = await db.from("site_settings").select("value").eq("key", "comp_cert").maybeSingle();
            const info = ((st as { value?: Record<string, string> } | null)?.value || {}) as Record<string, string>;
            const bids = [...new Set((cs || []).map((c: { batch_id: string }) => c.batch_id))];
            const { data: bs } = bids.length ? await db.from("comp_batches").select("id,name_en").in("id", bids) : { data: [] as { id: string; name_en: string }[] };
            const bname = new Map((bs || []).map((b: { id: string; name_en: string }) => [b.id, b.name_en]));
            const D = await pdfDeps();
            for (const c of (cs || []) as { code: string; kind: string; holder_name: string; holder_role: string | null; startup_name: string | null; award_en: string | null; rank: number | null; issued_at: string; batch_id: string }[]) {
              const pdf = await certificatePdf(D, { ...c, batch_en: String(bname.get(c.batch_id) || "National Startup Competition") }, info, ORIGIN);
              files.push({ name: `Certificate-${fileSafe(c.code)}.pdf`, content: b64(pdf) });
            }
          } catch (e) { files = []; note = ("Sent without the PDF: " + ((e as Error).message || e)).slice(0, 200); }
        }
      }
      const r = await sendOne(provider, key, from, replyTo, m.to_email, subject, html, files, isOut(m.kind) ? { "List-Unsubscribe": `<${optOutUrl(m.id)}>` } : {});
      if (!r.ok && files.length && r.status >= 400 && r.status < 500 && r.status !== 401 && r.status !== 403 && r.status !== 429) { /* the provider refused the attachment: send the mail itself */ const r2 = await sendOne(provider, key, from, replyTo, m.to_email, subject, html); if (r2.ok) { files = []; note = ("Sent without the PDF: " + r.error).slice(0, 200); Object.assign(r, r2); } }
      if (r.ok) { await db.from("comp_mail_outbox").update({ status: "sent", sent_at: new Date().toISOString(), error: note || null, attempts: (m.attempts || 0) + 1 }).eq("id", m.id); sent++; room--; }
      else if (r.status === 401 || r.status === 403) { await db.from("comp_mail_outbox").update({ status: "queued", error: r.error }).eq("id", m.id); lastError = r.error; fatal = true; requeued++; }
      else if (r.status === 429 || r.status >= 500) { const at = (m.attempts || 0) + 1; await db.from("comp_mail_outbox").update({ status: at >= 6 ? "failed" : "queued", error: r.error, attempts: at }).eq("id", m.id); lastError = r.error; requeued++; await sleep(2000); }
      else { await db.from("comp_mail_outbox").update({ status: "failed", error: r.error, attempts: (m.attempts || 0) + 1 }).eq("id", m.id); failed++; lastError = r.error; }
      if (provider === "resend") await sleep(550);
      if (fatal) break;
    }
    if (fatal) { await db.from("comp_mail_outbox").update({ status: "queued" }).eq("status", "sending").in("id", rows.map((x) => x.id)); break; }
    if (requeued > 5) break;
  }
  return json({ ok: true, sent, failed, requeued, error: lastError || undefined });
});
