// Voice of Startup Bangladesh — comp-mail (Supabase Edge Function)
// Sends the e-mail copy of member notices: National Startup Competition updates (kind comp), monthly-subscription notices (sub),
// the welcome e-mail (welcome), PR order / payment notices (order), company-directory / account notices (company)
// and updates the owner sends from Admin → Mail center (update).
// The database queues one row per person in comp_mail_outbox (trigger on notifications; update-101); this function sends the queue.
// Callers: pg_cron (every minute, only when something is queued; x-cron-secret checked in the database vault) or the signed-in owner
// ("Send a test e-mail to me" / "Send now" in Admin → Competition → Updates).
// Uses the SAME e-mail secrets as the newsletter: BREVO_API_KEY (or RESEND_API_KEY), MAIL_FROM, optional MAIL_REPLY_TO, DAILY_LIMIT (one shared 24-hour limit for all mail), ADMIN_EMAIL, SITE_ORIGIN.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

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

function page(m: { subject_en?: string | null; subject_bn?: string | null; body_en?: string | null; body_bn?: string | null; link?: string | null; kind?: string | null }) {
  // English only: every member e-mail is one clean English block (the Bangla text stays on the site and in the bell).
  const L = lookOf(m.kind);
  const title = m.subject_en || m.subject_bn || "", body = m.body_en || m.body_bn || "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:580px;margin:auto;padding:22px;color:#111">
  <p style="margin:0 0 14px;font-size:12px;letter-spacing:.08em;color:#777;text-transform:uppercase">Voice of Startup Bangladesh · ${esc(L.tag)}</p>
  <h2 style="margin:0 0 12px;font-size:19px;line-height:1.35;color:#111">${esc(title)}</h2>
  ${body ? textHtml(body, "#333") : ""}
  ${SIG_HTML}
  <p style="margin:22px 0 6px"><a href="${esc(safeLink(m.link || null, L.link))}" style="background:#ff7522;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700;display:inline-block">${esc(L.btnEn)}</a></p>
  ${relatedHtml(relatedFor(m.kind, m.link), m.link || L.link)}
  <p style="margin:22px 0 0;font-size:12px;color:#888;line-height:1.5">${L.footEn}</p></div>`;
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
    const { data: ids } = await db.from("comp_mail_outbox").select("id").eq("status", "queued").order("created_at").limit(Math.min(20, Number.isFinite(room) ? room : 20));
    if (!ids || !ids.length) break;
    // claim: only rows still 'queued' flip to 'sending' (two runs never send the same mail)
    const { data: rows } = await db.from("comp_mail_outbox").update({ status: "sending" }).in("id", ids.map((x) => x.id)).eq("status", "queued").select("*");
    if (!rows || !rows.length) break;
    let fatal = false;
    for (const m of rows) {
      const subject = (m.subject_en || m.subject_bn || lookOf(m.kind).subject).slice(0, 190);
      const r = await sendOne(provider, key, from, replyTo, m.to_email, subject, page(m));
      if (r.ok) { await db.from("comp_mail_outbox").update({ status: "sent", sent_at: new Date().toISOString(), error: null, attempts: (m.attempts || 0) + 1 }).eq("id", m.id); sent++; room--; }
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
