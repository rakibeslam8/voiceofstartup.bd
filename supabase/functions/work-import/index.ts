// Voice of Startup Bangladesh — "Paste a link" for Admin → Ads & PR → Our work.
// The signed-in OWNER pastes the address of a post / reel / video / article; this function reads that page's public link-preview tags
// on the server (browsers cannot, because of CORS) and returns title, kind, date, picture address and any public numbers.
// The picture itself is copied by the admin's browser through the existing import-article picture relay + the normal upload, so image storage is unchanged.
// Safety: owner only; http/https only; private & internal addresses are refused (also after redirects); size and time limits; nothing is saved here.
import { parseWork } from "./parse.ts";
import { graphNumbers } from "./graph.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const UA_BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
// Facebook and Instagram show their public preview tags to link-preview robots (this is how a pasted link gets its card in chats)
const UA_PREVIEW = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
const MAX_HTML = 2_500_000;

const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

/* owner only (this feature belongs to the PR admin, which editors cannot open) */
async function isOwner(tok: string): Promise<boolean> {
  if (!tok) return false;
  try {
    const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: KEY, Authorization: "Bearer " + tok } });
    if (!u.ok) return false;
    const j = await u.json();
    return String(j?.email || "").toLowerCase() === ADMIN_EMAIL && String(j?.id || "") === ADMIN_ID;
  } catch { return false; }
}

/* ---------- address safety (same rules as import-article) ---------- */
function privateIp(ip: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") || v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("::ffff:");
}
async function assertPublic(u: URL) {
  if (!/^https?:$/.test(u.protocol)) throw new Error("bad-url");
  if (u.username || u.password) throw new Error("bad-url");
  if (u.port && !["80", "443"].includes(u.port)) throw new Error("bad-url");
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || !h.includes(".") && !h.includes(":")) throw new Error("bad-url");
  if (/^[\d.]+$/.test(h) || h.includes(":")) { if (privateIp(h)) throw new Error("bad-url"); return; }
  for (const t of ["A", "AAAA"] as const) {
    try { const r = await Deno.resolveDns(h, t); if (r.some((ip) => privateIp(String(ip)))) throw new Error("bad-url"); }
    catch (e) { if ((e as Error).message === "bad-url") throw e; /* no record of this type: the checks above still apply */ }
  }
}
async function safeFetch(start: string, init: RequestInit, ms: number): Promise<Response> {
  let url = new URL(start);
  for (let hop = 0; hop < 5; hop++) {
    await assertPublic(url);
    const res = await fetch(url.href, { ...init, redirect: "manual", signal: AbortSignal.timeout(ms) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location")!, url); continue; }
    (res as unknown as { _final: string })._final = url.href;
    return res;
  }
  throw new Error("too-many-redirects");
}
/* reads at most `max` bytes — the preview tags are always near the top */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const reader = res.body!.getReader(); const parts: Uint8Array[] = []; let n = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    if (n + value.length > max) { try { await reader.cancel(); } catch { /* */ } const keep = max - n; if (keep > 0) { parts.push(value.slice(0, keep)); n += keep; } break; }
    n += value.length; parts.push(value);
  }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
const isSocial = (h: string) => /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch|instagram\.com)$/.test(h);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "POST only" }, 405);
  const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!(await isOwner(tok))) return json(req, { ok: false, error: "Sign in with the owner account to use this." }, 401);

  let payload: { url?: unknown } = {}; try { payload = await req.json(); } catch { /* */ }
  let link = String(payload?.url || "").trim().slice(0, 700);
  if (link && !/^https?:\/\//i.test(link)) link = "https://" + link;
  let page: URL; try { page = new URL(link); } catch { return json(req, { ok: false, error: "That does not look like a web address. Paste the full link (https://…)." }); }

  try {
    const social = isSocial(page.hostname.toLowerCase());
    const res = await safeFetch(page.href, { headers: { "User-Agent": social ? UA_PREVIEW : UA_BROWSER, Accept: "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.9" } }, 15000);
    const fin = (res as unknown as { _final?: string })._final || page.href;
    const fu = new URL(fin);
    if (social && /^\/(login|checkpoint|recover)\b/i.test(fu.pathname)) return json(req, { ok: false, error: "Facebook asked for a sign-in, so this post is not public (or Facebook blocked reading it). Fill the form by hand." });
    if (res.status === 401 || res.status === 403 || res.status === 429) return json(req, { ok: false, error: "This website does not allow automatic reading right now. Fill the form by hand." });
    if (!res.ok) return json(req, { ok: false, error: `The website answered with an error (${res.status}). Check the link and try again.` });
    const ct = res.headers.get("content-type") || "";
    if (ct && !/html|xml/i.test(ct)) return json(req, { ok: false, error: "That link is not a web page. Paste the link of the post, reel or article page." });
    const bytes = await readCapped(res, MAX_HTML);
    const html = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const meta = parseWork(html, fin);
    if (!meta.title && !meta.image && !meta.found.length) return json(req, { ok: false, error: "Nothing readable was found on this page (it may be private, or it loads its content with JavaScript). Fill the form by hand." });
    // optional exact numbers from the owner's own Page (only when the secret FB_PAGE_TOKEN exists)
    let graph = "off";
    const tok2 = Deno.env.get("FB_PAGE_TOKEN") || "";
    if (tok2 && /(^|\.)(facebook\.com|fb\.com)$/.test(fu.hostname.toLowerCase())) {
      try {
        const g = await graphNumbers(fu, tok2);
        if (g.note) graph = "skipped: " + g.note;
        else {
          for (const k of ["views", "reactions", "comments", "shares"] as const) { if (g[k] != null) { meta[k] = g[k]; if (!meta.found.includes(k)) meta.found.push(k); } }
          if (g.date) { meta.date = g.date; if (!meta.found.includes("date")) meta.found.push("date"); }
          graph = "used";
        }
      } catch (e) { graph = "failed: " + String((e as Error).message || "error").replace(/[^\w .:-]/g, "").slice(0, 40); }
    }
    return json(req, { ok: true, meta, pageUrl: page.href, finalUrl: fin, graph });
  } catch (e) {
    const m = (e as Error).message || "";
    if (m === "bad-url") return json(req, { ok: false, error: "That address cannot be opened (only public websites are allowed)." });
    if (/timed out|timeout|abort/i.test(m)) return json(req, { ok: false, error: "The website took too long to answer. Try again." });
    return json(req, { ok: false, error: "Could not read that page: " + m.slice(0, 120) });
  }
});
