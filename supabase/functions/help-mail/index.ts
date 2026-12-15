// Voice of Startup Bangladesh — help-mail (Supabase Edge Function)
// Sends the e-mail copy of every reply the VOSB team writes in the Help desk (Admin → Help desk).
// The database queues one row per reply in help_mail_outbox (trigger on help_messages); this function sends the queue.
// Callers: pg_cron (every minute, only when something is queued; x-cron-secret checked in the database vault).
// Uses the SAME e-mail secrets as the newsletter and comp-mail: BREVO_API_KEY (or RESEND_API_KEY), MAIL_FROM, optional MAIL_REPLY_TO, DAILY_LIMIT, SITE_ORIGIN.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ORIGIN = (Deno.env.get("SITE_ORIGIN") || "https://www.voiceofstartup.bd").replace(/\/+$/, "");
const CORS = { "Access-Control-Allow-Origin": "https://www.voiceofstartup.bd", "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const DAILY = Math.max(0, parseInt(Deno.env.get("DAILY_LIMIT") || "0", 10) || 0);
const PAGES: Record<string, string> = { "competition": "/competition", "list-your-company": "/list-your-company", "pr": "/pr", "contact": "/contact" };

function parseFrom(from: string) { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from || ""); return m ? { name: m[1].trim(), email: m[2].trim() } : { name: "", email: String(from || "").trim() }; }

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
function textHtml(text: string, color: string, size = 15): string {
  const P = `margin:0 0 14px;font-size:${size}px;line-height:1.65;color:${color}`;
  const out: string[] = []; let para: string[] = [], list: string[] = [], ord = false;
  const flushP = () => { if (para.length) { out.push(`<p style="${P}">${para.map(esc).join("<br>")}</p>`); para = []; } };
  const flushL = () => { if (list.length) { const t = ord ? "ol" : "ul"; out.push(`<${t} style="margin:0 0 14px;padding-left:22px;font-size:${size}px;line-height:1.65;color:${color}">${list.map((x) => `<li style="margin:0 0 5px">${esc(x)}</li>`).join("")}</${t}>`); list = []; } };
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

type Ov = { enabled?: boolean; subject_en?: string | null; subject_bn?: string | null; body_en?: string | null; body_bn?: string | null } | null;
function page(m: { lang: string; page?: string | null; question?: string | null; body: string }, ov: Ov = null) {
  const bn = m.lang !== "en";
  const link = ORIGIN + (PAGES[m.page || ""] || "/contact");
  const T = bn
    ? { h: "VOSB টিম আপনার প্রশ্নের উত্তর দিয়েছে", q: "আপনার প্রশ্ন", btn: "চ্যাট খুলুন", foot: "আপনি voiceofstartup.bd-তে সাহায্য চেয়েছিলেন বলে এই ই-মেইল পাচ্ছেন। আরও কিছু জানতে চাইলে চ্যাটে লিখুন।" }
    : { h: "The VOSB team replied to your question", q: "Your question", btn: "Open the chat", foot: "You are receiving this because you asked for help on voiceofstartup.bd. Write in the chat if you need anything else." };
  // the owner's own words (Admin → Mail center → Edit e-mails → Help-desk reply): subject + heading, and the footer note
  const oh = ov ? (bn ? ov.subject_bn : ov.subject_en) : null, ofoot = ov ? (bn ? ov.body_bn : ov.body_en) : null;
  if (oh) T.h = oh;
  if (ofoot) T.foot = ofoot;
  return `<div style="font-family:Arial,Helvetica,'Noto Sans Bengali',sans-serif;max-width:580px;margin:auto;padding:22px;color:#111">
  <p style="margin:0 0 14px;font-size:12px;letter-spacing:.08em;color:#777;text-transform:uppercase">Voice of Startup Bangladesh · ${bn ? "সাহায্য" : "Help"}</p>
  <h2 style="margin:0 0 12px;font-size:19px;line-height:1.35;color:#111">${esc(T.h)}</h2>
  ${m.question ? `<p style="margin:0 0 4px;font-size:12px;color:#777">${esc(T.q)}</p><blockquote style="margin:0 0 16px;padding:8px 12px;border-left:3px solid #ddd;color:#555;font-size:14px;line-height:1.5">${esc(m.question).replace(/\r?\n/g, "<br>")}</blockquote>` : ""}
  ${textHtml(m.body, "#222")}
  ${SIG_HTML}
  <p style="margin:22px 0 6px"><a href="${esc(link)}" style="background:#ff7522;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;display:inline-block">${esc(T.btn)}</a></p>
  ${relatedHtml(m.page === "competition" ? "comp" : m.page === "pr" ? "pr" : m.page === "list-your-company" ? "company" : "general", PAGES[m.page || ""] || "/contact", bn)}
  <p style="margin:22px 0 0;font-size:12px;color:#888;line-height:1.5">${esc(T.foot)}</p></div>`;
}

async function sendOne(provider: string, key: string, from: string, replyTo: string, to: string, subject: string, html: string) {
  let r: Response;
  if (provider === "resend") {
    r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [to], subject, html, reply_to: replyTo || undefined }) });
  } else {
    const f = parseFrom(from);
    r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: { name: f.name || undefined, email: f.email }, to: [{ email: to }], subject, htmlContent: html, replyTo: replyTo ? { email: replyTo } : undefined }) });
  }
  if (r.ok) return { ok: true, status: 200, error: "" };
  const t = await r.text().catch(() => "");
  return { ok: false, status: r.status, error: `${provider} ${r.status}: ${t.slice(0, 200)}` };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const cs = req.headers.get("x-cron-secret") || "";
  let allowed = false;
  if (cs) { const { data } = await db.rpc("comp_mail_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) return json({ ok: false, error: "Not allowed" }, 403);

  const provider = Deno.env.get("BREVO_API_KEY") ? "brevo" : Deno.env.get("RESEND_API_KEY") ? "resend" : "";
  const key = Deno.env.get("BREVO_API_KEY") || Deno.env.get("RESEND_API_KEY") || "";
  const from = Deno.env.get("MAIL_FROM") || "", replyTo = Deno.env.get("MAIL_REPLY_TO") || "";
  if (!(provider && key && from)) {
    await db.from("help_mail_outbox").update({ error: "E-mail is not set up yet (add RESEND_API_KEY and MAIL_FROM in Supabase → Edge Functions → Secrets)." }).eq("status", "queued").is("error", null);
    return json({ ok: false, error: "not_configured" });
  }

  const { data: ov } = await db.from("mail_overrides").select("enabled,subject_en,subject_bn,body_en,body_bn").eq("kind", "help_reply").maybeSingle();
  if (ov && ov.enabled === false) {   // the owner switched help-desk e-mails off: waiting ones are cancelled, nothing is sent
    await db.from("help_mail_outbox").update({ status: "cancelled", error: "Help-desk e-mails are switched off" }).eq("status", "queued");
    return json({ ok: true, sent: 0, paused: "switched_off" });
  }

  let room = Infinity;
  if (DAILY) {
    // shared with the newsletter and the other mail workers: everything sent in the last 24 hours counts against DAILY_LIMIT
    const { data: used, error: ue } = await db.rpc("mail_sent_24h");
    let n = typeof used === "number" ? used : -1;
    if (ue || n < 0) { const since = new Date(Date.now() - 24 * 3600e3).toISOString(); const { count } = await db.from("help_mail_outbox").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since); n = count || 0; }
    room = Math.max(0, DAILY - n);
    if (room <= 0) return json({ ok: true, sent: 0, paused: "daily_limit" });
  }

  const started = Date.now(); let sent = 0, failed = 0, requeued = 0, lastError = "";
  while (Date.now() - started < 45000 && room > 0) {
    const { data: ids } = await db.from("help_mail_outbox").select("id").eq("status", "queued").order("created_at").limit(Math.min(20, Number.isFinite(room) ? room : 20));
    if (!ids || !ids.length) break;
    const { data: rows } = await db.from("help_mail_outbox").update({ status: "sending" }).in("id", ids.map((x) => x.id)).eq("status", "queued").select("*");
    if (!rows || !rows.length) break;
    let fatal = false;
    for (const m of rows) {
      const bnl = m.lang !== "en";
      const base = (ov ? (bnl ? ov.subject_bn : ov.subject_en) : null) || (bnl ? "VOSB টিম আপনার প্রশ্নের উত্তর দিয়েছে" : "The VOSB team replied to your question");
      const subject = (m.thread_id ? "" : "[PREVIEW] ") + base;
      const r = await sendOne(provider, key, from, replyTo, m.to_email, subject, page(m, ov));
      if (r.ok) { await db.from("help_mail_outbox").update({ status: "sent", sent_at: new Date().toISOString(), error: null, attempts: (m.attempts || 0) + 1 }).eq("id", m.id); sent++; room--; }
      else if (r.status === 401 || r.status === 403) { await db.from("help_mail_outbox").update({ status: "queued", error: r.error }).eq("id", m.id); lastError = r.error; fatal = true; requeued++; }
      else if (r.status === 429 || r.status >= 500) { const at = (m.attempts || 0) + 1; await db.from("help_mail_outbox").update({ status: at >= 6 ? "failed" : "queued", error: r.error, attempts: at }).eq("id", m.id); lastError = r.error; requeued++; await sleep(2000); }
      else { await db.from("help_mail_outbox").update({ status: "failed", error: r.error, attempts: (m.attempts || 0) + 1 }).eq("id", m.id); failed++; lastError = r.error; }
      if (provider === "resend") await sleep(550);
      if (fatal) break;
    }
    if (fatal) { await db.from("help_mail_outbox").update({ status: "queued" }).eq("status", "sending").in("id", rows.map((x) => x.id)); break; }
    if (requeued > 5) break;
  }
  return json({ ok: true, sent, failed, requeued, error: lastError || undefined });
});
