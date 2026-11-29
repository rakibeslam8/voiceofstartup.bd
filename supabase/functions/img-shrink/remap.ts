// Finds the ORIGINAL pictures of manually imported stories again (their picture address was not saved) and puts them back over the
// pictures that were made too small on 29 Nov. Safety: the story page is read like every other import (https, public host, robots.txt),
// and a publisher picture only replaces ours when it LOOKS THE SAME (16x16 grey fingerprint + same shape) and is clearly sharper.
// Table: img_remap_todo (one row per stored picture; done/note filled in here).
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { fetchPicture, okHost, publicHost } from "./img.ts";
import { shrink, look } from "./shrink.ts";


// ---- reading one story page (same safety rules as the news inbox: https, public host, redirects checked, size/time limit, robots.txt respected)
const UA = "Mozilla/5.0 (compatible; VOSBNewsInbox/1.0; +https://www.voiceofstartup.bd)";
const bare = (h: string) => h.toLowerCase().replace(/^www\./, "");
async function fetchText(url: string, max: number, sink?: (s: string) => void, hop = 0): Promise<{ status: number; text: string; url: string }> {
  const u = new URL(url);
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || !okHost(u.hostname) || !(await publicHost(u.hostname))) throw new Error("address not allowed");
  const res = await fetch(u.href, { headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,text/plain;q=0.8", "Accept-Language": "bn,en;q=0.8" }, redirect: "manual", signal: AbortSignal.timeout(20000) });
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location"); if (!loc || hop > 4) throw new Error("too many redirects");
    const nx = new URL(loc, u); if (bare(nx.hostname) !== bare(u.hostname)) throw new Error("redirect to another site");
    return fetchText(nx.href, max, sink, hop + 1);
  }
  if (!res.ok) { try { await res.body?.cancel(); } catch { /* */ } return { status: res.status, text: "", url: u.href };
  }
  const reader = res.body!.getReader(); const parts: Uint8Array[] = []; let n = 0; const dec = new TextDecoder("utf-8");
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    const v = n + value.length > max ? value.slice(0, max - n) : value;
    n += v.length;
    if (sink) sink(dec.decode(v, { stream: true })); else parts.push(v);       // with a sink the page is read piece by piece (big pages never sit in memory)
    if (n >= max) { try { await reader.cancel(); } catch { /* */ } break; }
  }
  if (sink) return { status: res.status, text: "", url: u.href };
  const all = new Uint8Array(n); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return { status: res.status, text: new TextDecoder("utf-8").decode(all), url: u.href };
}
// robots.txt: longest matching rule wins (Allow wins a tie); our reader name first, then "*"; unreadable robots.txt (5xx) = do not read
async function robotsAllows(url: string): Promise<boolean> {
  const u = new URL(url);
  try {
    const r = await fetchText(`https://${u.hostname}/robots.txt`, 300_000);
    if (r.status >= 500) return false; if (r.status !== 200) return true;
    const star: { a: boolean; re: RegExp; len: number }[] = [], mine: typeof star = [];
    let agents: string[] = [], grp: typeof star = [], inAg = false;
    const flush = () => { if (agents.includes("*")) star.push(...grp); if (agents.some((x) => x.includes("vosbnewsinbox"))) mine.push(...grp); agents = []; grp = []; };
    for (const raw of r.text.split(/\r?\n/)) {
      const line = raw.replace(/#.*$/, "").trim(); const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/); if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "user-agent") { if (!inAg) flush(); agents.push(v.toLowerCase()); inAg = true; continue; }
      inAg = false;
      if ((k === "allow" || k === "disallow") && v) grp.push({ a: k === "allow", re: new RegExp("^" + v.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$")), len: v.length });
    }
    flush();
    const rules = mine.length ? mine : star; const path = u.pathname + u.search; let best: (typeof star)[number] | null = null;
    for (const x of rules) if (x.re.test(path) && (!best || x.len > best.len || (x.len === best.len && x.a))) best = x;
    return !best || best.a;
  } catch { return false; }
}

const BAD = /logo|favicon|sprite|icon|avatar|author|profile|placeholder|\/ads?\/|banner|emoji|share|social|pixel|tracking/i;

// every picture address found in a story page, best guesses first (og:image, then page order); small thumbnails are turned into the full-size address
export type PageScan = { head: string; generic: string; cdn: string; keys: string[] };
export function candidates(p: PageScan, pageUrl: string): string[] {
  const unesc = (s: string) => s.replace(/\\u002F/gi, "/").replace(/\\\//g, "/").replace(/&amp;/g, "&").replace(/&#x2F;/gi, "/");
  const found: string[] = [];
  for (const m of p.head.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']/gi)) found.push(unesc(m[1]));
  for (const m of p.head.matchAll(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["'](?:og:image|twitter:image)["']/gi)) found.push(unesc(m[1]));
  // sites built on Quintype (Prothom Alo and others) keep every picture of the story as a short key in a JSON block of the page: address = CDN host + key
  const cdn = p.cdn.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (cdn && p.keys.length) for (const k of p.keys) found.push(`https://${cdn}/${unesc(k).replace(/^\/+/, "")}?w=1600`);
  else for (const m of unesc(p.generic).matchAll(/(?:https?:)?\/\/[^\s"'<>\\()]+?\.(?:jpe?g|png|webp)(?:\?[^\s"'<>\\(),]*)?/gi)) found.push(m[0]);
  const seen = new Set<string>(), out: string[] = [];
  for (let u of found) {
    try {
      if (u.startsWith("//")) u = "https:" + u;
      const x = new URL(u, pageUrl); if (x.protocol !== "https:") continue;
      if (BAD.test(x.pathname)) continue;
      x.pathname = x.pathname.replace(/-\d{2,4}x\d{2,4}(\.(?:jpe?g|png|webp))$/i, "$1");   // WordPress thumbnail -> original
      if (/(^|&)(w|width)=\d+/i.test(x.search)) x.search = "?w=1600";                      // resize hints: ask for a big one (falls back to the plain address)
      const k = x.host + x.pathname; if (seen.has(k)) continue; seen.add(k);
      out.push(x.href);
    } catch { /* skip */ }
  }
  return out.slice(0, 40);
}

// picture size read from the file header only (no decoding): JPEG and PNG. null = unknown (then the picture is decoded)
function headerSize(b: Uint8Array): { w: number; h: number } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length > 24) return { w: (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h: (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23] };
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
  }
  return null;
}
const dist = (a: number[], b: number[]) => (a.length === 256 && b.length === 256 ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / 256 : 999);
type Row = { name: string; post_id: string; kind: string; source_url: string };
type Mine = { row: Row; bytes: number; type: string; w: number; h: number; fp: number[]; best: { d: number; url: string; bytes: Uint8Array; type: string; w: number; h: number } | null };

export async function remapOne(db: SupabaseClient, dry: boolean, t0: number, only?: string, per = 3): Promise<unknown> {
  let q = db.from("img_remap_todo").select("post_id,source_url").eq("done", false); if (only) q = q.eq("post_id", only);
  const { data: first } = await q.limit(1);
  if (!first || !first.length) return { ok: true, done: true, left: 0 };
  const pid = (first[0] as { post_id: string }).post_id, src = (first[0] as { source_url: string }).source_url;
  const { data: rows } = await db.from("img_remap_todo").select("name,post_id,kind,source_url").eq("done", false).eq("post_id", pid);
  const mark = async (names: string[], note: string) => { if (!dry) await db.from("img_remap_todo").update({ done: true, note: note.slice(0, 120), at: new Date().toISOString() }).in("name", names); };
  const all = ((rows || []) as Row[]).slice(0, Math.max(1, Math.min(3, per))); const names = all.map((r) => r.name);

  const scan: PageScan = { head: "", generic: "", cdn: "", keys: [] }; let carry = "";
  const sink = (s: string) => {
    if (scan.head.length < 600_000) scan.head += s.slice(0, 600_000 - scan.head.length);
    if (scan.generic.length < 3_000_000) scan.generic += s.slice(0, 3_000_000 - scan.generic.length);
    const w = carry + s;
    if (!scan.cdn) { const m = w.match(/"cdn[-_]image"\s*:\s*"([^"]+)"/); if (m) scan.cdn = m[1]; }
    for (const m of w.matchAll(/"(?:hero-)?image-s3-key"\s*:\s*"([^"]+)"/g)) scan.keys.push(m[1]);
    carry = w.slice(-300);
  };
  try {
    if (!(await robotsAllows(src))) { await mark(names, "page: robots.txt does not allow"); return { ok: true, post: pid, note: "robots" }; }
    const g = await fetchText(src, 20_000_000, sink);
    if (g.status !== 200) { await mark(names, "page answered " + g.status); return { ok: true, post: pid, note: "page " + g.status }; }
  } catch (e) { const m = String((e as Error).message || e).slice(0, 80); await mark(names, "page error: " + m); return { ok: true, post: pid, note: m }; }

  // our current (too small) pictures
  const mine: Mine[] = [];
  for (const r of all) {
    try {
      const dl = await db.storage.from("post-images").download(r.name); if (dl.error || !dl.data) throw new Error("download");
      const b = new Uint8Array(await dl.data.arrayBuffer());
      const type = dl.data.type || (r.name.endsWith(".png") ? "image/png" : r.name.endsWith(".webp") ? "image/webp" : "image/jpeg");
      const d = await look(b); mine.push({ row: r, bytes: b.length, type, w: d.w, h: d.h, fp: d.fp, best: null });
    } catch { await mark([r.name], "error: could not read our picture"); }
  }
  if (!mine.length) return { ok: true, post: pid, note: "nothing to do" };

  const urls = candidates(scan, src); let tried = 0; const dbg: unknown[] = [];
  for (const u of urls) {
    if (Date.now() - t0 > 85000) break;
    try {
      const p = await fetchPicture(u, src); tried++;
      if (p.type === "image/gif" || p.bytes.length < 15000) continue;
      if (p.bytes.length > 2_500_000) { if (dbg.length < 14) dbg.push({ u: u.slice(-60), kb: Math.round(p.bytes.length / 1024), skip: "heavy" }); continue; }   // a very big original would use too much server memory to compare
      const hs = headerSize(p.bytes);
      if (hs && hs.w * hs.h > 6_000_000) { if (dbg.length < 14) dbg.push({ u: u.slice(-60), w: hs.w, h: hs.h, skip: "huge" }); continue; }
      if (hs && !mine.some((m) => { const ar = (hs.w / hs.h) / (m.w / m.h); return ar > 0.97 && ar < 1.03; })) { if (dbg.length < 14) dbg.push({ u: u.slice(-60), w: hs.w, h: hs.h, skip: "shape" }); continue; }   // cannot be one of ours: not decoded at all
      const d = await look(p.bytes), fp = d.fp;
      if (dbg.length < 14) dbg.push({ u: u.slice(-95), w: d.w, h: d.h, kb: Math.round(p.bytes.length / 1024), d: +dist(mine[0].fp, fp).toFixed(1) });
      for (const m of mine) {
        const dd = dist(m.fp, fp), ar = (d.w / d.h) / (m.w / m.h);
        if (dd < 14 && ar > 0.97 && ar < 1.03 && (!m.best || (dd < 6 && m.best.d < 6 ? d.w > m.best.w : dd < m.best.d))) m.best = { d: dd, url: u, bytes: p.bytes, type: p.type, w: d.w, h: d.h };
      }
    } catch { /* this candidate is not usable: next */ }
  }

  const res: unknown[] = [];
  for (const m of mine) {
    const b = m.best; const n = m.row.name.slice(-14);
    if (!b) { await mark([m.row.name], `no match (${tried} of ${urls.length} pictures tried)`); res.push({ n, note: "no-match" }); continue; }
    let bytes = b.bytes, w = b.w;
    if (b.type !== m.type || bytes.length > 600000) {
      const s = await shrink(bytes, b.type, "same", m.type);
      if (!s) { await mark([m.row.name], "could not convert"); res.push({ n, note: "convert-failed" }); continue; }
      bytes = s.bytes; w = s.w;
    }
    if (w < m.w * 0.97 || !(bytes.length > m.bytes * 1.08 || w > m.w)) { await mark([m.row.name], `not better (ours ${m.w}px ${Math.round(m.bytes / 1024)}KB, theirs ${b.w}px)`); res.push({ n, d: +b.d.toFixed(1), note: "not-better", ours: m.w, theirs: b.w }); continue; }
    if (!dry) {
      const up = await db.storage.from("post-images").upload(m.row.name, bytes, { contentType: m.type, cacheControl: "31536000", upsert: true });
      if (up.error) { await mark([m.row.name], "upload error: " + String(up.error.message).slice(0, 50)); res.push({ n, note: "upload-error" }); continue; }
      await mark([m.row.name], `restored ${w}px ${Math.round(bytes.length / 1024)}KB (was ${m.w}px ${Math.round(m.bytes / 1024)}KB, match ${b.d.toFixed(1)})`);
    }
    res.push({ n, d: +b.d.toFixed(1), from: `${m.w}px/${Math.round(m.bytes / 1024)}KB`, to: `${w}px/${Math.round(bytes.length / 1024)}KB`, note: dry ? "dry-restore" : "restored" });
  }
  return { ok: true, post: pid, candidates: urls.length, tried, res, ...(dry ? { dbg } : {}) };
}
