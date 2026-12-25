// Voice of Startup Bangladesh — img-crop (Supabase Edge Function)
// Cuts the publisher's own banner strip (e.g. "First with the news 24/7 | bdnews24.com") off the BOTTOM of cover pictures.
// Only the bottom is cut, never the sides. Callers: owner (signed in) or the schedule secret. Nothing here is public.
// Body: { mode: "probe", urls: [...] }  -> reports size + a coarse picture of the bottom part (nothing is saved)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { ImageMagick, initializeImageMagick, MagickFormat, MagickGeometry } from "npm:@imagemagick/magick-wasm@0.0.30";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
let ready: Promise<void> | null = null;
const init = () => (ready ??= (async () => { const wasm = await Deno.readFile(new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.30"))); await initializeImageMagick(wasm); })());

// our own storage only
const mine = (u: string) => u.startsWith(`${URL_}/storage/v1/object/public/post-images/`);

async function grid(bytes: Uint8Array, fromFrac: number, cols: number, rows: number) {
  await init();
  const out: string[] = [], redRows: number[] = []; let w = 0, h = 0;
  ImageMagick.read(bytes, (img) => {
    img.autoOrient(); w = img.width; h = img.height;
    const y0 = Math.floor(h * fromFrac);
    img.clone((full) => {
      const g1 = new MagickGeometry(200, 100); g1.ignoreAspectRatio = true; full.resize(g1);
      full.getPixels((px) => {
        const b = px.toByteArray(0, 0, 200, 100, "RGB")!;
        for (let y = 0; y < 100; y++) { let r = 0; for (let x = 0; x < 120; x++) { const i = (y * 200 + x) * 3; if (b[i] > 170 && b[i + 1] < 90 && b[i + 2] < 90) r++; } redRows.push(Math.round((r / 120) * 100)); }
      });
    });
    img.clone((c) => {
      c.crop(new MagickGeometry(0, y0, w, h - y0)); const g = new MagickGeometry(cols, rows); g.ignoreAspectRatio = true; c.resize(g);
      c.getPixels((px) => {
        const b = px.toByteArray(0, 0, cols, rows, "RGB")!; const L = " .:-=+*#%@";
        for (let y = 0; y < rows; y++) { let s = ""; for (let x = 0; x < cols; x++) { const i = (y * cols + x) * 3, r = b[i], gg = b[i + 1], bb = b[i + 2]; if (r > 170 && gg < 90 && bb < 90) s += "R"; else { const lum = (0.3 * r + 0.59 * gg + 0.11 * bb) / 255; s += L[Math.min(9, Math.floor(lum * 10))]; } } out.push(s); }
      });
    });
  });
  return { w, h, redRows, grid: out };
}


/* ---- banner detector: the publisher's strip is a flat-coloured band at the very bottom, about 10% of the height ---- */
// window = the part of the strip's width that holds only flat background (no text / logo)
const WIN: Record<string, [number, number]> = { "bdnews24.com": [0.006, 0.04], "thedailystar.net": [0.05, 0.7], "tbsnews.net": [0.6, 0.78], "dhakapost.com": [0.33, 0.55] };
// allowed band thickness (share of the picture height); Dhaka Post strip is about 15%
const RANGE: Record<string, [number, number]> = { "dhakapost.com": [0.11, 0.19] };
const SRC_OF = (site: string) => Object.keys(WIN).find((k) => site === k || site.endsWith("." + k));
type Det = { crop: number | null; why: string; thick?: number; h?: number; w?: number; top?: number };

/* ---- GENERIC strip finder: works for any source, no per-site setup ----
   A publisher strip (name / logo / tagline) is a band along the BOTTOM edge that is
   (1) mostly ONE flat colour, (2) 5-20% of the height, (3) cut off from the picture by a sharp edge that runs across
   most of the width, and (4) holds a little text / logo. Anything else is left alone. */
function genericStrip(b: Uint8Array, W: number, H: number): { bottom: number; top: number; note: string } {
  const med = (arr: number[]) => { arr.sort((m, n) => m - n); return arr[arr.length >> 1]; };
  const dist = (p: number[], q: number[]) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
  const maxRows = Math.min(H >> 1, Math.ceil(H * 0.24));
  const look = (fromTop: boolean) => {
    const ry = (i: number) => (fromTop ? i : H - 1 - i);          // i = 0 is the picture edge
    const rowMed = (i: number) => { const y = ry(i), R: number[] = [], G: number[] = [], B: number[] = []; for (let x = 0; x < W; x++) { const j = (y * W + x) * 3; R.push(b[j]); G.push(b[j + 1]); B.push(b[j + 2]); } return [med(R), med(G), med(B)]; };
    const rowFlat = (i: number, m: number[]) => { const y = ry(i); let ok = 0; for (let x = 0; x < W; x++) { const j = (y * W + x) * 3; if (Math.abs(b[j] - m[0]) <= 12 && Math.abs(b[j + 1] - m[1]) <= 12 && Math.abs(b[j + 2] - m[2]) <= 12) ok++; } return ok / W; };
    const ref = rowMed(2);
    let n = 3, flatSum = rowFlat(2, ref), rows = 1, bad = 0, last = 3;
    for (; n < maxRows + 4; n++) {      // a row belongs to the band if its middle colour matches OR much of it is the band colour; up to 2 odd rows in a row (a tall logo) are tolerated
      const m = rowMed(n), f = rowFlat(n, ref);
      if (dist(m, ref) <= 10 || f >= 0.35) { bad = 0; last = n + 1; flatSum += f; rows++; } else if (++bad > 2) break;
    }
    n = last;
    const frac = n / H;
    const mt = () => `f=${(frac * 100).toFixed(1)} a=${(flatSum / rows).toFixed(2)}`;
    if (frac < 0.05 || frac > 0.2) return { cut: 0, why: `band ${(frac * 100).toFixed(1)}%` };
    const avgFlat = flatSum / rows; if (avgFlat < 0.55) return { cut: 0, why: `band not flat enough ${mt()}` };
    if (avgFlat > 0.985) return { cut: 0, why: "band has no text/logo" };
    // edge: the two rows just outside the band must differ from the band colour across most of the width
    let jump = 0; const y1 = ry(Math.min(n, H - 1)), y2 = ry(Math.min(n + 1, H - 1));
    for (let x = 0; x < W; x++) { let d1 = 0, d2 = 0; for (let c = 0; c < 3; c++) { d1 = Math.max(d1, Math.abs(b[(y1 * W + x) * 3 + c] - ref[c])); d2 = Math.max(d2, Math.abs(b[(y2 * W + x) * 3 + c] - ref[c])); } if (d1 > 16 && d2 > 16) jump++; }
    const plain = Math.min(ref[0], ref[1], ref[2]) > 235 || Math.max(ref[0], ref[1], ref[2]) < 20;   // white / black backdrops are common in ordinary photos: be stricter there
    if (jump / W < (plain ? 0.9 : 0.75)) return { cut: 0, why: `no sharp edge ${mt()} j=${(jump / W).toFixed(2)}${plain ? " plain" : ""}` };
    // the strip has a flat margin at its top (above the text): two rows just below the edge row are flat across the width
    if (rowFlat(n - 3, ref) < 0.85 || rowFlat(n - 4, ref) < 0.85) return { cut: 0, why: `no flat margin ${mt()}` };
    return { cut: n + 1, why: `ok ${mt()} j=${(jump / W).toFixed(2)}` };                                // + 1: also drop the edge row
  };
  const bt = look(false), tp = { cut: 0, why: "top not checked" };   // top strips are not looked for: flat skies / backdrops at the top of a photo look the same and a wrong cut would damage a good photo
  return { bottom: bt.cut, top: tp.cut, note: `bottom ${bt.why}, top ${tp.why}` };
}

const GENERIC_ON = true;   // sources without their own rule use the generic strip finder (tested: 0 false cuts on ~84 strip-free covers; finds ~80-95% of flat-colour strips)
async function detect(bytes: Uint8Array, site: string, forceGeneric = false): Promise<Det> {
  const k = forceGeneric ? undefined : SRC_OF(site);
  await init();
  let res: Det = { crop: null, why: "?" };
  if (!k && !forceGeneric && !GENERIC_ON) return { crop: null, why: "source has no banner" };
  if (!k) {   // source without its own rule: use the generic finder
    ImageMagick.read(bytes, (img) => {
      img.autoOrient(); const w = img.width, h = img.height;
      if (w < 300 || h < 150) { res = { crop: null, why: "too small", w, h }; return; }
      img.clone((c) => {
        const W = 400, H = Math.max(40, Math.round((h * W) / w)); const g = new MagickGeometry(W, H); g.ignoreAspectRatio = true; c.resize(g);
        c.getPixels((px) => {
          const b = px.toByteArray(0, 0, W, H, "RGB")!; const r = genericStrip(b, W, H);
          if (!r.bottom && !r.top) { res = { crop: null, why: "generic: " + r.note, w, h }; return; }
          const end = r.bottom ? Math.floor(((H - r.bottom) * h) / H) : h, start = r.top ? Math.ceil((r.top * h) / H) : 0;
          if ((end - start) / h < 0.78) { res = { crop: null, why: "generic: would cut too much", w, h }; return; }
          res = { crop: end, top: start, why: "ok generic: " + r.note, thick: ((h - end) + start) / h, w, h };
        });
      });
    });
    return res;
  }
  ImageMagick.read(bytes, (img) => {
    img.autoOrient(); const w = img.width, h = img.height;
    if (w < 300 || h < 150) { res = { crop: null, why: "too small", w, h }; return; }
    if ((k === "thedailystar.net" || k === "tbsnews.net") && w > 800) { res = { crop: null, why: "large picture, no banner expected", w, h }; return; }
    img.clone((c) => {
      const W = 400, H = Math.max(20, Math.round((h * W) / w)); const g = new MagickGeometry(W, H); g.ignoreAspectRatio = true; c.resize(g);
      c.getPixels((px) => {
        const b = px.toByteArray(0, 0, W, H, "RGB")!; const xa = Math.floor(W * WIN[k][0]), xb = Math.floor(W * WIN[k][1]);
        const med = (arr: number[]) => { arr.sort((m, n) => m - n); return arr[arr.length >> 1]; };
        const rm: number[][] = [], rf: number[] = [];
        for (let y = 0; y < H; y++) {
          const R: number[] = [], G: number[] = [], B: number[] = [];
          for (let x = xa; x < xb; x++) { const i = (y * W + x) * 3; R.push(b[i]); G.push(b[i + 1]); B.push(b[i + 2]); }
          const m = [med(R.slice()), med(G.slice()), med(B.slice())]; rm.push(m);
          let ok = 0; for (let j = 0; j < R.length; j++) if (Math.abs(R[j] - m[0]) <= 10 && Math.abs(G[j] - m[1]) <= 10 && Math.abs(B[j] - m[2]) <= 10) ok++;
          rf.push(ok / R.length);
        }
        const dist = (p: number[], q: number[]) => Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2]));
        const ref = rm[H - 3]; let y = H - 3;
        while (y > 0 && rf[y] >= 0.95 && dist(rm[y], ref) <= 10) y--;
        const top = y + 1, thick = H - top, frac = thick / H;
        const [lo, hi] = RANGE[k] || [0.07, 0.14];
        if (frac < lo || frac > hi) { res = { crop: null, why: `band ${(frac * 100).toFixed(1)}% not ${Math.round(lo * 100)}-${Math.round(hi * 100)}%`, thick: frac, w, h }; return; }
        const above = Math.max(dist(rm[top - 1], ref), dist(rm[Math.max(0, top - 2)], ref)); if (above < 6 && rf[top - 1] >= 0.9) { res = { crop: null, why: "no edge above band", thick: frac, w, h }; return; }
        res = { crop: Math.floor(((top - 1) * h) / H), why: "ok", thick: frac, w, h };
      });
    });
  });
  return res;
}


/* ---- cover fit score (0-100) for the big top-story box: little crop, enough pixels, a real photo (not a logo / flat poster) ---- */
type Fit = { w: number; h: number; fit: number; note: string };
const TARGET_AR = 1.65;   // the top-story picture box is between 1.5 and 1.78 wide
async function fitOf(bytes: Uint8Array, cropY?: number): Promise<Fit> {
  await init();
  let res: Fit = { w: 0, h: 0, fit: 0, note: "unreadable" };
  ImageMagick.read(bytes, (img) => {
    img.autoOrient(); const w = img.width, h = cropY && cropY > 0 && cropY < img.height ? cropY : img.height;
    img.clone((c) => {
      if (h < c.height) { c.crop(new MagickGeometry(0, 0, c.width, h)); c.resetPage(); }
      const N = 64, g = new MagickGeometry(N, N); g.ignoreAspectRatio = true; c.resize(g);
      c.getPixels((px) => {
        const b = px.toByteArray(0, 0, N, N, "RGB")!;
        const bins = new Map<number, number>(); let flat = 0, cnt = 0;
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const i = (y * N + x) * 3, key = ((b[i] >> 4) << 8) | ((b[i + 1] >> 4) << 4) | (b[i + 2] >> 4);
          bins.set(key, (bins.get(key) || 0) + 1);
          if (x < N - 1 && y < N - 1) {
            const r = i + 3, d = i + N * 3;
            const m = Math.max(Math.abs(b[i] - b[r]), Math.abs(b[i + 1] - b[r + 1]), Math.abs(b[i + 2] - b[r + 2]), Math.abs(b[i] - b[d]), Math.abs(b[i + 1] - b[d + 1]), Math.abs(b[i + 2] - b[d + 2]));
            if (m <= 4) flat++; cnt++;
          }
        }
        let top = 0; for (const v of bins.values()) if (v > top) top = v;
        const nb = bins.size, topShare = top / (N * N), flatF = flat / cnt;
        const ar = w / h, loss = ar > TARGET_AR ? 1 - TARGET_AR / ar : 1 - ar / TARGET_AR;
        const clamp = (v: number) => Math.max(0, Math.min(100, v));
        const A = clamp(100 - (loss - 0.05) * 500), B = clamp(((w - 400) / 400) * 100);
        const graphic = nb < 150 || (topShare > 0.3 && flatF > 0.55) || flatF > 0.75;
        const C = graphic ? 25 : 100;
        res = { w, h, fit: Math.round(Math.min(A, B, C)), note: `ar=${ar.toFixed(2)} crop=${Math.round(loss * 100)}% A=${Math.round(A)} B=${Math.round(B)} C=${C} nb=${nb} top=${Math.round(topShare * 100)}% flat=${Math.round(flatF * 100)}%` };
      });
    });
  });
  return res;
}
async function saveFit(db: ReturnType<typeof createClient>, postId: string, f: Fit) {
  await db.from("posts").update({ cover_fit: f.fit, cover_w: f.w, cover_h: f.h, cover_fit_note: f.note.slice(0, 200) }).eq("id", postId);
}
async function fitOnly(db: ReturnType<typeof createClient>, row: { post_id: string; image_url: string }) {
  try {
    if (!mine(row.image_url)) return "error";
    const r = await fetch(row.image_url); if (!r.ok) return "error";
    const f = await fitOf(new Uint8Array(await r.arrayBuffer())); await saveFit(db, row.post_id, f); return "fit";
  } catch { return "error"; }
}

async function cropBytes(bytes: Uint8Array, cropY: number, topY = 0): Promise<{ bytes: Uint8Array; type: string; ext: string; w: number; h: number } | null> {
  await init(); let out: Uint8Array | null = null, type = "image/webp", ext = "webp", w = 0, h = 0;
  const head = bytes;
  const fmt = head[0] === 0xff && head[1] === 0xd8 ? MagickFormat.Jpeg : head[0] === 0x89 && head[1] === 0x50 ? MagickFormat.Png : MagickFormat.WebP;
  if (fmt === MagickFormat.Jpeg) { type = "image/jpeg"; ext = "jpg"; } else if (fmt === MagickFormat.Png) { type = "image/png"; ext = "png"; }
  ImageMagick.read(bytes, (img) => {
    img.autoOrient(); w = img.width;
    img.crop(new MagickGeometry(0, topY, img.width, cropY - topY)); img.resetPage();
    img.strip(); if (fmt !== MagickFormat.Png) img.quality = 90; h = img.height;
    img.write(fmt, (d) => { out = new Uint8Array(d); });
  });
  if (!out || (out as Uint8Array).length < 1200) return null;
  return { bytes: out, type, ext, w, h };
}
const rnd = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n))).map((x) => "abcdefghijklmnopqrstuvwxyz0123456789"[x % 36]).join("");

async function applyOne(db: ReturnType<typeof createClient>, row: { post_id: string; site: string; image_url: string }) {
  // claim the post first (so two runs at the same time never take the same one), then fill in the result
  const claim = await db.from("cover_crop_log").insert({ post_id: row.post_id, site: row.site, old_url: row.image_url, status: "none", note: "working" }).select("id").single();
  if (claim.error || !claim.data) return "error";
  const log = (o: Record<string, unknown>) => db.from("cover_crop_log").update(o).eq("id", claim.data.id);
  try {
    if (!mine(row.image_url)) { await log({ status: "error", note: "not our storage" }); return "error"; }
    const r = await fetch(row.image_url); if (!r.ok) { await log({ status: "error", note: `picture answered ${r.status}` }); return "error"; }
    const bytes = new Uint8Array(await r.arrayBuffer());
    const d = await detect(bytes, row.site);
    if (d.crop == null) { await log({ status: "none", note: d.why, w: d.w, h: d.h }); try { await saveFit(db, row.post_id, await fitOf(bytes)); } catch { /* score later */ } return "none"; }
    const c = await cropBytes(bytes, d.crop, d.top || 0); if (!c) { await log({ status: "error", note: "could not crop" }); return "error"; }
    const dt = new Date(), path = `import/cropped/${dt.getUTCFullYear()}${String(dt.getUTCMonth() + 1).padStart(2, "0")}/${Date.now().toString(36)}${rnd(4)}.${c.ext}`;
    const up = await db.storage.from("post-images").upload(path, c.bytes, { contentType: c.type, cacheControl: "31536000", upsert: false });
    if (up.error) { await log({ status: "error", note: "upload: " + up.error.message.slice(0, 80) }); return "error"; }
    const nu = `${URL_}/storage/v1/object/public/post-images/${path}`;
    const { error } = await db.from("posts").update({ image_url: nu }).eq("id", row.post_id).eq("image_url", row.image_url);
    if (error) { await log({ status: "error", note: "save: " + error.message.slice(0, 80) }); return "error"; }
    await log({ status: "cropped", new_url: nu, crop_y: d.crop, w: c.w, h: d.h, note: d.top ? `top ${d.top}px cut` : d.why.startsWith("ok generic") ? "generic" : "working" });
    try { await saveFit(db, row.post_id, d.top ? await fitOf(c.bytes) : await fitOf(bytes, d.crop)); } catch { /* score later */ }
    return "cropped";
  } catch (e) { await log({ status: "error", note: String((e as Error).message || e).slice(0, 100) }); return "error"; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  let allowed = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("news_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); const user = u?.user; if (user && (user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true; }
  }
  if (!allowed) return json({ ok: false, error: "Not allowed" }, 403);
  const body = await req.json().catch(() => ({})) as { mode?: string; urls?: string[]; from?: number; limit?: number; items?: { id: string; url: string; site: string }[]; generic?: boolean };
  if (body.mode === "probe") {
    const res: unknown[] = [];
    for (const u of (body.urls || []).slice(0, 6)) {
      if (!mine(u)) { res.push({ url: u, error: "not our storage" }); continue; }
      try { const r = await fetch(u); const bytes = new Uint8Array(await r.arrayBuffer()); res.push({ url: u.split("/").pop(), bytes: bytes.length, ...(await grid(bytes, body.from ?? 0.6, 64, 20)) }); }
      catch (e) { res.push({ url: u, error: String((e as Error).message || e).slice(0, 120) }); }
    }
    return json({ ok: true, res });
  }
  if (body.mode === "apply") {
    const { data: todo, error } = await db.rpc("img_crop_todo", { p_limit: Math.min(Math.max(body.limit || 3, 1), 6) });
    if (error) return json({ ok: false, error: error.message }, 500);
    const by: Record<string, number> = {};
    const lim = Math.min(Math.max(body.limit || 3, 1), 6);
    for (const row of (todo || []) as { post_id: string; site: string; image_url: string }[]) { const r = await applyOne(db, row); by[r] = (by[r] || 0) + 1; }
    // spare capacity: give the newest already-checked articles their fit score
    let extra = 0;
    if ((todo || []).length < lim) {
      const { data: ft } = await db.rpc("img_fit_todo", { p_limit: lim - (todo || []).length });
      for (const row of (ft || []) as { post_id: string; site: string; image_url: string }[]) { const r = await fitOnly(db, row); by[r] = (by[r] || 0) + 1; extra++; }
    }
    return json({ ok: true, did: (todo || []).length + extra, by });
  }
  if (body.mode === "fit") {   // test / repair: score given articles now and show the numbers
    const res: unknown[] = [];
    for (const id of ((body as { ids?: string[] }).ids || []).slice(0, 8)) {
      const { data: p } = await db.from("posts").select("id,image_url,slug").eq("id", id).maybeSingle();
      if (!p || !p.image_url || !mine(p.image_url)) { res.push({ id, error: "no picture of ours" }); continue; }
      try { const r = await fetch(p.image_url); const f = await fitOf(new Uint8Array(await r.arrayBuffer())); await saveFit(db, p.id, f); res.push({ id, slug: p.slug.slice(0, 40), ...f }); }
      catch (e) { res.push({ id, error: String((e as Error).message || e).slice(0, 100) }); }
    }
    return json({ ok: true, res });
  }
  if (body.mode === "undo") {
    const { data: rows } = await db.from("cover_crop_log").select("id,post_id,old_url,new_url").eq("status", "cropped").limit(body.limit || 200);
    let n = 0;
    for (const r of rows || []) { const { error } = await db.from("posts").update({ image_url: r.old_url }).eq("id", r.post_id).eq("image_url", r.new_url); if (!error) { n++; await db.from("cover_crop_log").update({ status: "undone" }).eq("id", r.id); } }
    return json({ ok: true, undone: n });
  }
  if (body.mode === "detect") {
    const res: unknown[] = [];
    for (const it of (body.items || []).slice(0, 14)) {
      if (!mine(it.url)) { res.push({ id: it.id, error: "not our storage" }); continue; }
      try { const r = await fetch(it.url); const bytes = new Uint8Array(await r.arrayBuffer()); const d = await detect(bytes, it.site, !!body.generic); res.push({ id: it.id, site: it.site, ...d, thick: d.thick ? Math.round(d.thick * 1000) / 10 : undefined }); }
      catch (e) { res.push({ id: it.id, error: String((e as Error).message || e).slice(0, 100) }); }
    }
    return json({ ok: true, res });
  }
  return json({ ok: false, error: "unknown mode" }, 400);
});
