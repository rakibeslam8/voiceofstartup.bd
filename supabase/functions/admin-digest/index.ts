// Voice of Startup Bangladesh — admin-digest (Supabase Edge Function)
// Sends the owner a short weekly summary e-mail (members, visits, orders, revenue, what is waiting).
// Callers: the weekly schedule (x-cron-secret header, checked against the database vault) or the signed-in owner ("Send test now" in Admin → Today).
// Uses the same e-mail secrets as send-newsletter: RESEND_API_KEY (or BREVO_API_KEY), MAIL_FROM, optional ADMIN_EMAIL / SITE_ORIGIN.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = (Deno.env.get("ADMIN_EMAIL") || "rakib@voiceofstartup.bd").toLowerCase();
const ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGIN = (Deno.env.get("SITE_ORIGIN") || "https://www.voiceofstartup.bd").replace(/\/+$/, "");
const CORS = { "Access-Control-Allow-Origin": "https://www.voiceofstartup.bd", "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const bdt = (n: unknown) => "৳" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const num = (n: unknown) => Number(n || 0).toLocaleString("en-IN");

function parseFrom(from: string) { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from || ""); return m ? { name: m[1].trim(), email: m[2].trim() } : { name: "", email: String(from || "").trim() }; }

function page(d: Record<string, number>) {
  const row = (a: string, b: string, hot = false) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;color:#444">${a}</td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:700;${hot ? "color:#b45309" : ""}">${b}</td></tr>`;
  const todo = Number(d.waiting_payments) + Number(d.followups_due) + Number(d.drafts);
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;padding:20px;color:#111">
  <h2 style="margin:0 0 4px">Weekly summary</h2><p style="margin:0 0 16px;color:#666">Voice of Startup Bangladesh · last ${d.days} days</p>
  <h3 style="margin:16px 0 4px;font-size:15px">Audience</h3><table style="width:100%;border-collapse:collapse">
  ${row("Page views", num(d.page_views))}${row("Visitors", num(d.visitors))}${row("New members", num(d.new_members))}${row("New subscribers", num(d.new_subscribers))}${row("Articles published", num(d.articles_published))}</table>
  <h3 style="margin:16px 0 4px;font-size:15px">Business</h3><table style="width:100%;border-collapse:collapse">
  ${row("PR revenue (verified)", bdt(d.pr_revenue))}${row("Company listing revenue (verified)", bdt(d.listing_revenue))}${row("Competition entry fees (verified)", bdt(d.comp_revenue))}${row("Competition applications", num(d.comp_applications))}${row("New PR orders", num(d.pr_orders))}${row("Company applications", num(d.company_applications))}${row("Investor interests", num(d.investor_interests))}</table>
  <h3 style="margin:16px 0 4px;font-size:15px">Waiting for you${todo ? "" : " — nothing 🎉"}</h3><table style="width:100%;border-collapse:collapse">
  ${row("Payments to verify", num(d.waiting_payments), Number(d.waiting_payments) > 0)}${row("Competition applications to review", num(d.comp_waiting), Number(d.comp_waiting) > 0)}${row("Unpaid orders", bdt(d.unpaid_amount), Number(d.unpaid_amount) > 0)}${row("Unsubmitted order forms", num(d.drafts), Number(d.drafts) > 0)}${row("Follow-ups due", num(d.followups_due), Number(d.followups_due) > 0)}</table>
  <p style="margin:20px 0 0"><a href="${ORIGIN}/admin#/today" style="background:#ff7522;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-weight:700">Open Admin → Today</a></p></div>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  // who is calling: the weekly schedule, or the owner
  let allowed = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("digest_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); allowed = !!u?.user && (u.user.email || "").toLowerCase() === ADMIN_EMAIL && u.user.id === ADMIN_ID; }
  }
  if (!allowed) return json({ ok: false, error: "Not allowed" }, 403);

  const provider = Deno.env.get("RESEND_API_KEY") ? "resend" : Deno.env.get("BREVO_API_KEY") ? "brevo" : "";
  const from = Deno.env.get("MAIL_FROM") || "";
  if (!provider || !from) return json({ ok: false, error: "E-mail is not set up yet. In Supabase → Edge Functions → Secrets add RESEND_API_KEY (or BREVO_API_KEY) and MAIL_FROM — the same ones the newsletter uses." });

  const { data: d, error } = await db.rpc("_digest_data", { p_days: 7 });
  if (error || !d) return json({ ok: false, error: "Could not read the numbers: " + (error?.message || "empty") }, 500);
  const subject = `Weekly summary — ${num(d.page_views)} views, ${bdt(Number(d.pr_revenue) + Number(d.listing_revenue) + Number(d.comp_revenue || 0))} revenue`;
  const html = page(d);
  let r: Response;
  if (provider === "resend") {
    r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" }, body: JSON.stringify({ from, to: [ADMIN_EMAIL], subject, html }) });
  } else {
    const f = parseFrom(from);
    r = await fetch("https://api.brevo.com/v3/smtp/email", { method: "POST", headers: { "api-key": Deno.env.get("BREVO_API_KEY")!, "Content-Type": "application/json", accept: "application/json" }, body: JSON.stringify({ sender: { name: f.name || undefined, email: f.email }, to: [{ email: ADMIN_EMAIL }], subject, htmlContent: html }) });
  }
  if (!r.ok) { const t = await r.text().catch(() => ""); return json({ ok: false, error: `${provider} ${r.status}: ${t.slice(0, 200)}` }, 502); }
  return json({ ok: true, to: ADMIN_EMAIL });
});
