#!/usr/bin/env node
/* Voice of Startup Bangladesh — media kit: pull the PR facts straight from the live site.
 *
 * Reads the same PUBLIC data the /pr page shows (RPC get_pr_public + get_pr_plans, public anon key from js/config.js)
 * and writes tools/media-kit/live.json: services + prices, monthly plans (items, perks, discounts), plan intro + rules,
 * the "Our work" list, the PR stat tiles, WhatsApp number and whether the Custom plan is open.
 * build.cjs merges live.json over its built-in DATA block, so a price / plan / service / "Our work" change on /pr reaches the PDFs by itself.
 *
 * Not synced (not public, they come from Meta screenshots / private analytics): the Meta audience page, first-party reader counts, top-5 articles.
 *
 * Usage:  node tools/media-kit/sync.cjs
 * Prints "changed=true|false" (and appends it to $GITHUB_OUTPUT). live.json is rewritten only when the facts really changed,
 * so the PDFs are rebuilt (and a commit made) only when something changed on /pr.
 */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const ROOT = path.resolve(__dirname, "..", "..");
const OUT = path.join(__dirname, "live.json");

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB;
const URL_ = (process.env.SUPABASE_URL || C.supabase.url || "").replace(/\/+$/, "");
const KEY = process.env.SUPABASE_ANON_KEY || C.supabase.anonKey;
if (!URL_ || !KEY) { console.error("Supabase is not configured in js/config.js"); process.exit(1); }

async function rpc(name) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return r.json();
}

/* the "how many per day" column is not in the public data: known services keep their caps, new ones get a sensible default */
const CAP = {
  article: ["Up to 10 per day", "প্রতিদিন ১০টি পর্যন্ত"], post: ["1 per day", "প্রতিদিন ১টি"], reel: ["1 per day", "প্রতিদিন ১টি"], combo: ["1 per day", "প্রতিদিন ১টি"],
  funding_listing: ["Apply online", "অনলাইনে আবেদন"],
};
const num = (x) => (x == null || x === "" || Number(x) <= 0 ? null : Number(x));
const clean = (s) => String(s == null ? "" : s).replace(/\s+/g, " ").trim();

(async () => {
  const pub = await rpc("get_pr_public"), pl = await rpc("get_pr_plans");
  const services = (pub && pub.services) || [], plans = (pl && pl.plans) || [], st = (pub && pub.page && pub.page.stats) || {}, cfg = (pl && pl.settings) || {};
  if (!services.length || !plans.length) throw new Error("empty PR data (services " + services.length + ", plans " + plans.length + ") — keeping the old kit");

  const svc = services.map((s) => {
    const price = num(s.price), cap = CAP[s.key] || (price ? ["Book online", "অনলাইনে বুক করুন"] : ["On request", "অনুরোধে"]);
    return { k: s.key, price, en: [clean(s.name_en), clean(s.desc_en), cap[0]], bn: [clean(s.name_bn || s.name_en), clean(s.desc_bn || s.desc_en), cap[1]] };
  });
  const have = new Set(svc.map((s) => s.k));
  /* a plan may include a service that is not on sale on its own: add it so names and prices resolve */
  plans.forEach((p) => (p.items || []).forEach((i) => {
    if (!have.has(i.svc)) { have.add(i.svc); svc.push({ k: i.svc, price: num(i.price), en: [clean(i.name_en), "", ""], bn: [clean(i.name_bn || i.name_en), "", ""], hidden: true }); }
  }));

  const out = {
    stats: { avgViews: Number(st.avg_views) || 0, peakMin: Number(st.peak_min) || 0, peakMax: Number(st.peak_max) || 0, videoViews: Number(st.video_views) || 0, followers: Number(st.followers) || 0, visitors: Number(st.monthly_visitors) || 0 },
    work: ((pub && pub.work) || []).map((w) => ({
      kind: w.kind, date: String(w.posted_on || "").slice(0, 10), views: Number(w.views) || 0,
      react: w.reactions == null ? null : Number(w.reactions), com: w.comments == null ? null : Number(w.comments), sh: w.shares == null ? null : Number(w.shares),
      url: w.link_url || "", en: clean(w.title_en || w.title_bn), bn: clean(w.title_bn || w.title_en),
    })).filter((w) => w.date && w.views > 0),
    svc,
    plans: plans.map((p) => ({
      en: clean(p.name_en), bn: clean(p.name_bn || p.name_en), tag: [clean(p.tag_en), clean(p.tag_bn || p.tag_en)], price: Number(p.price) || 0, popular: !!p.popular,
      items: (p.items || []).map((i) => [Number(i.qty) || 1, i.svc]),
      perks: (p.perks || []).map((x) => [clean(x.en), clean(x.bn || x.en)]),
      bulk: (p.bulk || []).map((b) => [Number(b.months), Number(b.percent)]),
    })),
    plansIntro: [clean(cfg.intro_en), clean(cfg.intro_bn || cfg.intro_en)],
    plansRules: (cfg.rules_en || []).map((r, i) => [clean(r), clean((cfg.rules_bn || [])[i] || r)]),
    custom: !!(pl.custom && pl.custom.enabled),
  };
  const wa = String((pub.page && pub.page.whatsapp) || "").replace(/\D/g, "");
  if (wa.length >= 10) out.whatsappDigits = wa;

  const hash = crypto.createHash("sha256").update(JSON.stringify(out)).digest("hex");
  let old = null; try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) { /* first run */ }
  const changed = !old || old.hash !== hash;
  if (changed) {
    /* date the kit shows as "as of": the day the PR facts last changed (Dhaka time) */
    const asOf = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    fs.writeFileSync(OUT, JSON.stringify(Object.assign({ hash, asOf }, out), null, 1) + "\n");
  }
  console.log(`services ${svc.length}, plans ${out.plans.length}, work ${out.work.length}, custom ${out.custom ? "open" : "closed"}`);
  console.log("changed=" + changed);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed}\n`);
})().catch((e) => { console.error("sync failed:", e.message); process.exit(1); });
