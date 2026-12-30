/* Draws the three e-paper ad pictures from banners.html with the live facts in tools/media-kit/live.json.
   Run by .github/workflows/media-kit.yml whenever something on /pr changes. */
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, "../..");
const live = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/media-kit/live.json"), "utf8"));
const OUT = { a1: "epaper-monthly-plans.jpg", a2: "epaper-company-listing.jpg", a3: "epaper-facebook-reels.jpg" };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1000, height: 210 }, deviceScaleFactor: 2 });
  await page.goto("file://" + path.join(__dirname, "banners.html"));
  await page.evaluate((d) => window.fill(d), live);
  for (const [id, file] of Object.entries(OUT)) {
    await page.evaluate((id) => document.querySelectorAll(".ad").forEach((e) => e.classList.toggle("hide", e.id !== id)), id);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(ROOT, "assets/ads", file), type: "jpeg", quality: 92 });
    console.log("drawn", file);
  }
  await browser.close();
})().catch((e) => { console.error("ad render failed:", e.message); process.exit(1); });
