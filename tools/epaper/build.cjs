#!/usr/bin/env node
/* Makes the PDF and the 8 page pictures of every issue that needs them and uploads them through the edge function epaper-upload.
   The real /epaper page is opened in a headless browser (so the files look exactly like the reader, with the same ads) and printed / photographed.
   Env: FN_URL (epaper-upload URL), BACKUP_TOKEN (repository secret, never printed), MAX (issues per run, default 3).
   Test mode (no network, no upload):  EPAPER_FIXTURE=<json of one epaper_get answer> DRY_OUT=<folder> node tools/epaper/build.cjs 2026-12-26 */
const fs = require("fs"), path = require("path"), http = require("http");
const { ROOT, rpc, todoFrom } = require("./common.cjs");
const { chromium } = require("playwright");
const FN = process.env.FN_URL, TOKEN = process.env.BACKUP_TOKEN, DRY = process.env.DRY_OUT, FIX = process.env.EPAPER_FIXTURE;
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
const call = async (q) => { if (DRY) return; const r = await fetch(`${FN}?${q}`, { method: "POST", headers: { "x-backup-token": TOKEN } }); if (!r.ok) throw new Error(`${q}: HTTP ${r.status}`); };

(async () => {
  let dates = process.argv.slice(2).filter((a) => /^\d{4}-\d{2}-\d{2}$/.test(a));
  if (!dates.length) dates = todoFrom(await rpc("epaper_list", {})).slice(0, Number(process.env.MAX || 3));
  console.log("issues to make:", dates.join(", ") || "none");
  const { s, port } = await serve();
  const browser = await chromium.launch({ args: ["--no-sandbox"], ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
  let failed = 0;
  try {
    for (const d of dates) {
      try {
        const ctx = await browser.newContext({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 2, locale: "bn-BD", timezoneId: "Asia/Dhaka" });
        const page = await ctx.newPage();
        if (FIX) await page.route("**/rest/v1/rpc/epaper_get", (r) => r.fulfill({ contentType: "application/json", body: fs.readFileSync(FIX, "utf8") }));
        await page.goto(`http://127.0.0.1:${port}/epaper.html?d=${d}&pdf=1`, { waitUntil: "networkidle", timeout: 60000 });
        await page.waitForSelector(".ep-sheet .ep-page", { timeout: 30000 });
        await page.evaluate(() => document.fonts && document.fonts.ready);
        await page.waitForTimeout(1500);
        const n = await page.locator(".ep-page").count();
        if (n < 1) throw new Error("no pages drawn");
        // page pictures (screen look)
        for (let i = 0; i < Math.min(n, 8); i++) {
          await page.evaluate((k) => { const b = document.querySelector(`.ep-th[data-go="${k}"]`); if (b) b.click(); }, i);
          await page.waitForTimeout(500);
          const buf = await page.locator(".ep-page.on").screenshot({ type: "jpeg", quality: 80 });
          await up(`${d}-p${i + 1}.jpg`, buf, "image/jpeg");
        }
        // PDF (print look, all pages)
        // The PDF keeps the 8 newspaper pages as 8 tall pages (210 x 380 mm, like a broadsheet read on a phone): each page is shrunk a little if it is taller than the sheet.
        await page.emulateMedia({ media: "print" });
        await page.addStyleTag({ content: "@page { size: 210mm 380mm; margin: 6mm; } .ep-page { break-after: page; } .ep-page:last-child { break-after: auto; }" });
        await page.setViewportSize({ width: 800, height: 1000 });
        await page.waitForTimeout(600);
        await page.evaluate(() => {
          const mm = 96 / 25.4, boxW = (210 - 12) * mm, boxH = (380 - 12) * mm - 4;
          document.querySelectorAll(".ep-page").forEach((el) => {
            el.style.zoom = "1"; const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
            const fit = Math.min(1, boxH / (r.height * (boxW / r.width)));   // after the page is stretched to the sheet width
            el.style.zoom = String(Math.max(0.5, fit));
          });
        });
        await page.waitForTimeout(300);
        const pdf = await page.pdf({ width: "210mm", height: "380mm", printBackground: true, preferCSSPageSize: true });
        await up(`${d}.pdf`, pdf, "application/pdf");
        await call(`a=done&d=${d}&pdf=1&imgs=${Math.min(n, 8)}`);
        console.log(`${d}: PDF ${(pdf.length / 1024) | 0} KB + ${Math.min(n, 8)} pictures`);
        await ctx.close();
      } catch (e) { failed++; console.error(`${d}: FAILED - ${e.message}`); }
    }
    if (process.env.PRUNE === "true") { await call("a=prune"); console.log("old files pruned"); }
  } finally { await browser.close(); s.close(); }
  if (failed) process.exit(1);
})().catch((e) => { console.error("BUILD FAILED:", e.message); process.exit(1); });
