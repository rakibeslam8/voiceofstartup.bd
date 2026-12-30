/* Draws the cover picture of each ordered (sponsored) article: assets/pr-covers/<post id>.jpg
   The list comes from the public RPC get_pr_cover_jobs (no secrets). `--check` only says whether there is work. */
const fs = require("fs"), path = require("path"), vm = require("vm"), dns = require("dns").promises, net = require("net");
const ROOT = path.join(__dirname, "../.."), OUT = path.join(ROOT, "assets/pr-covers"), CHECK = process.argv.includes("--check");
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB.supabase;

const CATS = { founder: "ফাউন্ডার স্টোরি", business: "ব্যবসা", tech: "প্রযুক্তি", market: "বাজার", events: "ইভেন্ট", guide: "গাইড", funding: "ফান্ডিং", international: "আন্তর্জাতিক", interview: "সাক্ষাৎকার", lifestyle: "লাইফস্টাইল", opportunity: "সুযোগ" };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const privateIp = (ip) => net.isIPv4(ip) ? /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip + ".") : /^(::1|fc|fd|fe80|::ffff:)/i.test(ip);

/* customer-supplied addresses: https only, public hosts only (checked again after every redirect), size limited */
async function get(url, max) {
  for (let i = 0; i < 4; i++) {
    const u = new URL(url);
    if (u.protocol !== "https:") throw new Error("not https");
    if ((await dns.lookup(u.hostname, { all: true })).some((a) => privateIp(a.address))) throw new Error("private address");
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(15000), headers: { "User-Agent": "Mozilla/5.0 VOSB-cover" } });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), u).href; continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > max) throw new Error("too big");
    return { b, type: (r.headers.get("content-type") || "").split(";")[0], url: u.href };
  }
  throw new Error("too many redirects");
}
async function picture(url) {
  const r = await get(url, 4e6);
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon)$/.test(r.type)) throw new Error("not a picture");
  return `data:${r.type};base64,${r.b.toString("base64")}`;
}
/* the customer's logo: the address the writer found, else the site's touch icon / logo image / preview picture */
async function logoOf(job) {
  const tries = job.logo ? [job.logo] : [];
  if (job.website) {
    try {
      const page = await get(job.website, 3e6), html = page.b.toString("utf8");
      for (const re of [/<img[^>]+src=["']([^"']*logo[^"']*)["']/i, /<link[^>]+rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)["']/i, /<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i]) {
        const m = html.match(re);
        if (m) tries.push(new URL(m[1].replace(/&amp;/g, "&"), page.url).href);
      }
    } catch (e) { console.log("website not readable:", e.message); }
  }
  for (const t of tries) { try { return await picture(t); } catch (e) { console.log("logo skipped:", e.message); } }
  return "";
}

function html(job, logo) {
  const font = (w, f) => `@font-face{font-family:H;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, "tools/media-kit/fonts", f)).toString("base64")})}`;
  const vosb = "data:image/png;base64," + fs.readFileSync(path.join(ROOT, "assets/ep-logo.png")).toString("base64");
  const fonts = ["bengali", "latin"].map((s) => [600, 700].map((w) => font(w, `hind-siliguri-${s}-${w}-normal.woff2`).replace("family:H", "family:H" + s)).join("")).join("");
  return `<!doctype html><meta charset="utf-8"><style>${fonts}*{box-sizing:border-box;margin:0;padding:0}
body{width:1600px;height:970px;overflow:hidden;font-family:Hlatin,Hbengali,sans-serif;color:#1d1710;background:linear-gradient(120deg,#fffaf2,#fff0db 60%,#ffdfbb)}
.o{position:absolute;border-radius:50%}.a{right:-220px;top:-300px;width:900px;height:900px;background:#f26a1b;opacity:.13}.b{left:-180px;bottom:-330px;width:640px;height:640px;background:#0a8f4f;opacity:.07}
.bar{position:absolute;left:0;bottom:0;width:100%;height:20px;background:linear-gradient(90deg,#f26a1b 0 50%,#0a8f4f 50% 80%,#e4262b 80%)}
.w{position:relative;height:100%;padding:80px 100px 100px;display:flex;flex-direction:column;justify-content:space-between}
.top{display:flex;justify-content:space-between;align-items:center}.top img{height:120px}
.cat{font-weight:700;font-size:36px;color:#a63f06;background:#ffe0c2;border:2px solid #f6b98a;border-radius:99px;padding:8px 36px}
h1{font-weight:700;line-height:1.32;text-wrap:balance}
.foot{display:flex;justify-content:space-between;align-items:center;gap:40px;min-height:170px}
.br{display:flex;align-items:center;gap:30px;font-weight:700;font-size:46px;min-width:0}
.br i{display:flex;align-items:center;justify-content:center;background:#fff;border:2px solid #efd9bd;border-radius:28px;width:300px;height:170px;padding:20px;box-shadow:0 8px 24px rgba(120,70,20,.12)}
.br i img{max-width:100%;max-height:100%}
.sp{font-weight:600;font-size:30px;color:#6b5f50;white-space:nowrap}</style>
<div class="o a"></div><div class="o b"></div><div class="w"><div class="top"><img src="${vosb}" alt=""><span class="cat">${CATS[job.category] || "ব্যবসা"}</span></div>
<h1 id="h">${esc(job.title)}</h1>
<div class="foot"><div class="br">${logo ? `<i><img src="${logo}" alt=""></i>` : ""}<span>${esc(job.brand)}</span></div><div class="sp">স্পনসর্ড · voiceofstartup.bd</div></div></div><div class="bar"></div>`;
}

(async () => {
  const r = await fetch(`${C.url.replace(/\/+$/, "")}/rest/v1/rpc/get_pr_cover_jobs`, { method: "POST", headers: { apikey: C.anonKey, Authorization: "Bearer " + C.anonKey, "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) throw new Error("get_pr_cover_jobs: HTTP " + r.status);
  const todo = (await r.json()).filter((j) => /^[0-9a-f-]{36}$/.test(j.id) && !fs.existsSync(path.join(OUT, j.id + ".jpg")));
  console.log("todo=" + (todo.length > 0));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `todo=${todo.length > 0}\n`);
  if (CHECK || !todo.length) return;
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 970 }, javaScriptEnabled: false });
  for (const job of todo) {
    await page.setContent(html(job, await logoOf(job)), { waitUntil: "load" });
    /* largest headline size that still fits in four lines */
    for (let size = 92; size >= 52; size -= 4) {
      const h = await page.evaluate((s) => { const e = document.getElementById("h"); e.style.fontSize = s + "px"; return e.offsetHeight; }, size);
      if (h <= size * 1.32 * 4 && h <= 500) break;
    }
    await page.screenshot({ path: path.join(OUT, job.id + ".jpg"), type: "jpeg", quality: 88 });
    console.log("drawn", job.id);
  }
  await browser.close();
})().catch((e) => { console.error("cover render failed:", e.message); process.exit(1); });
