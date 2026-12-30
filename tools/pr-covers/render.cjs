/* Draws the cover picture of each ordered (sponsored) article: assets/pr-covers/<post id>.jpg
   The list comes from the RPC get_pr_cover_jobs (needs the BACKUP_TOKEN secret). `--check` only says whether there is work. */
const fs = require("fs"), path = require("path"), vm = require("vm"), dns = require("dns").promises, net = require("net");
const ROOT = path.join(__dirname, "../.."), OUT = path.join(ROOT, "assets/pr-covers"), CHECK = process.argv.includes("--check");
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB.supabase;

const CATS = { founder: "ফাউন্ডার স্টোরি", business: "ব্যবসা", tech: "প্রযুক্তি", market: "বাজার", events: "ইভেন্ট", guide: "গাইড", funding: "ফান্ডিং", international: "আন্তর্জাতিক", interview: "সাক্ষাৎকার", lifestyle: "লাইফস্টাইল", opportunity: "সুযোগ" };
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const privateIp = (ip) => net.isIPv4(ip) ? /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(ip + ".") : /^(::1|fc|fd|fe80|::ffff:)/i.test(ip);

/* customer-supplied addresses: https only, public hosts only (checked again after every redirect), size limited.
   The log of this job is public: never print a link, a file name or a folder path. */
async function get(url, max, jar) {
  for (let i = 0; i < 6; i++) {
    const u = new URL(url);
    if (u.protocol !== "https:") throw new Error("not https");
    if ((await dns.lookup(u.hostname, { all: true })).some((a) => privateIp(a.address))) throw new Error("private address");
    const headers = { "User-Agent": "Mozilla/5.0 VOSB-cover", Accept: jar && jar.json ? "application/json;odata=nometadata" : "*/*" };
    if (jar && jar[u.hostname]) headers.Cookie = Object.values(jar[u.hostname]).join("; ");
    const r = await fetch(u, { redirect: "manual", signal: AbortSignal.timeout(20000), headers });
    if (jar) for (const c of r.headers.getSetCookie()) { const kv = c.split(";")[0]; (jar[u.hostname] = jar[u.hostname] || {})[kv.split("=")[0]] = kv; }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) { url = new URL(r.headers.get("location"), u).href; continue; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > max) throw new Error("too big");
    return { b, type: (r.headers.get("content-type") || "").split(";")[0], url: u.href };
  }
  throw new Error("too many redirects");
}
const why = (e) => (/^(not |private |HTTP |too |no )/.test(e.message) ? e.message : e.name);

function kindOf(b) {
  if (b.length > 12 && b.readUInt32BE(0) === 0x89504e47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.length > 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.length > 6 && b.toString("ascii", 0, 3) === "GIF") return "image/gif";
  if (b.length > 6 && /<svg[\s>]/i.test(b.toString("utf8", 0, 1000))) return "image/svg+xml";
  if (b.length > 4 && b.readUInt32BE(0) === 0x00000100) return "image/x-icon";
  return "";
}
async function picture(url, jar) {
  const r = await get(url, 15e6, jar), type = kindOf(r.b);
  if (!type) throw new Error("not a picture");
  return `data:${type};base64,${r.b.toString("base64")}`;
}

/* ---- the customer's shared folder or file (must be open to "anyone with the link") ---- */
const IMG = /\.(png|jpe?g|webp|svg|gif)$/i;
const SKIP = /nid|passport|licen[cs]e|certificat|invoice|receipt|screenshot|statement|\btin\b|\bbin\b|trade/i;

async function driveFiles(id, depth = 0) {
  const html = (await get(`https://drive.google.com/embeddedfolderview?id=${id}`, 4e6)).b.toString("utf8"), out = [];
  for (const part of html.split('class="flip-entry"').slice(1)) {
    const href = (part.match(/href="([^"]+)"/) || [])[1] || "", name = (part.match(/flip-entry-title">([^<]*)</) || [])[1] || "";
    const folder = href.match(/\/folders\/([\w-]+)/), file = href.match(/\/file\/d\/([\w-]+)/);
    if (folder && depth < 1 && out.length < 60) out.push(...(await driveFiles(folder[1], depth + 1)).map((f) => ({ ...f, name: name + "/" + f.name })));
    else if (file && IMG.test(name)) out.push({ name, url: `https://drive.google.com/uc?export=download&id=${file[1]}` });
  }
  return out;
}
async function sharepointFiles(link) {
  const jar = {}, first = await get(link, 6e6, jar), u = new URL(first.url);
  const folder = u.searchParams.get("id");
  if (!folder) throw new Error("not open to anyone with the link");
  const site = u.origin + u.pathname.split("/_layouts/")[0], out = [];
  const api = async (path, what) => JSON.parse((await get(`${site}/_api/web/GetFolderByServerRelativePath(decodedurl=@f)/${what}?@f='${encodeURIComponent(path.replace(/'/g, "''"))}'`, 4e6, Object.assign(jar, { json: true }))).b.toString("utf8")).value || [];
  const walk = async (path, prefix, depth) => {
    for (const f of await api(path, "Files")) if (IMG.test(f.Name)) out.push({ name: prefix + f.Name, jar, url: `${site}/_api/web/GetFileByServerRelativePath(decodedurl=@f)/$value?@f='${encodeURIComponent(f.ServerRelativeUrl.replace(/'/g, "''"))}'` });
    if (depth < 1) for (const d of await api(path, "Folders")) if (d.Name !== "Forms" && out.length < 60) await walk(d.ServerRelativeUrl, prefix + d.Name + "/", depth + 1);
  };
  await walk(folder, "", 0);
  return out;
}
/* every picture behind one shared link: { name, url, jar } */
async function shared(link) {
  const u = new URL(link), host = u.hostname;
  if (host === "drive.google.com") {
    const folder = u.pathname.match(/\/folders\/([\w-]+)/), file = u.pathname.match(/\/file\/d\/([\w-]+)/) || [null, u.searchParams.get("id")];
    if (folder) return driveFiles(folder[1]);
    return file[1] ? [{ name: "", url: `https://drive.google.com/uc?export=download&id=${file[1]}` }] : [];
  }
  if (host.endsWith(".sharepoint.com")) {
    if (u.pathname.startsWith("/:f:/")) return sharepointFiles(link);
    u.searchParams.set("download", "1");
    return [{ name: "", url: u.href, jar: {} }];
  }
  if (host.endsWith("dropbox.com")) { u.searchParams.set("dl", "1"); return [{ name: "", url: u.href }]; }
  return IMG.test(u.pathname) ? [{ name: u.pathname.split("/").pop(), url: link }] : [];
}

/* logo and photo: the shared folder first, then the website */
async function assetsOf(job, note) {
  let logo = "", photo = "";
  const links = String(job.assets || "").match(/https:\/\/[^\s"'<>]+/g) || [];
  const files = [];
  for (const l of links.slice(0, 3)) {
    try { files.push(...await shared(l)); } catch (e) { note("shared link not readable: " + why(e)); }
  }
  note("pictures in shared links: " + files.length);
  const use = files.filter((f) => !SKIP.test(f.name));
  const take = async (list) => { for (const f of list.slice(0, 4)) { try { return await picture(f.url, f.jar); } catch (e) { note("picture skipped: " + why(e)); } } return ""; };
  logo = await take(use.filter((f) => /logo/i.test(f.name)));
  const person = use.filter((f) => !/logo/i.test(f.name) && /founder|ceo|owner|chairman|portrait/i.test(f.name));
  photo = await take(person.length ? person : use.filter((f) => !/logo|icon|banner|design|post|poster/i.test(f.name)));

  if ((!logo || !photo) && job.website) {
    try {
      const page = await get(job.website, 3e6), html = page.b.toString("utf8"), abs = (x) => new URL(x.replace(/&amp;/g, "&"), page.url).href;
      const tags = html.match(/<img\b[^>]*>/gi) || [], src = (t) => (t.match(/\s(?:data-src|src)=["']([^"']+)["']/i) || [])[1];
      const first = async (list) => { for (const x of list.filter(Boolean).slice(0, 4)) { try { return await picture(abs(x)); } catch (e) { note("website picture skipped: " + why(e)); } } return ""; };
      const meta = (re) => (html.match(re) || [])[1];
      if (!logo) logo = await first([job.logo, ...tags.filter((t) => /logo/i.test(t)).map(src), meta(/<link[^>]+rel=["']apple-touch-icon["'][^>]*href=["']([^"']+)["']/i)]);
      if (!photo) photo = await first(tags.filter((t) => /founder|ceo|chairman/i.test(t)).map(src));
      if (!photo) photo = await first([meta(/<meta[^>]+property=["']og:image["'][^>]*content=["']([^"']+)["']/i)]);
    } catch (e) { note("website not readable: " + why(e)); }
  }
  if (!logo && job.logo) { try { logo = await picture(job.logo); } catch (e) { note("logo skipped: " + why(e)); } }
  return { logo, photo: photo === logo ? "" : photo };
}

function html(job, logo, photo, wide) {
  const font = (w, f) => `@font-face{font-family:H;font-weight:${w};src:url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, "tools/media-kit/fonts", f)).toString("base64")})}`;
  const vosb = "data:image/png;base64," + fs.readFileSync(path.join(ROOT, "assets/ep-logo.png")).toString("base64");
  const fonts = ["bengali", "latin"].map((s) => [600, 700].map((w) => font(w, `hind-siliguri-${s}-${w}-normal.woff2`).replace("family:H", "family:H" + s)).join("")).join("");
  const css = `<!doctype html><meta charset="utf-8"><style>${fonts}*{box-sizing:border-box;margin:0;padding:0}
body{width:1600px;height:970px;overflow:hidden;font-family:Hlatin,Hbengali,sans-serif;color:#1d1710;background:linear-gradient(120deg,#fffaf2,#fff0db 60%,#ffdfbb)}
.o{position:absolute;border-radius:50%}.a{right:-220px;top:-300px;width:900px;height:900px;background:#f26a1b;opacity:.13}.b{left:-180px;bottom:-330px;width:640px;height:640px;background:#0a8f4f;opacity:.07}
.bar{position:absolute;left:0;bottom:0;width:100%;height:20px;background:linear-gradient(90deg,#f26a1b 0 50%,#0a8f4f 50% 80%,#e4262b 80%)}
.ph{position:absolute;right:0;top:0;width:580px;height:950px;object-fit:cover;object-position:50% 20%}
.w{position:relative;height:100%;width:${photo ? 1020 : 1600}px;padding:80px ${photo ? 70 : 100}px 100px 100px;display:flex;flex-direction:column;justify-content:space-between}
.top{display:flex;justify-content:space-between;align-items:center}.top img{height:120px}
.cat{font-weight:700;font-size:36px;color:#a63f06;background:#ffe0c2;border:2px solid #f6b98a;border-radius:99px;padding:8px 36px}
h1{font-weight:700;line-height:1.32;text-wrap:balance}
.foot{display:flex;justify-content:space-between;align-items:center;gap:30px;min-height:170px}
.br{display:flex;align-items:center;gap:26px;font-weight:700;font-size:${photo ? 36 : 46}px;min-width:0}
.br i{display:flex;flex:none;align-items:center;justify-content:center;background:#fff;border:2px solid #efd9bd;border-radius:28px;width:${photo ? 250 : 300}px;height:170px;padding:20px;box-shadow:0 8px 24px rgba(120,70,20,.12)}
.br i img{max-width:100%;max-height:100%}
.sp{font-weight:600;font-size:${photo ? 24 : 30}px;color:#6b5f50;white-space:nowrap}</style>`;
  if (photo && wide) return css + `<style>.bn{display:block;width:1600px;height:590px;object-fit:contain;background:#fff}
.lo{display:flex;flex-direction:column;height:380px;padding:26px 70px 46px}.lo .top img{height:80px}.lo .cat{font-size:28px;padding:4px 28px}
.lo .h{flex:1;display:flex;align-items:center}.lo .sp{font-size:26px}</style>
<div class="o a"></div><img class="bn" src="${photo}" alt=""><div class="lo"><div class="top"><img src="${vosb}" alt=""><span class="sp">${esc(job.brand)} · স্পনসর্ড</span><span class="cat">${CATS[job.category] || "ব্যবসা"}</span></div>
<div class="h"><h1 id="h">${esc(job.title)}</h1></div></div><div class="bar"></div>`;
  return css + `
<div class="o a"></div><div class="o b"></div>${photo ? `<img class="ph" id="ph" src="${photo}" alt="">` : ""}<div class="w"><div class="top"><img src="${vosb}" alt=""><span class="cat">${CATS[job.category] || "ব্যবসা"}</span></div>
<h1 id="h">${esc(job.title)}</h1>
<div class="foot"><div class="br">${logo ? `<i><img src="${logo}" alt=""></i>` : ""}<span>${esc(job.brand)}</span></div><div class="sp">স্পনসর্ড${photo ? "" : " · voiceofstartup.bd"}</div></div></div><div class="bar"></div>`;
}

const rpc = async (name, body) => {
  const r = await fetch(`${C.url.replace(/\/+$/, "")}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: C.anonKey, Authorization: "Bearer " + C.anonKey, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`no answer from ${name}: HTTP ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
};

(async () => {
  if (process.argv.includes("--add-photos")) {
    const f = path.join(ROOT, ".pr-photos");
    if (!fs.existsSync(f)) return;
    for (const id of fs.readFileSync(f, "utf8").split("\n").filter(Boolean)) await rpc("pr_cover_photo_add", { p_token: process.env.BACKUP_TOKEN, p_post: id });
    return;
  }
  const TOKEN = process.env.BACKUP_TOKEN, PROBE = process.argv.includes("--probe");
  if (!TOKEN) { console.log("No BACKUP_TOKEN secret - skipping."); return; }
  const list = await rpc("get_pr_cover_jobs", { p_token: TOKEN, p_probe: PROBE });
  if (PROBE) {   // test run: says what could be read for each open order, saves nothing
    for (const [i, job] of list.entries()) {
      const note = (m) => console.log(`order ${i + 1}: ${m}`), a = await assetsOf(job, note);
      note(`logo ${a.logo ? "FOUND" : "not found"}, photo ${a.photo ? "FOUND" : "not found"}`);
    }
    return;
  }
  const todo = list.filter((j) => /^[0-9a-f-]{36}$/.test(j.id) && !fs.existsSync(path.join(OUT, j.id + ".jpg")));
  console.log("todo=" + (todo.length > 0));
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `todo=${todo.length > 0}\n`);
  if (CHECK || !todo.length) return;
  fs.mkdirSync(OUT, { recursive: true });
  const { chromium } = require("playwright");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 970 }, javaScriptEnabled: false });
  const photos = [];
  for (const job of todo) {
    const note = (m) => console.log(m);
    let { logo, photo } = await assetsOf(job, note);
    let size = null;
    if (photo) {   // a tiny or broken picture would look bad
      await page.setContent(`<img id="x" src="${photo}">`, { waitUntil: "load" });
      size = await page.evaluate(() => { const x = document.getElementById("x"); return { w: x.naturalWidth, h: x.naturalHeight }; });
      if (size.w < 500 || size.h < 350) photo = "";
    }
    if (photo) {   // the copy shown inside the article (re-drawn, so camera and location data are dropped)
      const w = Math.min(size.w, 1200), h = Math.round((size.h * w) / size.w);
      await page.setContent(`<style>body{margin:0;background:#fff}img{display:block;width:${w}px;height:${h}px}</style><img id="x" src="${photo}">`, { waitUntil: "load" });
      await (await page.$("#x")).screenshot({ path: path.join(OUT, job.id + "-photo.jpg"), type: "jpeg", quality: 86 });
      photos.push(job.id);
    }
    const wide = !!photo && size.w / size.h >= 1.5;
    await page.setContent(html(job, logo, photo, wide), { waitUntil: "load" });
    /* largest headline size that still fits */
    for (let s = wide ? 60 : 92; s >= (wide ? 36 : 44); s -= 4) {
      const h = await page.evaluate((v) => { const e = document.getElementById("h"); e.style.fontSize = v + "px"; return e.offsetHeight; }, s);
      if (h <= (wide ? 190 : 520)) break;
    }
    await page.screenshot({ path: path.join(OUT, job.id + ".jpg"), type: "jpeg", quality: 88 });
    console.log("drawn", job.id);
  }
  await browser.close();
  if (photos.length) fs.writeFileSync(path.join(ROOT, ".pr-photos"), photos.join("\n"));
})().catch((e) => { console.error("cover render failed:", why(e)); process.exit(1); });
