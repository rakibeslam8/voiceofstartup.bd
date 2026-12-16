// brevo-events: receives Brevo transactional webhook events (bounce, blocked, spam, invalid, unsubscribed, delivered)
// and records them with mail_event_record(). Auth: the secret BREVO_WEBHOOK_TOKEN, sent by Brevo as
// "Authorization: Bearer <token>" (or Basic auth whose password is the token). The secret is set by the owner in the dashboard.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });

function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let d = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) d |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return d === 0;
}

function tokenFrom(req: Request): string {
  const h = req.headers.get("authorization") || "";
  if (/^bearer /i.test(h)) return h.slice(7).trim();
  if (/^basic /i.test(h)) {
    try {
      const raw = atob(h.slice(6).trim());
      return raw.slice(raw.indexOf(":") + 1);
    } catch (_) { return ""; }
  }
  return "";
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
  const secret = Deno.env.get("BREVO_WEBHOOK_TOKEN") || "";
  if (secret.length < 16) return json({ ok: false, error: "not_configured" }, 503);
  if (!same(tokenFrom(req), secret)) return json({ ok: false, error: "unauthorized" }, 401);

  const text = await req.text();
  if (text.length > 256 * 1024) return json({ ok: false, error: "too_large" }, 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch (_) { return json({ ok: false, error: "bad_json" }, 400); }
  const list = (Array.isArray(body) ? body : [body]).slice(0, 200);

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  let handled = 0;
  for (const e of list as Record<string, unknown>[]) {
    if (!e || typeof e !== "object") continue;
    const email = typeof e.email === "string" ? e.email : "";
    const event = typeof e.event === "string" ? e.event : "";
    const reason = typeof e.reason === "string" ? e.reason : null;
    if (!email || !event) continue;
    const { error } = await sb.rpc("mail_event_record", { p_email: email, p_event: event, p_reason: reason });
    if (!error) handled++;
  }
  return json({ ok: true, handled });
});
