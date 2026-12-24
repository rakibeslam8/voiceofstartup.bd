// Voice of Startup Bangladesh — send-newsletter (Supabase Edge Function)
//
// One button in the admin panel (Subscribers → Send newsletter) calls this function.
// It is admin-only, sends in small resumable batches, never sends the same campaign to the same person twice,
// and puts a private one-click unsubscribe link in every email.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   BREVO_API_KEY   (or RESEND_API_KEY)   email provider key (both are free to start; Brevo allows 300 a day)
//   MAIL_FROM        e.g.  Voice of Startup Bangladesh <newsletter@voiceofstartup.bd>   (domain must be verified at the provider)
//   MAIL_REPLY_TO    optional, e.g. hello@voiceofstartup.bd
//   DAILY_LIMIT      optional, max emails per rolling 24 hours for ALL mail together (Resend free = 100, Brevo free = 300). 0 / empty = no limit
//   MAIL_RESERVE     only used if the database function newsletter_room() is missing. Normally the database decides: the newsletter may send at most
//                    200 e-mails per daily window (site_settings 'newsletter_daily_cap'), and never more than what is left of the 300 for all mail.
// If both keys exist, Brevo is used (bigger free daily limit).
// Called by: the signed-in owner (admin page) OR pg_cron every 15 min with x-cron-secret (action "auto" continues a started newsletter).
//   ADMIN_EMAIL      optional, default rakib@voiceofstartup.bd
//   SITE_ORIGIN      optional, default https://www.voiceofstartup.bd
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided automatically.

const CORS = {
  "Access-Control-Allow-Origin": "https://www.voiceofstartup.bd", "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]+$/;

function parseFrom(from) {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from || "");
  return m ? { name: m[1].trim(), email: m[2].trim() } : { name: "", email: String(from || "").trim() };
}

function settings(env) {
  const provider = env.BREVO_API_KEY ? "brevo" : env.RESEND_API_KEY ? "resend" : "";
  return {
    provider,
    key: env.BREVO_API_KEY || env.RESEND_API_KEY || "",
    from: env.MAIL_FROM || "",
    replyTo: env.MAIL_REPLY_TO || "",
    daily: Math.max(0, parseInt(env.DAILY_LIMIT || "0", 10) || 0),
    reserve: Math.max(0, parseInt(env.MAIL_RESERVE || "40", 10) || 0),
    admin: (env.ADMIN_EMAIL || "rakib@voiceofstartup.bd").toLowerCase(),
    origin: (env.SITE_ORIGIN || "https://www.voiceofstartup.bd").replace(/\/+$/, ""),
  };
}

/* ---------- providers ---------- */
function unsubHeaders(url) { return { "List-Unsubscribe": `<${url}>` }; }

async function resendOne(S, m, fetchFn) {
  const r = await fetchFn("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${S.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: S.from, to: [m.to], subject: m.subject, html: m.html, reply_to: S.replyTo || undefined, headers: unsubHeaders(m.unsub) }),
  });
  if (r.ok) return { ok: true };
  const t = await r.text().catch(() => "");
  return { ok: false, status: r.status, retryAfter: Number(r.headers.get("retry-after")) || 0, error: `resend ${r.status}: ${t.slice(0, 200)}` };
}

async function brevoOne(S, m, fetchFn) {
  const from = parseFrom(S.from);
  let r;
  try {
    r = await fetchFn("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": S.key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { name: from.name || undefined, email: from.email }, to: [{ email: m.to }], subject: m.subject, htmlContent: m.html,
        replyTo: S.replyTo ? { email: S.replyTo } : undefined, headers: unsubHeaders(m.unsub) }),
    });
  } catch (e) { return { ok: false, status: 599, retryAfter: 0, error: `brevo 599: network error ${String(e && e.message || e).slice(0, 120)}` }; }
  if (r.ok) return { ok: true };
  const t = await r.text().catch(() => "");
  return { ok: false, status: r.status, retryAfter: Number(r.headers.get("retry-after")) || 0, error: `brevo ${r.status}: ${t.slice(0, 200)}` };
}

/* Sends a list of messages; returns one result per message, in order. Stops early (rate = true) when the provider says "slow down". */
async function sendMany(S, msgs, fetchFn) {
  const one = S.provider === "brevo" ? brevoOne : resendOne;
  if (S.provider === "resend" && msgs.length > 1) {
    const r = await fetchFn("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${S.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(msgs.map((m) => ({ from: S.from, to: [m.to], subject: m.subject, html: m.html, reply_to: S.replyTo || undefined, headers: unsubHeaders(m.unsub) }))),
    });
    if (r.ok) return { results: msgs.map(() => ({ ok: true })) };
    if (r.status === 429 || r.status >= 500) return { results: [], rate: true, error: `resend ${r.status}`, retryAfter: Number(r.headers.get("retry-after")) || 2 };
    if (r.status === 401 || r.status === 403) { const t = await r.text().catch(() => ""); return { results: [], fatal: `resend ${r.status}: ${t.slice(0, 200)}` }; }
    // one bad address makes Resend reject the whole batch -> send one by one to find it
  }
  const results = [];
  for (let i = 0; i < msgs.length; i += 4) {
    const part = await Promise.all(msgs.slice(i, i + 4).map((m) => one(S, m, fetchFn)));
    for (const p of part) {
      if (!p.ok && (p.status === 401 || p.status === 403)) return { results, fatal: p.error };
      if (!p.ok && (p.status === 429 || p.status >= 500)) return { results, rate: true, error: p.error, retryAfter: p.retryAfter || 2 };
      results.push(p);
    }
    if (i + 4 < msgs.length) await sleep(S.provider === "resend" ? 550 : 120);
  }
  return { results };
}

/* Test / preview mails (one message): if the provider has a short problem (429 or 5xx, e.g. Brevo's own outage shows as "522"),
   wait a moment and try once more, then give a plain message instead of the raw provider error. Real newsletter sends have their own retry loop below. */
const PROVIDER_BUSY = "Our mail provider (" + "Brevo" + ") is having a problem on its side right now, so this mail could not be sent. Nothing is wrong with your newsletter or settings. Please try again in a few minutes.";
async function sendOneWithRetry(S, msg, fetchFn) {
  let out = await sendMany(S, [msg], fetchFn);
  if (out.rate) { await sleep(3000); out = await sendMany(S, [msg], fetchFn); }
  return out;
}

/* 24 Dec 2026: the owner wants to know INSTANTLY when the mail provider fails. A provider problem (5xx, 429, wrong key) is reported to the database,
   which raises one admin alert (inbox + phone push; at most one every 30 minutes) and one "working again" alert later. Never breaks sending itself. */
async function reportMail(db, source, out) {
  try {
    if (out.rate || out.fatal) await db.rpc("mail_provider_failed", { p_source: source, p_error: String(out.error || out.fatal || "").slice(0, 160) });
    else if ((out.results || []).some((x) => x.ok)) await db.rpc("mail_provider_ok", { p_source: source });
  } catch (e) { /* ignore */ }
}

/* The owner asked (21 Dec 2026) that no subscriber mail says "you subscribed". Older saved drafts, or an admin page that is still open with an old script,
   may still carry those two lines, so they are removed here at send time as well (the unsubscribe link and contact line stay). */
const NO_SUBSCRIBED_LINES = /[^<>]*নিউজলেটার সাবস্ক্রাইব করেছেন[^<>]*<br>\s*You are receiving this email because you subscribed on voiceofstartup\.bd\.<br>\s*/g;
/* 22 Dec 2026: the owner also asked to remove the visible "Unsubscribe" link from the mail body. The mail header "List-Unsubscribe" (see unsubHeaders) is NOT touched:
   Gmail, Apple Mail and others show their own Unsubscribe button from it, and the /unsubscribe page keeps working for people who already have a link. */
const NO_UNSUB_LINK = /<br>\s*<a [^>]*href="\{\{UNSUB_URL\}\}"[^>]*>[^<]*<\/a>/g;
const fill = (html, vars) => html.replace(NO_SUBSCRIBED_LINES, "").replace(NO_UNSUB_LINK, "").replace(/\{\{(UNSUB_URL|EMAIL)\}\}/g, (_, k) => vars[k] || "");

/* ---------- request handler ---------- */
export async function handle(req, deps) {
  const { env, fetchFn, createClient } = deps;
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const S = settings(env);
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

  // allowed callers: the pg_cron worker (secret checked in the database vault) or the owner (token checked against the owner account)
  let cron = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data: ok } = await db.rpc("comp_mail_secret_ok", { p: cs }); cron = ok === true; }
  if (!cron) {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u, error: ue } = await db.auth.getUser(token);
    if (ue || !u || !u.user || (u.user.email || "").toLowerCase() !== S.admin || u.user.id !== "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38") return json({ ok: false, error: "Not allowed" }, 403);
  }

  let body = {};
  try { body = await req.json(); } catch (e) {}
  // the cron worker can only ever continue a started newsletter, or send a PREVIEW to the owner's own addresses (never to subscribers)
  const action = cron ? (body.action === "preview" ? "preview" : "auto") : body.action;

  // e-mails sent in the last 24 hours by ALL senders together (newsletter + competition + help desk)
  const sentToday = async () => {
    const { data, error } = await db.rpc("mail_sent_24h");
    if (!error && typeof data === "number") return data;
    const since = new Date(Date.now() - 24 * 3600e3).toISOString();
    const { count } = await db.from("campaign_sends").select("subscriber_id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since);
    return count || 0;
  };

  if (action === "status") {
    const today = S.daily ? await sentToday() : 0;
    return json({ ok: true, configured: !!(S.provider && S.key && S.from), provider: S.provider, from: S.from, daily_limit: S.daily, sent_today: today });
  }
  if (!S.provider || !S.key || !S.from) return json({ ok: false, error: "not_configured", message: "Email provider is not set up yet (add BREVO_API_KEY or RESEND_API_KEY, and MAIL_FROM, in Supabase → Edge Functions → Secrets)." });

  if (action === "test") {
    const to = String(body.to || "").trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return json({ ok: false, error: "bad_email", message: "Enter a valid email address." });
    const subject = "[TEST] " + String(body.subject || "").slice(0, 190);
    const unsub = `${S.origin}/unsubscribe`;
    const html = fill(String(body.html || ""), { UNSUB_URL: unsub, EMAIL: to });
    const out = await sendOneWithRetry(S, { to, subject, html, unsub }, fetchFn);
    await reportMail(db, "test", out);
    const { results, fatal, error, rate } = out;
    if (fatal) return json({ ok: false, error: "provider_rejected", message: fatal });
    if (rate) return json({ ok: false, error: "provider_busy", message: PROVIDER_BUSY, detail: String(error || "").slice(0, 80) });
    const r = results[0];
    return r && r.ok ? json({ ok: true }) : json({ ok: false, error: "send_failed", message: (r && r.error) || error || "Could not send" });
  }

  if (action === "preview") {
    // a sample newsletter e-mail to the owner only: the admin address, or one of the owner's own extra test addresses that he saved himself
    // in the database (site_settings 'newsletter_preview_emails', a list of at most 5; only the owner can edit it). Any other address is ignored.
    const { data: ex } = await db.from("site_settings").select("value").eq("key", "newsletter_preview_emails").maybeSingle();
    const extra = ex && Array.isArray(ex.value) ? ex.value.map((x) => String(x).trim().toLowerCase()).filter((x) => EMAIL_RE.test(x)).slice(0, 5) : [];
    const want = String(body.to || "").trim().toLowerCase();
    const to = want && (want === S.admin || extra.includes(want)) ? want : S.admin;
    const subject = "[PREVIEW] " + String(body.subject || "").slice(0, 180);
    const unsub = `${S.origin}/unsubscribe`;
    const html = fill(String(body.html || "").slice(0, 200000), { UNSUB_URL: unsub, EMAIL: to });
    const out = await sendOneWithRetry(S, { to, subject, html, unsub }, fetchFn);
    await reportMail(db, "test", out);
    const { results, fatal, error, rate } = out;
    if (fatal) return json({ ok: false, error: "provider_rejected", message: fatal });
    if (rate) return json({ ok: false, error: "provider_busy", message: PROVIDER_BUSY, detail: String(error || "").slice(0, 80) });
    const r = results[0];
    return r && r.ok ? json({ ok: true, to }) : json({ ok: false, error: "send_failed", message: (r && r.error) || error || "Could not send" });
  }

  if (action === "retry") {
    await db.from("campaign_sends").delete().eq("campaign_id", body.campaign_id).eq("status", "failed");
    await db.from("campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("id", body.campaign_id);
    return json({ ok: true });
  }

  if (action !== "send" && action !== "auto") return json({ ok: false, error: "unknown_action" }, 400);

  /* ----- send: process as many batches as fit in the time budget; the admin page calls again until done ----- */
  let id = body.campaign_id;
  if (action === "auto") {
    // the oldest newsletter that was started (owner pressed Send) and is not finished
    const { data: nx } = await db.from("campaigns").select("id").in("status", ["sending", "paused"]).order("created_at").limit(1).maybeSingle();
    if (!nx) return json({ ok: true, idle: true });
    id = nx.id;
  }
  const { data: c, error: ce } = await db.from("campaigns").select("*").eq("id", id).maybeSingle();
  if (ce || !c) return json({ ok: false, error: "no_campaign", message: "Campaign not found." });
  if (c.status === "sent") return json({ ok: true, done: true, sent: c.sent, failed: c.failed, total: c.total });
  if (!c.body_html || !c.subject) return json({ ok: false, error: "empty", message: "The campaign needs a subject and a message." });

  if (c.status === "draft" || !c.total) {
    const { data: n } = await db.rpc("campaign_audience_count", { p_audience: c.audience });
    const total = Number(n) || 0;
    if (!total) return json({ ok: false, error: "no_audience", message: "There are no active subscribers for this audience." });
    await db.from("campaigns").update({ status: "sending", total, updated_at: new Date().toISOString() }).eq("id", id);
    c.total = total;
  } else if (c.status !== "sending") {
    await db.from("campaigns").update({ status: "sending", updated_at: new Date().toISOString() }).eq("id", id);
  }

  const started = Date.now(), budget = Math.min(Math.max(Number(body.budget_ms) || 40000, 5000), 100000);
  // only one sender at a time per newsletter (admin page and the automatic worker never send the same batch twice)
  const { data: gotLock } = await db.rpc("campaign_lock", { p_id: id, p_secs: Math.ceil(budget / 1000) + 40 });
  if (gotLock === false) return json({ ok: true, done: false, paused: "busy", sent: c.sent, failed: c.failed, total: c.total });
  try {
  // how many the newsletter may still send in this daily window: the database knows both limits (newsletter cap 200, and all mail together 300)
  let allowed;
  { const { data: room, error: roomErr } = await db.rpc("newsletter_room");
    allowed = !roomErr && typeof room === "number" ? room : (S.daily ? S.daily - S.reserve - (await sentToday()) : Infinity); }
  let pausedReason = "", lastError = "";

  const counts = async () => {
    const [a, b] = await Promise.all([
      db.from("campaign_sends").select("subscriber_id", { count: "exact", head: true }).eq("campaign_id", id).eq("status", "sent"),
      db.from("campaign_sends").select("subscriber_id", { count: "exact", head: true }).eq("campaign_id", id).eq("status", "failed"),
    ]);
    return { sent: a.count || 0, failed: b.count || 0 };
  };

  let finished = false;
  while (Date.now() - started < budget) {
    if (allowed <= 0) { pausedReason = "daily_limit"; break; }
    const size = Math.min(50, allowed === Infinity ? 50 : allowed);
    const { data: rows, error: re } = await db.rpc("campaign_next_batch", { p_campaign: id, p_limit: size });
    if (re) { lastError = re.message; break; }
    if (!rows || !rows.length) { finished = true; break; }

    const msgs = [], skipped = [];
    for (const r of rows) {
      if (!EMAIL_RE.test(r.email || "")) { skipped.push(r); continue; }
      const unsub = `${S.origin}/unsubscribe?t=${r.token}`;
      msgs.push({ sid: r.id, to: r.email, subject: c.subject, html: fill(c.body_html, { UNSUB_URL: unsub, EMAIL: r.email }), unsub });
    }
    const out = await sendMany(S, msgs, fetchFn);
    await reportMail(db, "newsletter", out);
    const { results, rate, fatal, error, retryAfter } = out;
    const log = [];
    results.forEach((res, i) => log.push({ campaign_id: id, subscriber_id: msgs[i].sid, status: res.ok ? "sent" : "failed", error: res.ok ? null : String(res.error || "").slice(0, 300) }));
    skipped.forEach((r) => log.push({ campaign_id: id, subscriber_id: r.id, status: "failed", error: "invalid address" }));
    if (log.length) await db.from("campaign_sends").upsert(log, { onConflict: "campaign_id,subscriber_id" });
    allowed -= results.filter((x) => x.ok).length;
    if (fatal) { lastError = fatal; pausedReason = "provider_rejected"; break; }
    if (rate) { lastError = error || "rate limited"; await sleep(Math.min((retryAfter || 2) * 1000, 8000)); if (Date.now() - started > budget - 3000) break; continue; }
    await sleep(300);
  }

  const { sent, failed } = await counts();
  const patch = { sent, failed, updated_at: new Date().toISOString(), last_error: lastError || null };
  if (finished) { patch.status = "sent"; patch.sent_at = new Date().toISOString(); }
  else if (pausedReason) patch.status = "paused";
  await db.from("campaigns").update(patch).eq("id", id);
  return json({ ok: true, done: finished, paused: pausedReason || undefined, error: lastError || undefined, sent, failed, total: c.total });
  } finally { await db.rpc("campaign_unlock", { p_id: id }); }
}

// Supabase / Deno entry point (skipped when the file is imported by tests)
declare const Deno: any;
if (typeof Deno !== "undefined" && (Deno as any).serve) {
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  (Deno as any).serve((req: Request) => handle(req, { env: (Deno as any).env.toObject(), fetchFn: fetch, createClient }).catch((e: any) => json({ ok: false, error: "server_error", message: String(e && e.message || e) }, 500)));
}
