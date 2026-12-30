/* Voice of Startup Bangladesh — media kit PDF builder.
   Run:  node tools/media-kit/build.cjs      (needs the Playwright that is pre-installed in the workspace)
   Output: /media-kit-en.pdf and /media-kit-bn.pdf in the site root (served at https://www.voiceofstartup.bd/media-kit-en.pdf …).
   To refresh the kit: edit the DATA block below (numbers come from Meta Page insights screenshots + the site database), then run again.
   Never invent a number here — every figure must come from a screenshot or a query, and the "as of" date must be updated. */
const fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.resolve(__dirname, "..", "..");

/* ===================== DATA (update this block each month) ===================== */
/* Rebuilt 24 Dec 2026 from: the live PR page settings (site_settings pr_page / pr_subs), the live service + plan tables, the "Our work" list (Admin → Ads & PR → Our work) and first-party queries (real readers only). Never type a number that is not in a screenshot or a query. */
const DATA = {
  asOf: "2026-12-24",
  siteAsOf: "2026-12-24", // date of the first-party reader / newsletter / directory numbers below (not synced) — shown in "How to read these numbers"
  // numbers shown on the PR page (site_settings.pr_page.stats) — reported by the VOSB team from Meta page insights; visitors = owner-reported
  stats: { avgViews: 30000, peakMin: 70000, peakMax: 130000, videoViews: 200000, followers: 15000, visitors: 20000 },
  // the owner's "Our work" list (live on /pr). kind: graphic | reel | article. views = Meta views (articles: page reads reported by VOSB)
  work: [
    { kind: "reel", date: "2026-11-26", views: 204000, react: 7700, com: 84, sh: 847, url: "https://www.facebook.com/share/v/1JzSPVZmYs/", en: "The story of a college student building a crore-taka enterprise with 200 employees", bn: "কলেজ শিক্ষার্থী থেকে কোটি টাকার উদ্যোগ ২০০ কর্মীর শিল্পপ্রতিষ্ঠান গড়ার গল্প" },
    { kind: "graphic", date: "2026-12-20", views: 30000, react: 140, com: 10, sh: 102, url: "https://m.facebook.com/story.php?story_fbid=pfbid02Nz3WuepGpKEqScPi7PaJLGH7kfBBCbvXZZSWk9Cy6aab24gBHcEomBxRXgRJ1u56l&id=61592823530899", en: "Starting with five dumbas, Zahirul now has an annual income of Tk 14 lakh", bn: "পাঁচটি দুম্বা দিয়ে শুরু, জাহিরুলের এখন বছরে আয় ১৪ লাখ টাকা" },
    { kind: "graphic", date: "2026-12-02", views: 25600, react: 147, com: 17, sh: 54, url: "https://m.facebook.com/story.php?story_fbid=pfbid021fgCBFTik8dUnaCpDf8e8gtcv8aXGYSxKkbYkNWsMQQTLxDXD7k64n4FaXmLjXr5l&id=61592823530899", en: "Exporting pickles to 19 countries starting from just Tk 300", bn: "মাত্র ৩০০ টাকা থেকে শুরু এখন ১৯ দেশে আচার রপ্তানি" },
    { kind: "graphic", date: "2026-11-22", views: 76500, react: 441, com: 22, sh: 69, url: "https://m.facebook.com/story.php?story_fbid=pfbid0WDrBsvv6uB3J2L4Fhg4CYoRSArXPaAc1wUQu3QQJWiRRu7uNmnVuwxSCCimjwgzKl&id=61592823530899", en: "Engineer-turned-farmer Ruhul builds 550-bigha 'King Silage' business", bn: "প্রকৌশল পেশা ছেড়ে কৃষি উদ্যোক্তা, ৫৫০ বিঘার ‘কিং সাইলেজ’ গড়ে সফল রুহুল" },
    { kind: "graphic", date: "2026-11-21", views: 75000, react: 214, com: 6, sh: 66, url: "https://www.facebook.com/share/1HbeMYY68a/", en: "Two brothers build a 'crore-taka business' on Facebook with cartoons and memes", bn: "কার্টুন ও মিম বানিয়ে ফেসবুকে দিয়ে ‘কোটি টাকার ব্যবসা’ করেছেন দুই ভাই" },
    { kind: "graphic", date: "2026-11-15", views: 79870, react: 432, com: 18, sh: 87, url: "https://www.facebook.com/photo.php?fbid=122134510581427451&set=a.122093445141427451&type=3", en: "Handmade scented soap from Narsingdi goes to Japan", bn: "হাতে বানানো সুগন্ধি সাবান, যাচ্ছে নরসিংদী থেকে জাপানে" },
    { kind: "graphic", date: "2026-11-14", views: 87268, react: 604, com: 16, sh: 132, url: "https://m.facebook.com/story.php?story_fbid=pfbid02YtABhfctDRUDy6Boit7u7ipm5HjEVvRkCNgJMgKVSmabvLfEAQpfuNP3vo9gDAgjl&id=61592823530899", en: "Pineapple, banana and jute-fibre products now sold in 39 countries", bn: "আনারস, কলা ও পাটের সুতায় তৈরি পণ্য যাচ্ছে ৩৯ দেশে" },
    { kind: "graphic", date: "2026-11-12", views: 87771, react: 419, com: 12, sh: 97, url: "https://www.facebook.com/photo.php?fbid=122133845553427451&set=a.122093445141427451&type=3", en: "Started with ৳10,000 — now earning ৳20 lakh a month", bn: "১০ হাজার টাকায় শুরু, এখন মাসে আয় ২০ লাখ টাকা" },
    { kind: "graphic", date: "2026-11-11", views: 137068, react: 537, com: 21, sh: 127, url: "https://m.facebook.com/story.php?story_fbid=pfbid02VXYfYWgVruXiWzT24qa124RRmfrpghhnGTYD96mh99WQfzdNJVxyNLoHMgzwXiz4l&id=61592823530899", en: "Started with ৳30,000 — now exporting ৳28 crore", bn: "৩০ হাজার টাকায় ব্যবসা শুরু, এখন রপ্তানিই ২৮ কোটি টাকা" },
    { kind: "article", date: "2026-11-09", views: 9300, react: null, com: null, sh: 549, url: "https://www.voiceofstartup.bd/read/the-story-of-an-engineer-becoming-a-businessman", en: "The story of an engineer becoming a businessman", bn: "একজন প্রকৌশলীর ব্যবসায়ী হওয়ার গল্প" },
    { kind: "article", date: "2026-11-04", views: 8600, react: null, com: null, sh: 389, url: "https://www.voiceofstartup.bd/read/from-academician-to-entrepreneur-dr-naheem-mahtab-s-bold-vision-to-tra", en: "Corporate Leadership from the Classroom: Dr. Brave initiative of Nahim Mahtab", bn: "ক্লাসরুম থেকে কর্পোরেট নেতৃত্ব: ড. নাহিম মাহতাবের সাহসী উদ্যোগ" },
    { kind: "article", date: "2026-10-28", views: 5770, react: 200, com: 10, sh: 52, url: "https://www.voiceofstartup.bd/read/30-lakhs-start-profit-2-5-crores-in-three-years", en: "Started with 3 million taka, profit reached 2.5 crore taka in three years", bn: "৩০ লাখে শুরু, তিন বছরে মুনাফা আড়াই কোটি টাকা" },
  ],
  examples: [ // the four photo cards that have local images (img/ folder): same posts as in `work`
    { img: "p-nov11.jpg", date: "2026-11-11", views: 137068, react: 537, com: 21, sh: 127, en: "Started with ৳30,000 — now exporting ৳28 crore", bn: "৩০ হাজার টাকায় ব্যবসা শুরু, এখন রপ্তানিই ২৮ কোটি টাকা" },
    { img: "p-nov12.jpg", date: "2026-11-12", views: 87771, react: 419, com: 12, sh: 97, en: "Started with ৳10,000 — now earning ৳20 lakh a month", bn: "১০ হাজার টাকায় শুরু, এখন মাসে আয় ২০ লাখ টাকা" },
    { img: "p-nov14.jpg", date: "2026-11-14", views: 87268, react: 604, com: 16, sh: 132, en: "Pineapple, banana and jute-fibre products now sold in 39 countries", bn: "আনারস, কলা ও পাটের সুতায় তৈরি পণ্য যাচ্ছে ৩৯ দেশে" },
    { img: "p-nov15.jpg", date: "2026-11-15", views: 79870, react: 432, com: 18, sh: 87, en: "Handmade scented soap from Narsingdi goes to Japan", bn: "হাতে বানানো সুগন্ধি সাবান, যাচ্ছে নরসিংদী থেকে জাপানে" },
  ],
  // first-party analytics + database, 30 days to asOf. REAL READERS ONLY (bots/crawlers and the owner's own visits excluded).
  site: { reads30: 5441, newsletter: 2660, articles: 1515, articles30: 1327, companies: 52, shares: 405,
    members: { founder: 27, reader: 19, investor: 5, other: 6 },
    top: [ // most-read articles, real-reader reads, all time
      { en: "Started with Tk 30,000, now exports worth Tk 28 crore", bn: "৩০ হাজার টাকায় ব্যবসা শুরু, এখন রপ্তানিই ২৮ কোটি টাকা", reads: 1939 },
      { en: "Started with Tk 30 lakh, profit of Tk 2.5 crore in three years", bn: "৩০ লাখে শুরু, তিন বছরে মুনাফা আড়াই কোটি টাকা", reads: 993 },
      { en: "Abu Manzur Saif quits government job to become a successful entrepreneur", bn: "সরকারি চাকরি ছেড়ে সফল উদ্যোক্তা আবু মঞ্জুর সাঈফ", reads: 852 },
      { en: "IDLC's SME Utsav loan: up to Tk 35 lakh without collateral", bn: "আইডিএলসির এসএমই উৎসব ঋণ: জামানত ছাড়া ৩৫ লাখ টাকা পাওয়া যাবে", reads: 792 },
      { en: "Started with Tk 10,000, now earns Tk 20 lakh a month", bn: "১০ হাজার টাকায় শুরু, এখন মাসে আয় ২০ লাখ টাকা", reads: 764 },
    ] },
  whatsapp: { show: "+880 1404-792132", wa: "8801404792132" },
  // Audience of the best photo-card post (11 Nov, 137,068 views): Meta post-details screenshots. NOT page-wide.
  aud: { post: "2026-11-11", views: 137068, viewers: 82000, nonFollowers: 96, followers: 4,
    age: [["35–44", 43.8], ["25–34", 30.3], ["45–54", 13.6], ["other", 12.3]],
    gender: { men: 76, women: 8, unknown: 16 },
    country: [["bd", 92.9], ["in", 1.8], ["other", 4.2], ["unknown", 1.1]],
    source: [["suggested", 92.5], ["followerfeed", 3.8], ["unavailable", 1.7], ["search", 0.1]] },
  // companies profiled in the VOSB directory (curated listings — NOT clients). Logos cropped from the directory screenshots.
  dir: [["pathao", "Pathao"], ["grameenphone", "Grameenphone"], ["bkash", "bKash"], ["walton", "Walton Group"], ["shikho", "Shikho"], ["nagad", "Nagad"], ["pran-rfl", "PRAN-RFL Group"], ["akij", "Akij Group"], ["aci", "ACI Limited"], ["chaldal", "Chaldal"]],
  // live services (pr_services, visible on /pr) — price null = "quoted per brief". slot caps: article 10/day, post 1/day, reel 1/day
  svc: [
    { k: "article", price: 1500, en: ["Article Post", "Your brand or story as an article on the VOSB website in Bangla and English.", "Up to 10 per day"], bn: ["আর্টিকেল পোস্ট", "আপনার ব্র্যান্ড বা গল্প নিয়ে লেখা আর্টিকেল VOSB ওয়েবসাইটে বাংলা ও ইংরেজি দুই ভাষায় প্রকাশ হবে।", "প্রতিদিন ১০টি পর্যন্ত"] },
    { k: "post", price: 3000, en: ["Facebook Graphic / Photo Card", "A promotional post on the Voice of Startup Bangladesh Facebook page.", "1 per day"], bn: ["ফেসবুক গ্রাফিক / ফটো কার্ড", "Voice of Startup Bangladesh ফেসবুক পেজে প্রমোশনাল পোস্ট।", "প্রতিদিন ১টি"] },
    { k: "reel", price: 5000, en: ["Video / Reels Post", "Your product, service or event promoted as a vertical video / Reel.", "1 per day"], bn: ["ভিডিও বা রিলস পোস্ট", "ভিডিও বা রিলস আকারে আপনার পণ্য, সেবা বা ইভেন্টের প্রচার।", "প্রতিদিন ১টি"] },
    { k: "combo", price: 7500, en: ["Package: Article + Photo Card + Video", "One campaign across the website, the page and video — more reach together.", "1 per day"], bn: ["প্যাকেজ: আর্টিকেল + ফটো কার্ড + ভিডিও", "একই ক্যাম্পেইনে ওয়েবসাইট, পেজ ও ভিডিও — একসাথে বেশি রিচ।", "প্রতিদিন ১টি"] },
    { k: "funding_listing", price: 1000, en: ["Company listing for funding", "List your company in the VOSB company directory for funding.", "Apply online"], bn: ["ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং", "VOSB কোম্পানি ডিরেক্টরিতে ফান্ডিংয়ের জন্য আপনার কোম্পানি লিস্টিং।", "অনলাইনে আবেদন"] },
    { k: "event", price: null, en: ["Event / launch coverage", "Coverage and promotion for your event, product or app launch.", "On request"], bn: ["ইভেন্ট / লঞ্চ কভারেজ", "আপনার ইভেন্ট, প্রোডাক্ট বা অ্যাপ লঞ্চের কভারেজ ও প্রচার।", "অনুরোধে"] },
    { k: "collab", price: null, en: ["Brand collaboration / long-term partnership", "Monthly or yearly partnership with regular content and promotion.", "On request"], bn: ["ব্র্যান্ড কোলাবরেশন / দীর্ঘমেয়াদি পার্টনারশিপ", "মাসিক বা বার্ষিক পার্টনারশিপ — নিয়মিত কনটেন্ট ও প্রচার।", "অনুরোধে"] },
    { k: "hiring", price: null, en: ["Job & hiring promotion", "Promote your job openings on the website and the page.", "On request"], bn: ["নিয়োগ / চাকরির প্রচার", "আপনার নিয়োগ বিজ্ঞপ্তি ওয়েবসাইট ও পেজে প্রচার।", "অনুরোধে"] },
    { k: "newsletter", price: null, en: ["Newsletter sponsorship", "Your message to our newsletter subscribers.", "On request"], bn: ["নিউজলেটার স্পনসরশিপ", "আমাদের নিউজলেটার সাবস্ক্রাইবারদের কাছে আপনার মেসেজ।", "অনুরোধে"] },
    { k: "banner", price: null, en: ["Website banner ads", "A monthly banner ad in a chosen spot on the website.", "On request"], bn: ["ওয়েবসাইট ব্যানার বিজ্ঞাপন", "ওয়েবসাইটের নির্দিষ্ট জায়গায় মাসিক ব্যানার বিজ্ঞাপন।", "অনুরোধে"] },
    { k: "top_story", price: null, en: ["Top story (5 hours on homepage)", "Your article stays as the homepage top story for 5 hours, on one day.", "On request"], bn: ["টপ স্টোরি (হোমপেজে ৫ ঘণ্টা)", "আপনার আর্টিকেল এক দিনে টানা ৫ ঘণ্টা হোমপেজের টপ স্টোরিতে থাকবে।", "অনুরোধে"] },
  ],
  // live monthly plans (pr_plans) + rules (site_settings.pr_subs). items = [qty, service key]
  plans: [
    { en: "Basic", bn: "Basic", tag: ["For new founders", "নতুন উদ্যোক্তাদের জন্য"], price: 2700, items: [[1, "article"], [1, "post"]], perks: [], bulk: [[3, 10]] },
    { en: "Pro", bn: "Pro", tag: ["For a regular presence", "নিয়মিত উপস্থিতির জন্য"], price: 4500, popular: true, items: [[2, "article"], [2, "post"], [1, "top_story"]], perks: [["1 company listing for funding", "১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং"]], bulk: [[3, 10]] },
    { en: "Premium", bn: "Premium", tag: ["Maximum reach and coverage", "সর্বোচ্চ রিচ ও কভারেজ"], price: 12000, items: [[4, "article"], [4, "post"], [1, "reel"], [1, "banner"], [1, "hiring"], [2, "top_story"]], perks: [["1 company listing for funding", "১টি কোম্পানি ফান্ডিংয়ের জন্য ফ্রি লিস্টিং"], ["30-day support", "৩০ দিন সাপোর্ট"]], bulk: [[3, 10], [6, 15], [12, 20]] },
  ],
  plansIntro: ["Regular promotion on a small budget — a fixed monthly price for articles, Facebook posts and reels. Every month we will offer this opportunity to 1,000 startups and businesses across Bangladesh.", "ছোট বাজেটে নিয়মিত প্রচার — প্রতি মাসে নির্দিষ্ট দামে আর্টিকেল, ফেসবুক পোস্ট ও রিলস। সারা বাংলাদেশ থেকে প্রতি মাসে ১,০০০ স্টার্টআপ বা ব্যবসাকে আমরা এই সুযোগ দেব।"],
  plansRules: [
    ["Book your items within the month; unused items expire when the month ends.", "মাসের মধ্যে আইটেমগুলো বুক করুন; মেয়াদ শেষে বাকি আইটেম বাতিল হয়।"],
    ["Pick publish dates yourself on the calendar — it shows the real free days.", "প্রকাশের তারিখ ক্যালেন্ডারে আসল খালি দিন দেখে নিজে বেছে নিন।"],
    ["Pay with bKash; renew each month (nothing is charged automatically).", "পেমেন্ট বিকাশে; প্রতি মাসে নবায়ন করতে হয় (অটো কাটা হয় না)।"],
  ],
  email: "partnerships@voiceofstartup.bd",
};
/* ================================================================================= */

/* PR facts follow the live site: tools/media-kit/sync.cjs writes live.json (services + prices, plans, intro + rules, "Our work", stat tiles, WhatsApp, Custom plan on/off).
   It overrides the matching parts of DATA above; the Meta audience page and the first-party reader numbers stay as written above. */
try {
  const live = JSON.parse(fs.readFileSync(path.join(__dirname, "live.json"), "utf8"));
  for (const k of ["stats", "work", "svc", "plans", "plansIntro", "plansRules", "custom", "horizon", "pay", "asOf"]) if (live[k] !== undefined) DATA[k] = live[k];
  if (live.whatsappDigits) {
    const d = live.whatsappDigits, loc = d.startsWith("880") ? d.slice(3) : d;
    DATA.whatsapp = { wa: d, show: "+880 " + loc.slice(0, 4) + "-" + loc.slice(4) };
  }
  console.log("live.json merged (as of " + DATA.asOf + ")");
} catch (e) { if (e.code !== "ENOENT") throw e; console.log("no live.json — using the built-in DATA"); }

const works = DATA.work, posts = works.filter((w) => w.kind !== "article");
const max = Math.max(...posts.map((p) => p.views)), sum = posts.reduce((a, p) => a + p.views, 0);
const over70 = posts.filter((p) => p.views >= 70000).length;
const topReel = Math.max(...posts.filter((p) => p.kind === "reel").map((p) => p.views)), topCard = Math.max(...posts.filter((p) => p.kind === "graphic").map((p) => p.views));
const SP = Object.fromEntries(DATA.svc.map((s) => [s.k, s]));
const SVC_SHOWN = DATA.svc.filter((s) => !s.hidden);

const L = {
  en: {
    locale: "en-US", dir: "ltr",
    n: (x) => new Intl.NumberFormat("en-US").format(x),
    compact: (x) => (x >= 1e6 ? (x / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : x >= 1e3 ? (x / 1e3).toFixed(1).replace(/\.0$/, "") + "K" : String(x)),
    growth: (g) => "↑ " + g,
    date: (d, o) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", Object.assign({ timeZone: "UTC" }, o || { day: "numeric", month: "short" })),
    title: "Media Kit", kicker: "Bangladesh Startup & Business News", sub: "Verified insights, funding updates and founder stories",
    about_h: "Who we are",
    about: "Voice of Startup Bangladesh (VOSB) is a Bangla and English news platform for Bangladesh's startup, business and investment community. We publish funding and competition updates, founder stories, business and policy news, and practical opportunities for new entrepreneurs. Information is gathered from official sources such as BIDA, BEPZA, BEZA, BSCIC, the ICT Ministry, the Bangladesh Hi-Tech Park Authority and the PPP Authority.",
    reach_h: "Reach at a glance", fb: "Facebook page", last28: "last 28 days", web: "Website", last30: "monthly / last 30 days",
    k_views: "Views", k_eng: "Engagement", k_follows: "New follows", k_vis: "Monthly website visitors", k_members: "Registered members", k_reads: "Article reads", k_pv: "Monthly page views", k_news: "Newsletter subscribers", k_art: "Articles published", k_co: "Company profiles",
    vsprev: "vs previous 28 days",
    p2_h: "Audience & performance", fb_h: "Facebook — the last 9 posts", fb_sub: "Views per post as reported by Meta, 6–16 Nov 2026",
    fb_sum1: "Total views", fb_sum2: "Posts above 70,000 views", fb_sum3: "Best post", fb_sum4: "Median post", fb_sum5: "Average per post",
    of: "of", web_h: "Website & newsletter", art_note: (a, b) => `${a} articles published in total, ${b} in the last 30 days`, news_note: "active subscribers", co_note: "listed in the startup directory",
    who_h: "Who reads us", who: "Entrepreneurs, investors and customers across Bangladesh who follow startup, business and funding news — in Bangla and English.",
    notes_h: "How to read these numbers", notes: [
      "Facebook figures come from Meta Page insights (28 days to " + "{ASOF}" + "). “Views” is Meta’s count of times content was shown or played — one person can view more than once. “New follows” are follows gained in the period, not total followers.",
      "Monthly website visitors and page views are the figures reported by the VOSB team. Article reads, newsletter and directory numbers are first-party data (30 days to {ASOF}); reads count real readers only — bots, crawlers and our own team’s visits are excluded.",
      "All figures are a snapshot and change daily. Growth is compared with the previous period of the same length.",
    ],
    p3_h: "Example posts", p3_sub: "Founder-story posts from our page — each with the performance Meta reported for it.",
    pv: "Views", pr: "Reactions", pc: "Comments", ps: "Shares",
    p4_h: "Ways to work with us", p4_sub: "",
    th_s: "Service", th_d: "What you get", th_p: "Price", th_b: "Booking",
    quote: "Quoted per brief",
    svc: [
      ["Sponsored article", "Your brand or story as an article on the VOSB website in Bangla and English.", "Up to 10 per day"],
      ["Facebook post", "A promotional post on the Voice of Startup Bangladesh Facebook page.", "1 per day"],
      ["Founder story / interview", "An in-depth feature or interview about your founder journey.", "Date from calendar"],
      ["Event / launch coverage", "Coverage and promotion for your event, product or app launch.", "On request"],
      ["Brand collaboration", "Monthly or yearly partnership with regular content and promotion.", "On request"],
      ["Something else", "Have another idea or need? Tell us and we will propose a plan.", "On request"],
    ],
    how_h: "How booking works", how: ["Choose a service", "Pick a publish date from the booking calendar (up to 60 days ahead)", "Send your brief — we review it and confirm the price", "Pay, and we publish on your date"],
    c_h: "Get in touch", c_book: "Book online (free account to order)", c_mail: "Partnerships",
    asof: "As of", page: "Page",
    also: "Facebook page: 15,000+ followers. Also on Instagram, LinkedIn, YouTube and X.",
    top_h: "Most-read stories", reads: "reads",
    mem: (m, n, sh) => `${n} registered members — ${m.founder} founders, ${m.reader} readers, ${m.investor} investors, ${m.other} other · ${sh} article shares`,
    price_note: (a, b) => `Our packages range from ৳${a} to ৳${b}, depending on the service and format. The exact price is confirmed for each brief.`,
    cap_web: "Website: monthly visitors and page views as reported by the VOSB team; article reads are the last 30 days, real readers only (bots and our own team excluded).",
    combined: (n) => ` About ${n} followers combined across all our channels.`,
    pct: (x) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(x) + "%",
    aud_h: "Who sees our content", aud_sub: (d, v) => `Audience of our best-performing post (${d} — 137,068 views, ${v} viewers), as reported by Meta. Other posts may differ.`,
    age_h: "Age", gen_h: "Gender", cty_h: "Country", src_h: "Where the views came from",
    men: "Men", women: "Women", unknown: "Unknown", other: "Other", bd: "Bangladesh", in: "India",
    suggested: "Suggested", followerfeed: "Follower feed", unavailable: "Unavailable", search: "Search",
    disc: (nf) => `${nf}% of this post’s viewers were not yet following the page — it reached new people.`,
    dir_h: "Companies in our directory", dir_sub: "VOSB profiles Bangladesh’s leading and fast-growing companies. These are editorial listings in our company directory — not clients or partners, and inclusion is not an endorsement. Logos belong to their respective owners.",
    free_until: "Free until 31 December 2026", custom_disc: "Depends on the discussion", custom_q: "Custom quote",
    units: ["per article", "per post", "per feature", "per event"],
    price_note2: "All prices are in Bangladeshi taka (৳), per item. The exact scope is confirmed from your brief.",
    cov_h: "What we cover", cov: ["Latest news", "Funding & competitions", "Founder stories", "Business & policy", "Opportunities for new entrepreneurs", "Startup & company directory"],
    why_h: "Why partner with us",
    why: (f) => [["Proven reach", `${f} Facebook views in 28 days, up 11x on the previous 28 days.`], ["Bilingual", "Sponsored articles are published in both Bangla and English."], ["Trusted sources", "Information is gathered from official government sources."]],
  },
  bn: {
    locale: "bn-BD", dir: "ltr",
    n: (x) => new Intl.NumberFormat("bn-BD").format(x),
    compact: (x) => { const f = (v, u) => new Intl.NumberFormat("bn-BD", { maximumFractionDigits: 1 }).format(v) + " " + u; return x >= 1e7 ? f(x / 1e7, "কোটি") : x >= 1e5 ? f(x / 1e5, "লাখ") : x >= 1e3 ? f(x / 1e3, "হাজার") : new Intl.NumberFormat("bn-BD").format(x); },
    growth: (g) => "↑ " + new Intl.NumberFormat("bn-BD").format(parseInt(g, 10)) + (g.endsWith("x") ? " গুণ" : "%"),
    date: (d, o) => new Date(d + "T00:00:00Z").toLocaleDateString("bn-BD", Object.assign({ timeZone: "UTC" }, o || { day: "numeric", month: "long" })),
    title: "মিডিয়া কিট", kicker: "বাংলাদেশের স্টার্টআপ ও ব্যবসার খবর", sub: "যাচাইকৃত তথ্য, ফান্ডিং আপডেট ও ফাউন্ডার স্টোরি",
    about_h: "আমরা কারা",
    about: "ভয়েস অব স্টার্টআপ বাংলাদেশ (VOSB) বাংলাদেশের স্টার্টআপ, ব্যবসা ও বিনিয়োগ সমাজের জন্য বাংলা ও ইংরেজি দুই ভাষার নিউজ প্ল্যাটফর্ম। আমরা ফান্ডিং ও প্রতিযোগিতার আপডেট, ফাউন্ডার স্টোরি, ব্যবসা ও নীতিমালার খবর এবং নতুন উদ্যোক্তাদের জন্য কাজের তথ্য ও সুযোগ প্রকাশ করি। তথ্য সংগ্রহ করা হয় BIDA, BEPZA, BEZA, BSCIC, আইসিটি মন্ত্রণালয়, বাংলাদেশ হাই-টেক পার্ক কর্তৃপক্ষ ও PPP অথরিটির মতো সরকারি সংস্থার সূত্র থেকে।",
    reach_h: "এক নজরে রিচ", fb: "ফেসবুক পেজ", last28: "গত ২৮ দিন", web: "ওয়েবসাইট", last30: "মাসিক / গত ৩০ দিন",
    k_views: "ভিউ", k_eng: "এনগেজমেন্ট", k_follows: "নতুন ফলো", k_vis: "মাসিক ওয়েবসাইট ভিজিটর", k_members: "নিবন্ধিত সদস্য", k_reads: "আর্টিকেল রিড", k_pv: "মাসিক পেজ ভিউ", k_news: "নিউজলেটার সাবস্ক্রাইবার", k_art: "প্রকাশিত আর্টিকেল", k_co: "কোম্পানি প্রোফাইল",
    vsprev: "আগের ২৮ দিনের তুলনায়",
    p2_h: "অডিয়েন্স ও পারফরম্যান্স", fb_h: "ফেসবুক — সর্বশেষ ৯টি পোস্ট", fb_sub: "মেটা-র দেওয়া প্রতি পোস্টের ভিউ, ৬–১৬ নভেম্বর ২০২৬",
    fb_sum1: "মোট ভিউ", fb_sum2: "৭০ হাজারের বেশি ভিউ", fb_sum3: "সেরা পোস্ট", fb_sum4: "মধ্যমান (মিডিয়ান)", fb_sum5: "গড় প্রতি পোস্টে",
    of: "/", web_h: "ওয়েবসাইট ও নিউজলেটার", art_note: (a, b) => `মোট ${new Intl.NumberFormat("bn-BD").format(a)}টি আর্টিকেল, গত ৩০ দিনে ${new Intl.NumberFormat("bn-BD").format(b)}টি`, news_note: "সক্রিয় সাবস্ক্রাইবার", co_note: "স্টার্টআপ ডিরেক্টরিতে তালিকাভুক্ত",
    who_h: "আমাদের পাঠক", who: "বাংলাদেশের উদ্যোক্তা, বিনিয়োগকারী ও গ্রাহক — যারা বাংলা ও ইংরেজিতে স্টার্টআপ, ব্যবসা ও ফান্ডিংয়ের খবর অনুসরণ করেন।",
    notes_h: "সংখ্যাগুলো কীভাবে পড়বেন", notes: [
      "ফেসবুকের তথ্য মেটা পেজ ইনসাইটস থেকে ({ASOF} পর্যন্ত ২৮ দিন)। “ভিউ” মানে মেটা যতবার কনটেন্ট দেখিয়েছে বা চালিয়েছে — একই ব্যক্তি একাধিকবার দেখতে পারেন। “নতুন ফলো” মানে ওই সময়ে যুক্ত হওয়া ফলো, মোট ফলোয়ার নয়।",
      "মাসিক ওয়েবসাইট ভিজিটর ও পেজ ভিউ VOSB টিমের দেওয়া তথ্য। আর্টিকেল রিড, নিউজলেটার ও ডিরেক্টরির সংখ্যা আমাদের নিজস্ব ডেটা ({ASOF} পর্যন্ত ৩০ দিন); রিড শুধু প্রকৃত পাঠক গোনা হয় — বট, ক্রলার ও আমাদের নিজস্ব টিমের ভিজিট বাদ।",
      "সংখ্যাগুলো একটি নির্দিষ্ট দিনের চিত্র এবং প্রতিদিন বদলায়। প্রবৃদ্ধি আগের সমান সময়ের সাথে তুলনা করা।",
    ],
    p3_h: "উদাহরণ পোস্ট", p3_sub: "আমাদের পেজের ফাউন্ডার-স্টোরি পোস্ট — প্রতিটির নিচে মেটা-র দেওয়া পারফরম্যান্স।",
    pv: "ভিউ", pr: "রিঅ্যাকশন", pc: "কমেন্ট", ps: "শেয়ার",
    p4_h: "আমাদের সাথে কাজের উপায়", p4_sub: "",
    th_s: "সেবা", th_d: "যা পাবেন", th_p: "দাম", th_b: "বুকিং",
    quote: "ব্রিফ অনুযায়ী কোটেশন",
    svc: [
      ["স্পনসর্ড আর্টিকেল", "আপনার ব্র্যান্ড বা গল্প নিয়ে লেখা আর্টিকেল VOSB ওয়েবসাইটে বাংলা ও ইংরেজি দুই ভাষায় প্রকাশ হবে।", "প্রতিদিন সর্বোচ্চ ১০টি"],
      ["ফেসবুক পোস্ট", "Voice of Startup Bangladesh ফেসবুক পেজে প্রমোশনাল পোস্ট।", "প্রতিদিন ১টি"],
      ["ফাউন্ডার স্টোরি / ইন্টারভিউ", "আপনার উদ্যোক্তা-যাত্রা নিয়ে বিস্তারিত ফিচার বা ইন্টারভিউ।", "ক্যালেন্ডার থেকে তারিখ"],
      ["ইভেন্ট / লঞ্চ কভারেজ", "আপনার ইভেন্ট, প্রোডাক্ট বা অ্যাপ লঞ্চের কভারেজ ও প্রচার।", "অনুরোধে"],
      ["ব্র্যান্ড কোলাবরেশন", "মাসিক বা বার্ষিক পার্টনারশিপ — নিয়মিত কনটেন্ট ও প্রচার।", "অনুরোধে"],
      ["অন্য কোনো আইডিয়া", "আপনার আলাদা আইডিয়া বা প্রয়োজন থাকলে জানান — আমরা প্রস্তাব দেব।", "অনুরোধে"],
    ],
    how_h: "বুকিং যেভাবে কাজ করে", how: ["একটি সেবা বেছে নিন", "বুকিং ক্যালেন্ডার থেকে প্রকাশের তারিখ নিন (৬০ দিন পর্যন্ত আগাম)", "আপনার ব্রিফ পাঠান — আমরা দেখে দাম নিশ্চিত করব", "পেমেন্ট করুন, আমরা আপনার তারিখে প্রকাশ করব"],
    c_h: "যোগাযোগ", c_book: "অনলাইনে বুকিং (অর্ডারে বিনামূল্যে অ্যাকাউন্ট লাগবে)", c_mail: "পার্টনারশিপ",
    asof: "তথ্য হালনাগাদ", page: "পৃষ্ঠা",
    also: "ফেসবুক পেজে ১৫,০০০+ ফলোয়ার। ইনস্টাগ্রাম, লিংকডইন, ইউটিউব ও এক্স-এও আছি।",
    top_h: "সবচেয়ে বেশি পড়া আর্টিকেল", reads: "রিড",
    mem: (m, n, sh) => { const b = new Intl.NumberFormat("bn-BD").format; return `${b(n)} জন নিবন্ধিত সদস্য — ${b(m.founder)} জন ফাউন্ডার, ${b(m.reader)} জন পাঠক, ${b(m.investor)} জন বিনিয়োগকারী, ${b(m.other)} জন অন্যান্য · ${b(sh)}টি আর্টিকেল শেয়ার`; },
    price_note: (a, b) => `আমাদের প্যাকেজ ৳${a} থেকে ৳${b} টাকার মধ্যে — সেবা ও ফরম্যাট অনুযায়ী। প্রতিটি ব্রিফ দেখে সঠিক দাম নিশ্চিত করা হয়।`,
    cap_web: "ওয়েবসাইট: মাসিক ভিজিটর ও পেজ ভিউ VOSB টিমের তথ্য অনুযায়ী; আর্টিকেল রিড গত ৩০ দিনের, শুধু প্রকৃত পাঠক (বট ও আমাদের নিজস্ব টিমের ভিজিট বাদ)।",
    combined: (n) => ` সব চ্যানেল মিলিয়ে প্রায় ${n} ফলোয়ার।`,
    pct: (x) => new Intl.NumberFormat("bn-BD", { maximumFractionDigits: 1 }).format(x) + "%",
    aud_h: "আমাদের কনটেন্ট কারা দেখেন", aud_sub: (d, v) => `আমাদের সবচেয়ে ভালো পারফর্ম করা পোস্টের (${d} — ১,৩৭,০৬৮ ভিউ, ${v} দর্শক) অডিয়েন্স, মেটা-র দেওয়া তথ্য অনুযায়ী। অন্য পোস্টে ভিন্ন হতে পারে।`,
    age_h: "বয়স", gen_h: "লিঙ্গ", cty_h: "দেশ", src_h: "ভিউ কোথা থেকে এসেছে",
    men: "পুরুষ", women: "নারী", unknown: "অজানা", other: "অন্যান্য", bd: "বাংলাদেশ", in: "ভারত",
    suggested: "সাজেস্টেড", followerfeed: "ফলোয়ার ফিড", unavailable: "অজানা", search: "সার্চ",
    disc: (nf) => `এই পোস্টের ${new Intl.NumberFormat("bn-BD").format(nf)}% দর্শক তখনো পেজ ফলো করতেন না — অর্থাৎ নতুন মানুষের কাছে পৌঁছেছে।`,
    dir_h: "আমাদের ডিরেক্টরির কোম্পানি", dir_sub: "VOSB বাংলাদেশের শীর্ষস্থানীয় ও দ্রুত বর্ধনশীল কোম্পানির প্রোফাইল প্রকাশ করে। এগুলো আমাদের কোম্পানি ডিরেক্টরির সম্পাদকীয় তালিকা — ক্লায়েন্ট বা পার্টনার নয়, এবং তালিকাভুক্তি কোনো সমর্থন নয়। লোগো সংশ্লিষ্ট মালিকদের।",
    free_until: "৩১ ডিসেম্বর ২০২৬ পর্যন্ত ফ্রি", custom_disc: "আলোচনা সাপেক্ষে", custom_q: "কাস্টম কোটেশন",
    units: ["প্রতি আর্টিকেল", "প্রতি পোস্ট", "প্রতি ফিচার", "প্রতি ইভেন্ট"],
    price_note2: "সব দাম বাংলাদেশি টাকায় (৳), প্রতিটির জন্য। আপনার ব্রিফ অনুযায়ী কাজের পরিধি নিশ্চিত করা হয়।",
    cov_h: "আমরা যা কভার করি", cov: ["সর্বশেষ সংবাদ", "ফান্ডিং ও প্রতিযোগিতা", "ফাউন্ডার স্টোরি", "ব্যবসা ও নীতিমালা", "নতুন উদ্যোক্তাদের জন্য সুযোগ", "স্টার্টআপ ও কোম্পানি ডিরেক্টরি"],
    why_h: "কেন আমাদের সাথে",
    why: (f) => [["প্রমাণিত রিচ", `গত ২৮ দিনে ফেসবুকে ${f} ভিউ — আগের ২৮ দিনের চেয়ে ১১ গুণ বেশি।`], ["দুই ভাষায়", "স্পনসর্ড আর্টিকেল বাংলা ও ইংরেজি দুই ভাষাতেই প্রকাশ হয়।"], ["নির্ভরযোগ্য সূত্র", "তথ্য সংগ্রহ করা হয় সরকারি সূত্র থেকে।"]],
  },
};

/* ---- strings added in the 24 Dec 2026 rebuild (everything else comes from L above) ---- */
const M = {
  en: {
    k_avg: "Average views per post", k_peak: "Views on top-performing posts", k_video: "Reels & video views", k_fol: "Social media followers", k_news2: "Newsletter subscribers",
    fbk: "Facebook", cap_cover: "Facebook figures are the VOSB team’s summary of the page’s Meta insights. Each post performs differently and views are not guaranteed. Monthly website visitors are as reported by the VOSB team.",
    also2: "Find us on Facebook, Instagram, LinkedIn, YouTube and X.",
    work_h: "Featured Facebook work — views per post", work_sub: "Selected recent photo cards and reels from our page, with the views Meta reported. Not every post performs this well.",
    s_total: "Total views (these 9 posts)", s_reel: "Top reel", s_card: "Top photo-card post", s_70: "Posts above 70,000 views",
    reel_tag: "Reel",
    notes: [
      "Facebook figures (views per post, reels) are as reported by Meta for the posts shown. The average (30K+), the top-post range and the 200K+ video views are the VOSB team’s summary of the page’s performance. “Views” counts each time content is shown or played — one person can view more than once.",
      "Monthly website visitors (20,000+) is the figure reported by the VOSB team. Article reads, newsletter, directory and member numbers are first-party data (30 days to {ASOF}); reads count real readers only — bots, crawlers and our own team’s visits are excluded.",
      "All figures are a snapshot and change daily. We do not guarantee a specific number of views, clicks or sales; every post performs differently.",
    ],
    ex_sub: "Photo-card posts from our page — each with the performance Meta reported for it.",
    more_h: "Featured work", more_sub: "Every work sample featured on our PR page. Views, reactions and shares are as reported by Meta; for articles, “views” are reads of the article page reported by VOSB.",
    th_t: "Type", th_ti: "Title", th_da: "Date", th_v: "Views", th_r: "Reactions", th_sh: "Shares", th_l: "Link", t_graphic: "Photo card", t_reel: "Reel", t_article: "Article", open: "Open",
    svc_h: "Services & prices", svc_note: "All prices are in Bangladeshi taka (৳), per item. Services marked “Quoted per brief” are priced after we read your brief. We do not guarantee a specific number of views or sales.",
    th_s: "Service", th_d: "What you get", th_p: "Price", th_b: "Booking", quote: "Quoted per brief", per: "per item",
    how: ["Pick a service", "Choose a publish date on the booking calendar", "Send your brief", "Pay with bKash — we publish and share the link in “My orders”"],
    plans_h: "Monthly plans", month: "/ month", incl: "Included every month", extra: "Also included", multi: "Pay several months at once",
    sep: (w, s, p) => `Priced services bought separately: ${w} — you save ${s} (${p}%)`, mo: (m, tot, p) => `${m} months: ${tot} (${p}% off)`, rules_h: "How plans work", pop: "Most popular",
    why: (a, b, c) => [["Proven reach", `Average ${a}+ views per post, strong posts reach ${b}, and our top reel passed ${c} views.`], ["Bilingual", "Sponsored articles are published in both Bangla and English."], ["Trusted sources", "Information is gathered from official government sources."]],
    dir_n: (n) => `${n} company profiles are published in our directory.`,
    art_note: (a, b) => `${new Intl.NumberFormat("en-US").format(a)} articles published in total, ${new Intl.NumberFormat("en-US").format(b)} in the last 30 days`,
  },
  bn: {
    k_avg: "প্রতি পোস্টে গড় ভিউ", k_peak: "ভালো পারফর্ম করা পোস্টে ভিউ", k_video: "রিলস ও ভিডিওতে ভিউ", k_fol: "সোশ্যাল মিডিয়ায় ফলোয়ার", k_news2: "নিউজলেটার সাবস্ক্রাইবার",
    fbk: "ফেসবুক", cap_cover: "ফেসবুকের সংখ্যাগুলো মেটা ইনসাইটস থেকে VOSB টিমের সারাংশ। প্রতিটি পোস্টের পারফরম্যান্স আলাদা, নির্দিষ্ট ভিউয়ের নিশ্চয়তা দেওয়া হয় না। মাসিক ওয়েবসাইট ভিজিটর VOSB টিমের দেওয়া তথ্য।",
    also2: "আমরা ফেসবুক, ইনস্টাগ্রাম, লিংকডইন, ইউটিউব ও এক্স-এ আছি।",
    work_h: "নির্বাচিত ফেসবুক কাজ — প্রতি পোস্টের ভিউ", work_sub: "আমাদের পেজের সাম্প্রতিক নির্বাচিত ফটো কার্ড ও রিলস, মেটা-র দেওয়া ভিউসহ। সব পোস্ট এত ভালো করে না।",
    s_total: "মোট ভিউ (এই ৯টি পোস্ট)", s_reel: "সেরা রিলস", s_card: "সেরা ফটো কার্ড পোস্ট", s_70: "৭০ হাজারের বেশি ভিউ",
    reel_tag: "রিলস",
    notes: [
      "ফেসবুকের সংখ্যা (প্রতি পোস্টের ভিউ, রিলস) দেখানো পোস্টগুলোর জন্য মেটা-র দেওয়া তথ্য। গড় (৩০ হাজার+), ভালো পোস্টের রেঞ্জ ও ২ লাখ+ ভিডিও ভিউ পেজের পারফরম্যান্স নিয়ে VOSB টিমের সারাংশ। “ভিউ” মানে কনটেন্ট যতবার দেখানো বা চালানো হয়েছে — একই ব্যক্তি একাধিকবার দেখতে পারেন।",
      "মাসিক ওয়েবসাইট ভিজিটর (২০,০০০+) VOSB টিমের দেওয়া তথ্য। আর্টিকেল রিড, নিউজলেটার, ডিরেক্টরি ও সদস্যের সংখ্যা আমাদের নিজস্ব ডেটা ({ASOF} পর্যন্ত ৩০ দিন); রিড শুধু প্রকৃত পাঠকের — বট, ক্রলার ও আমাদের নিজস্ব টিমের ভিজিট বাদ।",
      "সংখ্যাগুলো একটি নির্দিষ্ট দিনের চিত্র এবং প্রতিদিন বদলায়। নির্দিষ্ট ভিউ, ক্লিক বা বিক্রির নিশ্চয়তা দেওয়া হয় না; প্রতিটি পোস্টের পারফরম্যান্স আলাদা।",
    ],
    ex_sub: "আমাদের পেজের ফটো কার্ড পোস্ট — প্রতিটির নিচে মেটা-র দেওয়া পারফরম্যান্স।",
    more_h: "নির্বাচিত কাজ", more_sub: "আমাদের PR পেজে দেখানো সব নমুনা কাজ। ভিউ, রিঅ্যাকশন ও শেয়ার মেটা-র দেওয়া তথ্য; আর্টিকেলের ক্ষেত্রে “ভিউ” মানে VOSB-র জানানো আর্টিকেল পেজের রিড।",
    th_t: "ধরন", th_ti: "শিরোনাম", th_da: "তারিখ", th_v: "ভিউ", th_r: "রিঅ্যাকশন", th_sh: "শেয়ার", th_l: "লিংক", t_graphic: "ফটো কার্ড", t_reel: "রিলস", t_article: "আর্টিকেল", open: "খুলুন",
    svc_h: "সেবা ও দাম", svc_note: "সব দাম বাংলাদেশি টাকায় (৳), প্রতিটির জন্য। “ব্রিফ অনুযায়ী কোটেশন” লেখা সেবার দাম আপনার ব্রিফ দেখে জানানো হয়। নির্দিষ্ট ভিউ বা বিক্রির নিশ্চয়তা দেওয়া হয় না।",
    th_s: "সেবা", th_d: "যা পাবেন", th_p: "দাম", th_b: "বুকিং", quote: "ব্রিফ অনুযায়ী কোটেশন", per: "প্রতিটি",
    how: ["একটি সেবা বেছে নিন", "বুকিং ক্যালেন্ডার থেকে প্রকাশের তারিখ নিন", "আপনার ব্রিফ পাঠান", "বিকাশে পেমেন্ট করুন — আমরা প্রকাশ করে “আমার অর্ডার”-এ লিংক দেব"],
    plans_h: "মাসিক সাবস্ক্রিপশন", month: "/ মাস", incl: "প্রতি মাসে যা পাবেন", extra: "আরও পাবেন", multi: "একসাথে কয়েক মাসের টাকা দিলে",
    sep: (w, s, p) => `দামসহ সেবাগুলো আলাদা কিনলে ${w} — সাশ্রয় ${s} (${p}%)`, mo: (m, tot, p) => `${m} মাস: ${tot} (${p}% ছাড়)`, rules_h: "প্ল্যান যেভাবে কাজ করে", pop: "সবচেয়ে জনপ্রিয়",
    why: (a, b, c) => [["প্রমাণিত রিচ", `প্রতি পোস্টে গড়ে ${a}+ ভিউ, ভালো পোস্টে ${b}, আর আমাদের সেরা রিলস ${c} ভিউ ছাড়িয়েছে।`], ["দুই ভাষায়", "স্পনসর্ড আর্টিকেল বাংলা ও ইংরেজি দুই ভাষাতেই প্রকাশ হয়।"], ["নির্ভরযোগ্য সূত্র", "তথ্য সংগ্রহ করা হয় সরকারি অনুমোদিত সংস্থার সূত্র থেকে।"]],
    dir_n: (n) => `আমাদের ডিরেক্টরিতে ${n}টি কোম্পানির প্রোফাইল প্রকাশিত আছে।`,
  },
};
/* texts that depend on the live "Our work" list */
const bnDig = (x) => String(x).replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[d]);
M.en.s_total = `Total views (these ${posts.length} posts)`;
M.bn.s_total = `মোট ভিউ (এই ${bnDig(posts.length)}টি পোস্ট)`;
const CUST = {
  en: ["Build your own monthly plan", "Not the right fit? Choose any of our services and how many you need each month. Our team prices exactly what you chose and you pay for 1, 3, 6 or 12 months — longer terms come with a discount. Start at www.voiceofstartup.bd/pr."],
  bn: ["নিজের মতো করে মাসিক প্ল্যান বানান", "প্যাকেজগুলো না মিললে আমাদের যেকোনো সেবা বেছে নিন, প্রতি মাসে কয়টি লাগবে ঠিক করুন। আপনার বাছাই অনুযায়ী আমাদের টিম দাম ঠিক করে জানাবে; ১, ৩, ৬ বা ১২ মাসের জন্য পেমেন্ট করা যায় — বেশি মাসে ছাড় আছে। শুরু করুন www.voiceofstartup.bd/pr থেকে।"],
};
/* booking steps follow the live calendar horizon and the payment methods that are switched on */
{
  const pay = DATA.pay && DATA.pay.length ? DATA.pay : [["bKash", "বিকাশ"]];
  const payEn = pay.map((x) => x[0]).join(" / "), payBn = pay.map((x) => x[1]).join(" / ");
  const H = DATA.horizon;
  M.en.how = ["Pick a service", "Choose a publish date on the booking calendar" + (H ? ` (up to ${H} days ahead)` : ""), "Send your brief", `Pay with ${payEn} — we publish and share the link in “My orders”`];
  M.bn.how = ["একটি সেবা বেছে নিন", "বুকিং ক্যালেন্ডার থেকে প্রকাশের তারিখ নিন" + (H ? ` (সর্বোচ্চ ${bnDig(H)} দিন আগে পর্যন্ত)` : ""), "আপনার ব্রিফ পাঠান", `${payBn} দিয়ে পেমেন্ট করুন — আমরা প্রকাশ করে “আমার অর্ডার”-এ লিংক দেব`];
}
const TOTAL = 7;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function html(lang) {
  const t = Object.assign({}, L[lang], M[lang]), asof = t.date(DATA.asOf, { day: "numeric", month: "long", year: "numeric" });
  const foot = (n) => `<div class="foot"><span>Voice of Startup Bangladesh · ${esc(t.title)}</span><span>${t.asof}: ${asof}</span><span>${t.page} ${t.n(n)}/${t.n(TOTAL)}</span></div>`;
  const stat = (v, k, g, sub) => `<div class="stat"><b>${v}</b><span>${k}</span>${g ? `<i>${g}${sub ? " " + esc(sub) : ""}</i>` : ""}</div>`;
  const S = DATA.stats, s = DATA.site, taka = (x) => "৳" + t.n(x), dname = (w) => w.title_x;
  const tag = (w) => (w.kind === "reel" ? ` <span class="rt">${esc(t.reel_tag)}</span>` : "");
  const byDate = posts.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const bars = byDate.map((p) => `<div class="bar"><span class="bd">${t.date(p.date)}${tag(p)}</span><div class="bt"><div class="bf${p.views >= 70000 ? " hi" : ""}" style="width:${Math.max(1.5, (p.views / max) * 100)}%"></div></div><span class="bv">${t.n(p.views)}</span></div>`).join("");
  const ex = DATA.examples.map((e) => `<figure class="ex"><img src="img/${e.img}" alt=""><figcaption><div class="et">${esc(lang === "bn" ? e.bn : e.en)}</div><div class="ed">${t.date(e.date, { day: "numeric", month: "long", year: "numeric" })}</div>
    <div class="em"><span><b>${t.n(e.views)}</b>${t.pv}</span><span><b>${t.n(e.react)}</b>${t.pr}</span><span><b>${t.n(e.com)}</b>${t.pc}</span><span><b>${t.n(e.sh)}</b>${t.ps}</span></div></figcaption></figure>`).join("");
  const dash = "–", nz = (x) => (x == null ? dash : t.n(x));
  const workRows = works.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((w) => `<tr><td class="wt">${esc(t["t_" + w.kind])}</td><td>${esc(lang === "bn" ? w.bn : w.en)}</td><td class="nw">${t.date(w.date, { day: "numeric", month: "short", year: "numeric" })}</td><td class="num">${t.n(w.views)}</td><td class="num">${nz(w.react)}</td><td class="num">${nz(w.sh)}</td><td class="nw"><a href="${esc(w.url)}">${esc(t.open)}</a></td></tr>`).join("");
  const svcRows = SVC_SHOWN.map((r) => { const d = r[lang]; return `<tr><td class="sn">${esc(d[0])}</td><td>${esc(d[1])}</td><td class="pq">${r.price == null ? `<b class="qq">${esc(t.quote)}</b>` : `<b>${taka(r.price)}</b><small>${esc(t.per)}</small>`}</td><td>${esc(d[2])}</td></tr>`; }).join("");
  const A = DATA.aud, hb = (label, v) => `<div class="hb"><span>${esc(label)}</span><div class="bt"><div class="bf hi" style="width:${v}%"></div></div><b>${t.pct(v)}</b></div>`;
  const bnd = (x) => (lang === "bn" ? String(x).replace(/[0-9]/g, (d) => "০১২৩৪৫৬৭৮৯"[d]) : x);
  const lab = (k) => bnd(L[lang][k] !== undefined ? L[lang][k] : k);
  const audHtml = `<div class="cards2">
    <div class="card"><h4>${esc(t.age_h)}</h4>${A.age.map(([k, v]) => hb(lab(k), v)).join("")}</div>
    <div class="card"><h4>${esc(t.gen_h)}</h4><div class="stk"><i style="width:${A.gender.men}%;background:#0b2f66"></i><i style="width:${A.gender.women}%;background:#ff7522"></i><i style="width:${A.gender.unknown}%;background:#9ec9f2"></i></div>
      <div class="leg"><span><u style="background:#0b2f66"></u>${esc(t.men)} <b>${t.pct(A.gender.men)}</b></span><span><u style="background:#ff7522"></u>${esc(t.women)} <b>${t.pct(A.gender.women)}</b></span><span><u style="background:#9ec9f2"></u>${esc(t.unknown)} <b>${t.pct(A.gender.unknown)}</b></span></div></div>
    <div class="card"><h4>${esc(t.cty_h)}</h4>${A.country.map(([k, v]) => hb(lab(k), v)).join("")}</div>
    <div class="card"><h4>${esc(t.src_h)}</h4>${A.source.map(([k, v]) => hb(lab(k), v)).join("")}</div></div>
    <div class="ins">${esc(t.disc(A.nonFollowers))}</div>`;
  const dirHtml = `<div class="logos">${DATA.dir.map(([k, n]) => `<div class="lg"><img src="logos/${k}.png" alt=""><span>${esc(n)}</span></div>`).join("")}</div>`;
  const how = t.how.map((h, i) => `<li><b>${t.n(i + 1)}</b><span>${esc(h)}</span></li>`).join("");
  const siteAsof = t.date(DATA.siteAsOf || DATA.asOf, { day: "numeric", month: "long", year: "numeric" });
  const notes = t.notes.map((n) => `<li>${esc(n.replace(/\{ASOF\}/g, siteAsof).replace("20,000+", t.n(S.visitors) + "+").replace("২০,০০০+", t.n(S.visitors) + "+").replace("30K+", t.compact(S.avgViews) + "+").replace("200K+", t.compact(S.videoViews) + "+").replace("৩০ হাজার+", t.compact(S.avgViews) + "+").replace("২ লাখ+", t.compact(S.videoViews) + "+"))}</li>`).join("");
  // plans
  const worth = (p) => p.items.reduce((a, [q, k]) => a + q * (SP[k].price || 0), 0);
  const planHtml = DATA.plans.map((p) => {
    const w = worth(p), save = w - p.price, pct = w ? Math.round((save / w) * 100) : 0;
    const li = p.items.map(([q, k]) => `<li>${t.n(q)} × ${esc(SP[k][lang][0])}</li>`).join("");
    const perks = p.perks.map((x) => `<li>${esc(lang === "bn" ? x[1] : x[0])}</li>`).join("");
    const bulk = p.bulk.map(([m, pc]) => `<div>${esc(t.mo(t.n(m), taka(Math.round((p.price * m * (100 - pc)) / 100)), t.n(pc)))}</div>`).join("");
    return `<div class="plan${p.popular ? " pop" : ""}">${p.popular ? `<span class="badge">${esc(t.pop)}</span>` : ""}<h4>${esc(p[lang])}</h4><div class="tg">${esc(p.tag[lang === "bn" ? 1 : 0])}</div>
      <div class="pp">${taka(p.price)} <small>${esc(t.month)}</small></div>
      <div class="ph">${esc(t.incl)}</div><ul>${li}</ul>${perks ? `<div class="ph">${esc(t.extra)}</div><ul>${perks}</ul>` : ""}
      ${save > 0 ? `<div class="sv">${esc(t.sep(taka(w), taka(save), t.n(pct)))}</div>` : ""}<div class="ph">${esc(t.multi)}</div><div class="mm">${bulk}</div></div>`;
  }).join("");
  const rules = DATA.plansRules.map((r) => `<li>${esc(r[lang === "bn" ? 1 : 0])}</li>`).join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Voice of Startup Bangladesh — ${esc(t.title)}</title><style>
@font-face{font-family:"Hind Siliguri";font-weight:400;src:url(fonts/hind-siliguri-bengali-400-normal.woff2);unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC}
@font-face{font-family:"Hind Siliguri";font-weight:600;src:url(fonts/hind-siliguri-bengali-600-normal.woff2);unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC}
@font-face{font-family:"Hind Siliguri";font-weight:700;src:url(fonts/hind-siliguri-bengali-700-normal.woff2);unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+200C-200D,U+20B9,U+25CC}
@font-face{font-family:"Hind Siliguri";font-weight:400;src:url(fonts/hind-siliguri-latin-400-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+2190-2193,U+20AC}
@font-face{font-family:"Hind Siliguri";font-weight:600;src:url(fonts/hind-siliguri-latin-600-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+2190-2193,U+20AC}
@font-face{font-family:"Hind Siliguri";font-weight:700;src:url(fonts/hind-siliguri-latin-700-normal.woff2);unicode-range:U+0000-00FF,U+2000-206F,U+2190-2193,U+20AC}
@page{size:A4;margin:0}
:root{--o:#ff7522;--od:#e55f0f;--os:#fff1e8;--k:#0b0b0b;--t:#141414;--m:#5d5d5d;--l:#e7e7e7;--g:#0b8a4b}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff}
body{font-family:"Hind Siliguri","Noto Sans",system-ui,sans-serif;color:var(--t);font-size:10.5pt;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;position:relative;overflow:hidden;page-break-after:always;padding:15mm 15mm 17mm}
.page:last-child{page-break-after:auto}
.foot{position:absolute;left:15mm;right:15mm;bottom:8mm;display:flex;justify-content:space-between;font-size:8pt;color:var(--m);border-top:1px solid var(--l);padding-top:2.5mm}
h2{font-size:17pt;line-height:1.25;font-weight:700;margin-bottom:1.5mm}
h3{font-size:11.5pt;font-weight:700;margin:0 0 1.5mm}
.sub{color:var(--m);font-size:9.5pt;margin-bottom:5mm}
.bar-top{height:3mm;background:var(--o);position:absolute;left:0;right:0;top:0}
a{color:var(--od);text-decoration:none}
/* cover */
.cover{background:linear-gradient(180deg,#fff 0,#fff 58%,var(--os) 100%)}
.cover .logo{height:24mm;margin-top:4mm}
.cover .kick{margin-top:14mm;color:var(--od);font-weight:700;font-size:11pt;letter-spacing:.04em;text-transform:uppercase}
.cover h1{font-size:34pt;line-height:1.1;font-weight:700;margin:2mm 0 3mm}
.cover .lead{font-size:14pt;color:var(--m);max-width:150mm;line-height:1.4}
.cover .grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4mm;margin-top:12mm}
.stat{background:#fff;border:1px solid var(--l);border-top:3px solid var(--o);border-radius:3mm;padding:4mm 4mm 3.5mm}
.stat b{display:block;font-size:22pt;line-height:1.15;font-weight:700}
.stat b .lvw{font-size:${lang==="bn"?"15pt":"22pt"};display:inline-block;line-height:${lang==="bn"?"1.55":"1.15"};white-space:nowrap;color:var(--t);font-weight:700}
.stat span{display:block;font-size:9.5pt;color:var(--m)}
.stat i{display:block;font-style:normal;font-size:8.5pt;color:var(--g);font-weight:600;margin-top:1mm}
.cap{font-size:9pt;color:var(--m);margin:3mm 0 0}
.about{margin-top:10mm;max-width:165mm}
.about p{margin-top:1mm}
.also{margin-top:5mm;font-size:9.5pt;color:var(--m)}
/* page 2 */
.sum{display:grid;grid-template-columns:repeat(5,1fr);gap:2.5mm;margin:3mm 0 4mm}
.sum div{background:var(--os);border-radius:2.5mm;padding:2.5mm 2.5mm}.sum b{display:block;font-size:13pt;line-height:1.2}.sum span{font-size:8.5pt;color:var(--m);line-height:1.3;display:block}
.bar{display:grid;grid-template-columns:30mm 1fr 20mm;align-items:center;gap:2mm;margin:.8mm 0;font-size:9pt}
.bd{color:var(--m)}.bv{text-align:right;font-weight:600}
.rt{display:inline-block;background:var(--k);color:#fff;border-radius:1mm;font-size:7pt;padding:0 1.3mm;margin-left:1mm;vertical-align:1px}
.bt{height:4.2mm;background:#f1f1f1;border-radius:1mm;overflow:hidden}.bf{height:100%;background:#f5b48a}.bf.hi{background:var(--o)}
.sec{margin-top:5mm}
.top{list-style:none;margin-top:1.5mm}.top li{display:grid;grid-template-columns:6mm 1fr auto;gap:2mm;align-items:baseline;padding:1.2mm 0;border-bottom:1px solid var(--l);font-size:9.5pt}.top b{color:var(--od)}.top em{font-style:normal;font-weight:600;color:var(--t)}
.pnote{background:var(--os);border-left:3px solid var(--o);border-radius:0 2mm 2mm 0;padding:3mm 4mm;font-size:10pt;font-weight:600;margin-top:1mm}
.web{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin-top:2mm}.web .stat{padding:2.5mm 4mm 2.2mm}.web .stat b{font-size:17pt}
.small{font-size:8.5pt;color:var(--m);margin-top:1mm}
.notes{margin-top:4mm;border-top:1px solid var(--l);padding-top:3mm}.notes ul{padding-left:4.5mm;font-size:8.5pt;color:var(--m)}.notes li{margin:1mm 0}
/* examples */
.exg{display:grid;grid-template-columns:1fr 1fr;gap:5mm 5mm;margin-top:1mm}
.ex{border:1px solid var(--l);border-radius:3mm;overflow:hidden;background:#fff}
.ex img{display:block;width:100%;aspect-ratio:1/1;object-fit:cover;object-position:50% 0}
.ex figcaption{padding:2.5mm 3.5mm 3mm}
.et{font-weight:700;font-size:10pt;line-height:1.35}.ed{font-size:8.5pt;color:var(--m);margin-bottom:2mm}
.em{display:grid;grid-template-columns:repeat(4,1fr);gap:1.5mm}.em span{font-size:7.5pt;color:var(--m);line-height:1.25}.em b{display:block;font-size:11pt;color:var(--t)}
/* tables */
table{width:100%;border-collapse:collapse;font-size:9.5pt;margin-top:2mm}
th{background:var(--k);color:#fff;text-align:left;font-weight:600;padding:2mm 2.5mm;font-size:9pt}
td{border-bottom:1px solid var(--l);padding:1.6mm 2.5mm;vertical-align:top;line-height:1.4}
td.sn{font-weight:700;width:38mm}td.pq{width:34mm;color:var(--od);font-weight:600}
td:last-child{width:28mm}
.worktbl td{font-size:9pt;padding:2mm 2mm}.worktbl th{padding:2mm 2mm}.worktbl td.wt{width:19mm;color:var(--od);font-weight:600}.worktbl td.num{text-align:right;width:16mm;font-weight:600}.worktbl th.num{text-align:right}.worktbl td.nw{white-space:nowrap;width:22mm}
.how{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin-top:2mm}
.how li{background:var(--os);border-radius:2.5mm;padding:3mm}.how b{display:inline-flex;width:6mm;height:6mm;border-radius:50%;background:var(--o);color:#fff;align-items:center;justify-content:center;font-size:9pt;margin-bottom:1.5mm}.how span{display:block;font-size:9pt;line-height:1.4}
.cov{display:grid;grid-template-columns:1fr 1fr;gap:1.5mm 6mm;margin-top:2mm;list-style:none}.cov li{font-size:10.5pt;padding-left:5mm;position:relative}.cov li:before{content:"";position:absolute;left:0;top:2.6mm;width:2.2mm;height:2.2mm;border-radius:50%;background:var(--o)}
.why{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin-top:2mm}.why div{border:1px solid var(--l);border-top:3px solid var(--o);border-radius:2.5mm;padding:2.8mm 3.5mm}.why b{display:block;font-size:11pt;margin-bottom:1mm}.why span{font-size:9.5pt;color:var(--m);line-height:1.45}
.cards2{display:grid;grid-template-columns:1fr 1fr;gap:4mm;margin-top:1mm}.card{border:1px solid var(--l);border-radius:3mm;padding:4mm 4.5mm}.card h4{font-size:10.5pt;margin-bottom:2mm}
.hb{display:grid;grid-template-columns:27mm 1fr 14mm;gap:2mm;align-items:center;font-size:9.5pt;margin:1.6mm 0}.hb b{text-align:right}.hb .bt{height:3.6mm}
.stk{display:flex;height:5.5mm;border-radius:1.5mm;overflow:hidden;margin:1mm 0 2mm}.stk i{display:block;height:100%}.leg{font-size:8.5pt;color:var(--m);display:flex;gap:4mm;flex-wrap:wrap}.leg b{color:var(--t)}.leg u{display:inline-block;width:2.4mm;height:2.4mm;border-radius:50%;margin-right:1mm;text-decoration:none}
.ins{margin-top:4mm;background:var(--os);border-left:3px solid var(--o);border-radius:0 2mm 2mm 0;padding:3mm 4mm;font-size:10pt;font-weight:600}
.logos{display:grid;grid-template-columns:repeat(5,1fr);gap:4mm 3mm;margin-top:2.5mm}.lg{text-align:center;font-size:8.5pt;line-height:1.25}.lg img{width:21mm;height:21mm;border-radius:14%;border:1px solid var(--l);display:block;margin:0 auto 1.5mm;object-fit:cover}
td.pq b{display:block;font-size:11pt;color:var(--t)}td.pq b.qq{font-size:9pt;color:var(--m);font-weight:600}td.pq small{display:block;font-size:8.5pt;color:var(--m);font-weight:400}
.contact{margin-top:5mm;background:var(--k);color:#fff;border-radius:3mm;padding:4mm 6mm;display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.contact h3{color:#fff}.contact a{color:#ffb98c;text-decoration:none}.contact p{font-size:9.5pt;margin-top:1mm}
/* plans */
.cust{margin-top:3.5mm;border:1px solid var(--l);border-left:3px solid var(--o);border-radius:2.5mm;padding:2.6mm 4mm;background:var(--os)}.cust b{font-size:11pt;margin-right:2mm}.cust span{font-weight:600;color:var(--od);font-size:9.5pt}.cust p{font-size:9.2pt;color:var(--m);margin-top:.8mm;line-height:1.4}
.plans{display:grid;grid-template-columns:repeat(3,1fr);gap:3.5mm;margin-top:3mm}
.plan{position:relative;border:1px solid var(--l);border-top:3px solid var(--o);border-radius:3mm;padding:4mm 4mm 3.5mm}
.plan.pop{border:1.6px solid var(--o);border-top:3px solid var(--o);background:#fffaf6}
.badge{position:absolute;top:-3.2mm;right:3mm;background:var(--o);color:#fff;font-size:7.5pt;font-weight:700;border-radius:99px;padding:.4mm 2.6mm}
.plan h4{font-size:13pt}.plan .tg{font-size:8.5pt;color:var(--m)}
.plan .pp{font-size:19pt;font-weight:700;margin:1.5mm 0 2mm;line-height:1.2}.plan .pp small{font-size:9pt;color:var(--m);font-weight:400}
.plan .ph{font-size:8pt;font-weight:700;color:var(--od);text-transform:uppercase;letter-spacing:.03em;margin:2.5mm 0 .8mm}
.plan ul{list-style:none;font-size:9.5pt}.plan li{padding:.5mm 0 .5mm 4mm;position:relative;line-height:1.35}.plan li:before{content:"";position:absolute;left:0;top:2.1mm;width:1.9mm;height:1.9mm;border-radius:50%;background:var(--g)}
.plan .sv{font-size:8.5pt;color:var(--g);font-weight:600;margin-top:2.5mm;line-height:1.35}
.plan .mm{font-size:8.5pt;color:var(--m);line-height:1.5}
.rules{padding-left:4.5mm;font-size:9pt;color:var(--m);margin-top:1.5mm}.rules li{margin:.8mm 0}
</style></head><body>

<section class="page cover"><div class="bar-top"></div>
  <img class="logo" src="../../assets/logo.png" alt="Voice of Startup Bangladesh">
  <div class="kick">${esc(t.kicker)}</div><h1>${esc(t.title)}</h1><div class="lead">${esc(t.sub)}</div>
  <div class="grid">
    ${stat(t.compact(S.avgViews) + "+", `${t.k_avg} · ${t.fbk}`, "", "")}
    ${stat(`<span class="lvw">${t.compact(S.peakMin)}–${t.compact(S.peakMax)}</span>`, `${t.k_peak} · ${t.fbk}`, "", "")}
    ${stat(t.compact(S.videoViews) + "+", `${t.k_video} · ${t.fbk}`, "", "")}
  </div>
  <div class="grid" style="margin-top:4mm">
    ${stat(t.n(S.visitors) + "+", `${t.k_vis} · ${t.web}`, "", "")}
    ${stat(t.n(S.followers) + "+", t.k_fol, "", "")}
    ${stat(t.n(s.newsletter), t.k_news2, "", "")}
  </div>
  <p class="cap">${esc(t.cap_cover)}</p>
  <div class="about"><h3>${esc(t.about_h)}</h3><p>${esc(t.about)}</p><p class="also">${esc(t.also2)}</p></div>
  <div class="about" style="margin-top:8mm"><h3>${esc(t.cov_h)}</h3><ul class="cov">${t.cov.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></div>
  ${foot(1)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.p2_h)}</h2><p class="sub">${esc(t.who)}</p>
  <h3>${esc(t.work_h)}</h3><p class="small" style="margin:0 0 2mm">${esc(t.work_sub)}</p>
  <div class="sum"><div><b>${t.n(sum)}</b><span>${esc(t.s_total)}</span></div><div><b>${t.n(topReel)}</b><span>${esc(t.s_reel)}</span></div><div><b>${t.n(topCard)}</b><span>${esc(t.s_card)}</span></div><div><b>${t.n(over70)} ${t.of} ${t.n(posts.length)}</b><span>${esc(t.s_70)}</span></div><div><b>${t.n(S.followers)}+</b><span>${esc(t.k_fol)}</span></div></div>
  ${bars}
  <div class="sec"><h3>${esc(t.web_h)} <span style="font-weight:400;color:var(--m);font-size:9pt">· ${esc(t.last30)}</span></h3>
    <div class="web">${stat(t.n(S.visitors) + "+", t.k_vis, "", "")}${stat(t.n(s.reads30), t.k_reads, "", "")}${stat(t.n(s.newsletter), t.k_news, "", "")}</div>
    <div class="web">${stat(t.n(s.articles), t.k_art, "", "")}${stat(t.n(s.companies), t.k_co, "", "")}${stat(t.n(s.members.founder + s.members.reader + s.members.investor + s.members.other), t.k_members, "", "")}</div>
    <p class="small">${esc(t.art_note(s.articles, s.articles30))} · ${esc(t.news_note)} · ${esc(t.co_note)}</p></div>
  <div class="sec"><h3>${esc(t.top_h)}</h3><ol class="top">${s.top.map((x, i) => `<li><b>${t.n(i + 1)}</b><span>${esc(lang === "bn" ? x.bn : x.en)}</span><em>${t.n(x.reads)} ${esc(t.reads)}</em></li>`).join("")}</ol>
    <p class="small">${esc(t.mem(s.members, s.members.founder + s.members.reader + s.members.investor + s.members.other, s.shares))}</p></div>
  ${foot(2)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.aud_h)}</h2><p class="sub">${esc(t.aud_sub(t.date(A.post, { day: "numeric", month: "long", year: "numeric" }), t.compact(A.viewers)))}</p>
  ${audHtml}
  <div class="sec" style="margin-top:7mm"><h3>${esc(t.dir_h)}</h3><p class="small" style="margin:0 0 1mm">${esc(t.dir_sub)} ${esc(t.dir_n(t.n(s.companies)))}</p>${dirHtml}</div>
  <div class="notes" style="margin-top:9mm"><h3>${esc(t.notes_h)}</h3><ul>${notes}</ul></div>
  ${foot(3)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.p3_h)}</h2><p class="sub">${esc(t.ex_sub)}</p>
  <div class="exg">${ex}</div>
  ${foot(4)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.more_h)}</h2><p class="sub">${esc(t.more_sub)}</p>
  <table class="worktbl"><thead><tr><th>${esc(t.th_t)}</th><th>${esc(t.th_ti)}</th><th>${esc(t.th_da)}</th><th class="num">${esc(t.th_v)}</th><th class="num">${esc(t.th_r)}</th><th class="num">${esc(t.th_sh)}</th><th>${esc(t.th_l)}</th></tr></thead><tbody>${workRows}</tbody></table>
  ${foot(5)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.svc_h)}</h2>
  <div class="pnote">${esc(t.svc_note)}</div>
  <table><thead><tr><th>${esc(t.th_s)}</th><th>${esc(t.th_d)}</th><th>${esc(t.th_p)}</th><th>${esc(t.th_b)}</th></tr></thead><tbody>${svcRows}</tbody></table>
  <div class="sec"><h3>${esc(t.how_h)}</h3><ol class="how">${how}</ol></div>
  ${foot(6)}</section>

<section class="page"><div class="bar-top"></div>
  <h2>${esc(t.plans_h)}</h2><p class="sub">${esc(DATA.plansIntro[lang === "bn" ? 1 : 0])}</p>
  <div class="plans">${planHtml}</div>
  ${DATA.custom ? `<div class="cust"><b>Custom plan</b><span>${esc(CUST[lang][0])}</span><p>${esc(CUST[lang][1])}</p></div>` : ""}
  <div class="sec"><h3>${esc(t.rules_h)}</h3><ul class="rules">${rules}</ul></div>
  <div class="sec"><h3>${esc(t.why_h)}</h3><div class="why">${t.why(t.compact(S.avgViews), t.compact(S.peakMin) + "–" + t.compact(S.peakMax), t.compact(S.videoViews)).map((w) => `<div><b>${esc(w[0])}</b><span>${esc(w[1])}</span></div>`).join("")}</div></div>
  <div class="contact"><div><h3>${esc(t.c_h)}</h3><p>${esc(t.c_mail)}: <a href="mailto:${DATA.email}">${DATA.email}</a></p><p>WhatsApp: <a href="https://wa.me/${DATA.whatsapp.wa}">${DATA.whatsapp.show}</a></p><p>www.voiceofstartup.bd</p></div>
    <div><h3>${esc(t.c_book)}</h3><p><a href="https://www.voiceofstartup.bd/pr">www.voiceofstartup.bd/pr</a></p><p>facebook.com/voiceofstartupbd</p></div></div>
  ${foot(7)}</section>
</body></html>`;
}

(async () => {
  const browser = await chromium.launch();
  for (const lang of ["en", "bn"]) {
    const tmp = path.join(__dirname, `_tmp-${lang}.html`);
    fs.writeFileSync(tmp, html(lang));
    const page = await browser.newPage();
    await page.goto("file://" + tmp); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(400);
    /* a page that got too full (e.g. many new services) is shrunk to fit; if even that is not enough the build stops, so a broken kit is never published */
    const fit = await page.evaluate(() => {
      const res = [];
      document.querySelectorAll("section.page").forEach((sec, i) => {
        const kids = [...sec.children].filter((c) => !c.classList.contains("foot") && !c.classList.contains("bar-top"));
        const foot = sec.querySelector(".foot"), limit = () => foot.getBoundingClientRect().top - 6;
        const bottom = () => Math.max(...kids.map((c) => c.getBoundingClientRect().bottom));
        let z = 1;
        while (bottom() > limit() && z > 0.74) { z = Math.round((z - 0.02) * 100) / 100; kids.forEach((c) => { c.style.zoom = z; }); }
        res.push({ page: i + 1, zoom: z, ok: bottom() <= limit() });
      });
      return res;
    });
    fit.filter((f) => f.zoom < 1).forEach((f) => console.log(`${lang} page ${f.page}: shrunk to ${Math.round(f.zoom * 100)}% to fit`));
    const bad = fit.filter((f) => !f.ok);
    if (bad.length) throw new Error(`${lang}: page ${bad.map((f) => f.page).join(", ")} does not fit even when shrunk — not publishing a broken kit`);
    const out = path.join(process.env.KIT_OUT || ROOT, `media-kit-${lang}.pdf`);
    await page.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
    await page.close(); fs.unlinkSync(tmp);
    console.log("wrote", out, (fs.statSync(out).size / 1024).toFixed(0) + " KB");
  }
  await browser.close();
})();
