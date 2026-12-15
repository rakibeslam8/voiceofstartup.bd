// OPTIONAL: exact numbers for the owner's OWN Facebook Page posts/reels through the free Graph API.
// Only used when the secret FB_PAGE_TOKEN is set (Supabase → Edge Functions → Secrets). Without it, nothing here runs.
// The token is sent in a header, is never returned to the browser and never logged. Any failure is reported as a short code and the preview numbers are used instead.
import { dhakaDate } from "./parse.ts";

export type GraphNums = { views: number | null; reactions: number | null; comments: number | null; shares: number | null; date: string; note: string };
const G = "https://graph.facebook.com/v21.0";

async function call(path: string, token: string): Promise<Record<string, any>> {
  const r = await fetch(G + path, { headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(10000) });
  let j: any = null; try { j = await r.json(); } catch { /* */ }
  if (!r.ok) throw new Error("graph " + (j?.error?.code ?? r.status));
  return j || {};
}
const cnt = (o: any): number | null => (o && o.summary && Number.isInteger(o.summary.total_count) ? o.summary.total_count : null);

/** which Facebook object a link points to */
export function fbTarget(u: URL): { type: "video" | "post"; id: string; page?: string } | null {
  const h = u.hostname.toLowerCase().replace(/^(www|m|web|mbasic)\./, "");
  if (h !== "facebook.com" && h !== "fb.com") return null;
  const p = u.pathname.replace(/\/+$/, "");
  let m = p.match(/^\/(?:reel|reels)\/(\d{6,})/) || p.match(/\/videos\/(\d{6,})/);
  if (m) return { type: "video", id: m[1] };
  if (/^\/watch/.test(p) && /^\d{6,}$/.test(u.searchParams.get("v") || "")) return { type: "video", id: u.searchParams.get("v")! };
  m = p.match(/^\/([^/]+)\/posts\/(\d{6,})/);
  if (m) return { type: "post", id: m[2], page: m[1] };
  if (/^\/permalink\.php/.test(p) && /^\d+$/.test(u.searchParams.get("story_fbid") || "") && /^\d+$/.test(u.searchParams.get("id") || "")) return { type: "post", id: u.searchParams.get("story_fbid")!, page: u.searchParams.get("id")! };
  return null;
}

export async function graphNumbers(u: URL, token: string): Promise<GraphNums> {
  const out: GraphNums = { views: null, reactions: null, comments: null, shares: null, date: "", note: "" };
  const t = fbTarget(u);
  if (!t) { out.note = "this link type is not supported by the Facebook numbers (use the post, reel or video link; new pfbid links are not supported)"; return out; }
  if (t.type === "video") {
    const j = await call(`/${t.id}?fields=created_time,reactions.summary(true).limit(0),comments.summary(true).limit(0)`, token);
    out.reactions = cnt(j.reactions); out.comments = cnt(j.comments); out.date = dhakaDate(String(j.created_time || ""));
    try { const v = await call(`/${t.id}?fields=views`, token); if (Number.isInteger(v.views)) out.views = v.views; } catch { /* views are not offered for every video */ }
  } else {
    let pageId = t.page!;
    if (!/^\d+$/.test(pageId)) pageId = String((await call(`/${encodeURIComponent(pageId)}?fields=id`, token)).id || "");
    if (!/^\d+$/.test(pageId)) throw new Error("graph page");
    const j = await call(`/${pageId}_${t.id}?fields=created_time,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)`, token);
    out.reactions = cnt(j.reactions); out.comments = cnt(j.comments); out.date = dhakaDate(String(j.created_time || ""));
    out.shares = j.shares && Number.isInteger(j.shares.count) ? j.shares.count : 0;
  }
  return out;
}
