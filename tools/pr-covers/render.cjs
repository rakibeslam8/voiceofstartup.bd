/* Draws the cover picture of each ordered (sponsored) article: assets/pr-covers/<post id>.jpg
   The list comes from the RPC get_pr_cover_jobs (needs the BACKUP_TOKEN secret). `--check` only says whether there is work. */
const fs = require("fs"), path = require("path"), vm = require("vm"), dns = require("dns").promises, net = require("net");
const ROOT = path.join(__dirname, "../.."), OUT = path.join(ROOT, "assets/pr-covers"), CHECK = process.argv.includes("--check");
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB.supabase;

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
  if (!photo && job.photo) { try { photo = await picture(job.photo); } catch (e) { note("article picture skipped: " + why(e)); } }
  return { logo, photo: photo === logo ? "" : photo };
}

/* a clean picture, like the other article covers: no headline or labels drawn on it (the page shows the headline) */
function html(job, logo, photo, size) {
  const font = (f) => `@font-face{font-family:H;src:url(data:font/woff2;base64,${fs.readFileSync(path.join(ROOT, "tools/media-kit/fonts", f)).toString("base64")})}`;
  const css = `<!doctype html><meta charset="utf-8"><style>${font("hind-siliguri-latin-700-normal.woff2")}*{box-sizing:border-box;margin:0;padding:0}
body{width:1600px;height:970px;overflow:hidden;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:50px;font-family:H,sans-serif;color:#1d1710}
.full{width:1600px;height:970px;object-fit:cover;object-position:50% 25%}.fit{max-width:1480px;max-height:890px}
.logo{width:760px;height:520px;object-fit:contain}.name{font-size:80px;text-align:center;max-width:1400px}</style>`;
  const ratio = photo && size ? size.w / size.h : 0;
  if (ratio >= 1.25 && ratio < 2) return css + `<img class="full" src="${photo}" alt="">`;   // an ordinary landscape photo
  if (logo) return css + `<img class="logo" src="${logo}" alt=""><div class="name">${esc(job.brand)}</div>`;
  if (photo) return css + `<img class="fit" src="${photo}" alt="">`;   // banner or portrait: shown whole on white
  return css + `<div class="name">${esc(job.brand)}</div>`;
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
    await page.setContent(html(job, logo, photo, size), { waitUntil: "load" });
    await page.screenshot({ path: path.join(OUT, job.id + ".jpg"), type: "jpeg", quality: 88 });
    if (fs.statSync(path.join(OUT, job.id + ".jpg")).size < 8000) throw new Error("no visible cover drawn");   // fails the run, so GitHub tells the owner
    console.log("drawn", job.id);
  }
  await browser.close();
  if (photos.length) fs.writeFileSync(path.join(ROOT, ".pr-photos"), photos.join("\n"));
})().catch((e) => { console.error("cover render failed:", why(e)); process.exit(1); });
