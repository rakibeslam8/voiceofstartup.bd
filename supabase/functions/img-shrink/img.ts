// Copies ONE picture of a story from the publisher's server so it can be stored in our own bucket (post-images).
// Safety: https only, real public domain names only (no IPs / localhost / internal names), DNS must not point to a private address,
// redirects are checked at every hop, 5 MB limit, 15 s limit, the bytes must really be a picture (checked by file signature).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const MAX = 5 * 1024 * 1024;

export const okHost = (h: string) => {
  h = (h || "").toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) || /^[0-9.]+$/.test(h)) return false;
  return !(h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".localhost") || h.endsWith(".lan") || h.endsWith(".home"));
};
const privIp = (ip: string) => {
  if (ip.includes(":")) { const l = ip.toLowerCase(); return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:"); }
  const p = ip.split(".").map(Number); if (p.length !== 4 || p.some((x) => isNaN(x))) return true;
  return p[0] === 10 || p[0] === 127 || p[0] === 0 || (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127) || p[0] >= 224;
};
export async function publicHost(h: string): Promise<boolean> {
  try {
    const out: string[] = [];
    try { out.push(...(await Deno.resolveDns(h, "A"))); } catch { /* none */ }
    try { out.push(...(await Deno.resolveDns(h, "AAAA"))); } catch { /* none */ }
    return !(out.length && out.some(privIp));
  } catch { return true; }   // lookup not available: the name checks still apply
}
function sniff(h: Uint8Array): { type: string; ext: string } | null {
  if (h[0] === 0xff && h[1] === 0xd8) return { type: "image/jpeg", ext: "jpg" };
  if (h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e) return { type: "image/png", ext: "png" };
  if (h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46) return { type: "image/gif", ext: "gif" };
  if (h[0] === 0x52 && h[1] === 0x49 && h[8] === 0x57 && h[9] === 0x45) return { type: "image/webp", ext: "webp" };
  return null;
}

async function once(src: string, referer: string): Promise<Uint8Array> {
  let url = new URL(src);
  for (let hop = 0; hop < 5; hop++) {
    if (url.protocol !== "https:" || (url.port && url.port !== "443") || !okHost(url.hostname)) throw new Error("picture address not allowed");
    if (!(await publicHost(url.hostname))) throw new Error("picture address not allowed");
    const res = await fetch(url.href, { headers: { "User-Agent": UA, Accept: "image/jpeg,image/png,image/webp,image/gif;q=0.9,*/*;q=0.1", ...(referer ? { Referer: referer } : {}) }, redirect: "manual", signal: AbortSignal.timeout(15000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) { url = new URL(res.headers.get("location")!, url); continue; }
    if (!res.ok) { try { await res.body?.cancel(); } catch { /* */ } throw new Error(`picture answered ${res.status}`); }
    const len = Number(res.headers.get("content-length") || 0); if (len && len > MAX) { try { await res.body?.cancel(); } catch { /* */ } throw new Error("picture too large"); }
    const reader = res.body!.getReader(); const parts: Uint8Array[] = []; let n = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      n += value.length; if (n > MAX) { try { await reader.cancel(); } catch { /* */ } throw new Error("picture too large"); }
      parts.push(value);
    }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  throw new Error("too many redirects");
}

export async function fetchPicture(src: string, referer: string): Promise<{ bytes: Uint8Array; type: string; ext: string }> {
  let bytes: Uint8Array;
  try { bytes = await once(src, referer); }
  catch (e) { if (/\?w=1600$/.test(src)) bytes = await once(src.replace(/\?w=1600$/, ""), referer); else throw e; }   // a resize hint some sites do not understand: ask for the original
  if (bytes.length < 1200) throw new Error("picture too small");
  const t = sniff(bytes); if (!t) throw new Error("not a picture file");
  return { bytes, ...t };
}
