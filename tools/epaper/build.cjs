#!/usr/bin/env node
/* Makes the PDF and the 8 page pictures of every issue that needs them and uploads them through the edge function epaper-upload.
   The real /epaper page is opened in a headless browser (so the files look exactly like the reader, with the same ads) and printed / photographed.
   Env: FN_URL (epaper-upload URL), BACKUP_TOKEN (repository secret, never printed), MAX (issues per run, default 3).
   Test mode (no network, no upload):  EPAPER_FIXTURE=<json of one epaper_get answer> EPAPER_BODIES_FIXTURE=<json of an epaper_bodies answer> DRY_OUT=<folder> node tools/epaper/build.cjs 2026-12-26
   The pages are 1000 x 1520 px newspaper pages laid out by js/epaper-layout.js; the picture of a page is a screenshot of that element, the PDF has one 1000 x 1520 px sheet per page. */
const fs = require("fs"), path = require("path"), http = require("http");
const { ROOT, rpc, todoFrom } = require("./common.cjs");
const { chromium } = require("playwright");
const FN = process.env.FN_URL, TOKEN = process.env.BACKUP_TOKEN, DRY = process.env.DRY_OUT, FIX = process.env.EPAPER_FIXTURE, FIXB = process.env.EPAPER_BODIES_FIXTURE, FIXT = process.env.EPAPER_TITLES_FIXTURE;
if (!DRY && (!FN || !TOKEN)) { console.error("FN_URL and BACKUP_TOKEN are required"); process.exit(1); }
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };

function serve() {   // tiny static server for the repository folder
  return new Promise((res) => {
    const s = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p === "/") p = "/index.html";
      let f = path.join(ROOT, p); if (!f.startsWith(ROOT)) { rsp.writeHead(403).end(); return; }
      if (!fs.existsSync(f) && fs.existsSync(f + ".html")) f += ".html";
      if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404).end("not found"); return; }
      rsp.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(rsp);
    }).listen(0, "127.0.0.1", () => res({ s, port: s.address().port }));
  });
}
async function up(name, buf, ctype) {
  if (DRY) { fs.mkdirSync(DRY, { recursive: true }); fs.writeFileSync(path.join(DRY, name), buf); return; }
  for (let i = 1; i <= 3; i++) {
    const r = await fetch(`${FN}?a=put&name=${encodeURIComponent(name)}`, { method: "POST", headers: { "x-backup-token": TOKEN, "content-type": ctype }, body: buf });
    if (r.ok) return;
    if (i === 3) throw new Error(`upload ${name}: HTTP ${r.status} ${(await r.text()).slice(0, 160)}`);
    await new Promise((x) => setTimeout(x, 2000 * i));
  }
}
const callJson = async (q) => { const r = await fetch(`${FN}?${q}`, { method: "POST", headers: { "x-backup-token": TOKEN } }); if (!r.ok) throw new Error(`${q}: HTTP ${r.status}`); return r.json(); };
const call = async (q) => { if (DRY) return; const r = await fetch(`${FN}?${q}`, { method: "POST", headers: { "x-backup-token": TOKEN } }); if (!r.ok) throw new Error(`${q}: HTTP ${r.status}`); };

(async () => {
  let dates = process.argv.slice(2).filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  // with the upload token the job also sees TODAY'S DRAFT (made ready before 08:00); without it only the public (live) issues
  const MAXN = Number(process.env.MAX || 3);
  let jobs = dates.map((d) => ({ d, en: false }));   // dates given on the command line: Bangla only (add "en" as an argument for the English edition too)
  if (dates.length && process.argv.includes("en")) jobs = jobs.concat(dates.map((d) => ({ d, en: true })));
  if (!dates.length) {
    const bn = (FN && TOKEN && !DRY ? (await callJson("a=todo")).dates : todoFrom(await rpc("epaper_list", {}))).slice(0, MAXN);
    const en = FN && TOKEN && !DRY ? (await callJson("a=todo&lang=en")).dates.slice(0, MAXN) : [];
    jobs = bn.map((d) => ({ d, en: false })).concat(en.map((d) => ({ d, en: true })));
  }
  console.log("issues to make:", jobs.map((j) => j.d + (j.en ? " (English)" : "")).join(", ") || "none");
  const { s, port } = await serve();
  const browser = await chromium.launch({ args: ["--no-sandbox"], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  let failed = 0;
  try {
    for (const { d, en } of jobs) {
      const pre = d + (en ? "-en" : ""), lq = en ? "&lang=en" : "";
      try {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1.5, locale: en ? "en-US" : "bn-BD", timezoneId: "Asia/Dhaka" });
        const page = await ctx.newPage();
        if (FN && TOKEN && !DRY && !FIX) {   // the whole issue (also a draft) comes through the edge function and is handed to the reader instead of the public calls
          const dd = await callJson(`a=data&d=${d}${lq}`);
          await page.route("**/rest/v1/rpc/epaper_get", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(dd.get) }));
          await page.route("**/rest/v1/rpc/epaper_bodies", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(dd.bodies || {}) }));
          await page.route("**/rest/v1/rpc/epaper_summaries", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(dd.sums || {}) }));
          await page.route("**/rest/v1/rpc/epaper_titles", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(dd.titles || {}) }));
        }
        if (FIX) await page.route("**/rest/v1/rpc/epaper_get", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(FIX, "utf8") }));
        if (FIXT) await page.route("**/rest/v1/rpc/epaper_titles", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(FIXT, "utf8") }));
        // test hooks (never set in the real job): a stand-in picture for every storage picture, summaries and ads from files
        if (process.env.EPAPER_IMG_FIXTURE) await page.route("**/storage/v1/object/public/post-images/**", (r) => r.fulfill({ contentType: "image/jpeg", body: fs.readFileSync(process.env.EPAPER_IMG_FIXTURE) }));
        if (process.env.EPAPER_SUMS_FIXTURE) await page.route("**/rest/v1/rpc/epaper_summaries", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(process.env.EPAPER_SUMS_FIXTURE, "utf8") }));
        if (process.env.EPAPER_ADS_FIXTURE) await page.route("**/rest/v1/ads*", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(process.env.EPAPER_ADS_FIXTURE, "utf8") }));
        if (FIXB) await page.route("**/rest/v1/rpc/epaper_bodies", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(FIXB, "utf8") }));
        await page.goto(`http://127.0.0.1:${port}/epaper.html?d=${d}&pdf=1${lq}`, { waitUntil: "networkidle", timeout: 60000 });
        await page.waitForSelector("body.ep-all .ep-pgw .ep-pg", { timeout: 60000 });
        await page.evaluate(() => document.fonts && document.fonts.ready);
        await page.waitForTimeout(1500);
        // the finished layout (page HTML + jump data) is kept on the server so readers do not have to measure the pages themselves
        const lay = await page.evaluate(() => { const v = window.VOSB_EP; return v && v.snap ? v.snap() : null; });
        const n = await page.locator(".ep-pgw").count();
        if (n < 1) throw new Error("no pages drawn");
        // page pictures: a photograph of each 1000 x 1520 px newspaper page (1500 x 2280 px)
        const shots = [], hots = [];
        for (let i = 0; i < Math.min(n, 8); i++) {
          await page.evaluate((k) => { document.querySelectorAll(".ep-pgw").forEach((w, j) => w.classList.toggle("on", j === k)); }, i);
          await page.waitForTimeout(400);
          await page.evaluate(async () => { await Promise.all(Array.from(document.querySelectorAll(".ep-pgw.on img")).map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 4000); }))); });
          const buf = await page.locator(".ep-pgw.on .ep-pg").screenshot({ type: "jpeg", quality: 80 });
          shots.push(buf);
          // where every story, jump line and link sits on this page (1000 x 1520 px): the reader puts clickable areas over the picture
          hots.push(await page.evaluate(() => {
            const pg = document.querySelector(".ep-pgw.on .ep-pg"), o = pg.getBoundingClientRect(), out = [];
            const R = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left - o.left), Math.round(r.top - o.top), Math.round(r.width), Math.round(r.height)]; };
            pg.querySelectorAll(".ep-bk[data-pi]").forEach((e) => out.push([0, +e.dataset.pi, +e.dataset.ii, e.classList.contains("cont") ? 1 : 0, ...R(e)]));
            pg.querySelectorAll(".ep-jump[data-act='jump']").forEach((e) => out.push([1, +e.dataset.pi, +e.dataset.ii, +e.dataset.to, ...R(e)]));
            pg.querySelectorAll("a[href]").forEach((e) => { if (!e.closest(".ep-bk")) out.push([2, e.getAttribute("href"), e.dataset.adid || "", ...R(e)]); });
            return out;
          }));
          await up(`${pre}-p${i + 1}.jpg`, buf, "image/jpeg");
        }
        // HIGH-QUALITY page pictures (3000 x 4560 px) used only when a reader downloads a page, a part of a page, a story or the whole paper as a PDF.
        // The reading view keeps the lighter 1500 px pictures. A failure here never stops the issue: the download then falls back to the normal pictures.
        let hq = 0;
        try {
          const cdp = await ctx.newCDPSession(page);
          for (let i = 0; i < Math.min(n, 8); i++) {
            await page.evaluate((k) => { document.querySelectorAll(".ep-pgw").forEach((w, j) => w.classList.toggle("on", j === k)); }, i);
            await page.waitForTimeout(500);
            await page.evaluate(async () => { await Promise.all(Array.from(document.querySelectorAll(".ep-pgw.on img")).map((im) => im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 4000); }))); });
            let big = null;
            const box = await page.evaluate(() => { const r = document.querySelector(".ep-pgw.on .ep-pg").getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height }; });
            for (const q of [90, 82, 74]) {   // a photograph of the page at 3 pixels per page pixel (3000 x 4560)
              const r = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: q, captureBeyondViewport: true, clip: { x: box.x, y: box.y, width: box.width, height: box.height, scale: 3 } });
              big = Buffer.from(r.data, "base64"); if (big.length <= 5.7 * 1024 * 1024) break;
            }
            if (big.length > 5.9 * 1024 * 1024) throw new Error("hq page " + (i + 1) + " too large: " + big.length);
            await up(`${pre}-hq-p${i + 1}.jpg`, big, "image/jpeg"); hq++;
            if (DRY && i === 0) console.log(`${pre}: hq page 1 = ${(big.length / 1024) | 0} KB`);
          }
        } catch (e) { console.error(`${pre}: high-quality pictures not complete (${hq} of ${Math.min(n, 8)}): ${e.message}`); }
        // PDF: one sheet of 1000 x 1520 px per page, made from the page pictures (so it looks exactly like the screen; the text is a picture, not selectable).
        // Each picture is shrunk to 1200 px wide first, to keep the file well under the upload limit.
        const pg2 = await ctx.newPage();
        const urls = shots.map((x) => "data:image/jpeg;base64," + x.toString("base64"));
        await pg2.setContent(`<html><head><style>@page{size:1000px 1520px;margin:0}</style></head><body style="margin:0"></body></html>`);
        let pdf = null;
        for (const [wpx, q] of [[1200, 0.76], [1000, 0.62], [800, 0.55]]) {
          const small = await pg2.evaluate(async ([list, W, Q]) => Promise.all(list.map(async (u) => {
            const im = new Image(); im.src = u; await im.decode();
            const k = Math.min(1, W / im.naturalWidth), c = document.createElement("canvas");
            c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
            c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
            return c.toDataURL("image/jpeg", Q);
          })), [urls, wpx, q]);
          await pg2.evaluate((list) => { document.body.innerHTML = list.map((u) => `<img src="${u}" style="display:block;width:1000px;height:1520px;break-after:page">`).join(""); }, small);
          await pg2.evaluate(() => Promise.all(Array.from(document.images).map((im) => im.decode().catch(() => {}))));
          pdf = await pg2.pdf({ width: "1000px", height: "1520px", preferCSSPageSize: true, printBackground: true });
          if (pdf.length <= 5.5 * 1024 * 1024) break;
        }
        // small thumbnails (about 200 px wide) for the strip beside the page: kept inside the layout record, so no new files are needed
        const thumbs = await pg2.evaluate(async (list) => Promise.all(list.map(async (u) => {
          const im = new Image(); im.src = u; await im.decode();
          const c = document.createElement("canvas"); c.width = 200; c.height = Math.round(200 * im.naturalHeight / im.naturalWidth);
          const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(im, 0, 0, c.width, c.height);
          return c.toDataURL("image/jpeg", 0.62);
        })), urls);
        await pg2.close();
        if (pdf.length > 5.8 * 1024 * 1024) throw new Error("PDF too large: " + pdf.length);
        await up(`${pre}.pdf`, pdf, "application/pdf");
        if (lay && Array.isArray(lay.p) && lay.p.length === n) {
          if (n <= 8 && hots.length === n && thumbs.length === n) { lay.i = 1; lay.v = Date.now().toString(36); lay.h = hots; lay.t = thumbs; }   // picture mode data
          const txt = JSON.stringify(lay);
          if (DRY) { fs.mkdirSync(DRY, { recursive: true }); fs.writeFileSync(path.join(DRY, `${pre}-layout.json`), txt); }
          else { const r = await fetch(`${FN}?a=layout&d=${d}${lq}`, { method: "POST", headers: { "x-backup-token": TOKEN, "content-type": "application/json" }, body: txt }); if (!r.ok) console.error(`${pre}: layout not saved (HTTP ${r.status}); readers will make the pages themselves`); }
          console.log(`${pre}: layout ${(txt.length / 1024) | 0} KB`);
        } else console.error(`${pre}: no layout to save`);
        await call(`a=done&d=${d}&pdf=1&imgs=${Math.min(n, 8)}${lq}`);
        console.log(`${pre}: PDF ${(pdf.length / 1024) | 0} KB + ${Math.min(n, 8)} pictures`);
        await ctx.close();
      } catch (e) { failed++; console.error(`${pre}: FAILED - ${e.message}`); }
    }
    if (process.env.PRUNE === "true") { await call("a=prune"); console.log("old files pruned"); }
  } finally { await browser.close(); s.close(); }
  if (failed) process.exit(1);
})().catch((e) => { console.error("BUILD FAILED:", e.message); process.exit(1); });
