/* Voice of Startup Bangladesh — /competition : National Startup Competition.
   Public pages: batches, apply form (built from the admin's form builder), public voting, leaderboard, "My competition", certificate check.
   The screen only collects and shows. Every rule (who can apply, who can vote, how many votes, scoring, certificate numbers) is enforced by the
   database functions comp_* (update-55). Open to everyone to LOOK; applying, voting and "My competition" need a free account. */
(function () {
  "use strict";
  const AC = window.VOSB_AC;
  if (!AC || !document.body || document.body.dataset.page !== "competition") return;
  const { U, A, T, esc, nd, resizeImg, CFG, $, $$, friendly, sb, rpc, toast, whenReady, dialog, logoBox, PL } = AC;
  const root = $("#app");
  if (!root) return;
  const BN = () => U().lang === "bn";
  const num = (n) => (BN() ? nd(String(n)) : String(n));
  const pl = (s) => (BN() && PL && PL[s]) || s;
  const ORIGIN = (window.VOSB && window.VOSB.site && window.VOSB.site.origin) || "https://www.voiceofstartup.bd";

  /* ---------- wording ---------- */
  const STG = {
    draft: ["draft", "ড্রাফট", "Draft"], announced: ["wait", "শীঘ্রই আসছে", "Coming soon"], applying: ["ok", "আবেদন চলছে", "Applications open"],
    reviewing: ["wait", "প্রাথমিক বাছাই চলছে", "Preliminary selection"], voting: ["ok", "ফাইনাল · ভোট চলছে", "Final · Voting open"], pitching: ["warn", "ফাইনাল · পিচ রাউন্ড", "Final · Pitch round"],
    results: ["ok", "ফলাফল প্রকাশিত", "Results out"], closed: ["draft", "শেষ হয়েছে", "Closed"],
  };
  const RANK = { draft: 0, announced: 1, applying: 2, reviewing: 3, voting: 4, pitching: 5, results: 6, closed: 7 };
  const STEPS = [["applying", "📝", "আবেদন", "Apply"], ["reviewing", "🔎", "প্রাথমিক বাছাই", "Preliminary"], ["voting", "🗳️", "ফাইনাল ভোট", "Final vote"], ["pitching", "🎤", "ফাইনাল পিচ", "Final pitch"], ["results", "🏆", "ফলাফল", "Results"]];
  const PRE = { pending: ["wait", "প্রাথমিক বাছাই বাকি", "Preliminary pending"], selected: ["ok", "ফাইনালে নির্বাচিত ⭐", "Selected for final ⭐"], not_selected: ["draft", "এবার নির্বাচিত হননি", "Not selected this time"] };
  const SEASON = { spring: ["🌱", "স্প্রিং", "Spring", "জানুয়ারি–এপ্রিল", "Jan–Apr"], summer: ["☀️", "সামার", "Summer", "মে–আগস্ট", "May–Aug"], fall: ["🍂", "ফল", "Fall", "সেপ্টেম্বর–ডিসেম্বর", "Sep–Dec"] };
  const PRIZE = { direct_funding: ["💰", "সরাসরি ফান্ডিং", "Direct funding"], seed_funding: ["🌱", "সিড ফান্ডিং", "Seed funding"], media: ["📣", "মিডিয়া কভারেজ", "Media coverage"], mixed: ["🎁", "ফান্ডিং + মিডিয়া", "Funding + media"], other: ["🤝", "অন্যান্য সহায়তা", "Other support"] };
  const AST = {
    draft: ["draft", "ড্রাফট", "Draft"], submitted: ["wait", "জমা হয়েছে", "Submitted"], under_review: ["wait", "রিভিউ চলছে", "Under review"], changes_requested: ["warn", "পরিবর্তন দরকার", "Changes needed"],
    approved: ["ok", "অনুমোদিত ✓", "Approved ✓"], waitlist: ["warn", "অপেক্ষমাণ তালিকা", "Waiting list"], rejected: ["bad", "অনুমোদন হয়নি", "Not approved"], withdrawn: ["draft", "প্রত্যাহার", "Withdrawn"],
  };
  const PAYS = { none: ["draft", "পেমেন্ট বাকি", "Payment due"], pending: ["wait", "পেমেন্ট যাচাই চলছে", "Payment checking"], verified: ["ok", "পেমেন্ট সম্পন্ন ✓", "Paid ✓"], rejected: ["bad", "পেমেন্ট গৃহীত হয়নি", "Payment not accepted"], waived: ["ok", "ফি মওকুফ ✓", "Fee waived ✓"] };
  const SECT = { startup: ["🚀", "আপনার স্টার্টআপ", "Your startup"], founder: ["👤", "প্রতিষ্ঠাতা ও যোগাযোগ", "Founder & contact"], traction: ["📈", "ব্যবসা ও অগ্রগতি", "Business & progress"], extra: ["✨", "আরও কিছু", "A little more"] };
  const PERKS = [
    ["media", "📣", "মিডিয়া কভারেজ", "Media Coverage", "আর্টিকেল, গ্রাফিক পোস্ট ও ভিডিওর মাধ্যমে ৩০ হাজার+ নতুন মানুষ আপনার স্টার্টআপকে চিনবে।", "30K+ new people get to know your startup through articles, graphic posts and video."],
    ["soft_launch", "🚀", "প্রোডাক্ট সফট লঞ্চ", "Product Soft Launch", "আসল দর্শকদের সামনে আপনার প্রোডাক্টের সফট লঞ্চে আমরা সাহায্য করব।", "We help you launch your product softly to a real audience."],
    ["certificate", "🎓", "বিজয়ী সনদ", "Winner Certificate", "অনন্য নম্বরসহ যাচাইযোগ্য সনদ — যে কেউ অনলাইনে মিলিয়ে দেখতে পারবে।", "A verified certificate with a unique number anyone can check online."],
    ["listing", "🏢", "ফান্ডিংয়ের জন্য কোম্পানি লিস্টিং", "Company Listing for Funding", "বিনিয়োগকারীরা যেখানে খোঁজেন, সেই VOSB কোম্পানি ডিরেক্টরিতে আপনার স্টার্টআপ।", "Your startup in the VOSB company directory, where investors look."],
    ["prize", "🏆", "পুরস্কার ও সহায়তা", "Prizes & Support", "ব্যাচে থাকলে ফান্ড বা অন্যান্য সহায়তা।", "Fund or other support, where the batch offers it."],
  ];
  const HOW = [
    ["📝", "আবেদন করুন", "Apply", "ফর্মে আপনার স্টার্টআপের তথ্য দিন। ব্যাচ অনুযায়ী ফ্রি বা পেইড হতে পারে।", "Fill the form about your startup. A batch can be free or paid."],
    ["✅", "অনুমোদন", "Get approved", "VOSB টিম তথ্য যাচাই করে আবেদন অনুমোদন করে।", "The VOSB team checks the details and approves your application."],
    ["🔎", "রাউন্ড ১ · প্রাথমিক বাছাই", "Round 1 · Preliminary selection", "অনুমোদিত স্টার্টআপগুলো থেকে VOSB টিম ফাইনালের জন্য সেরাদের বেছে নেয়। যারা বাছাইয়ে আসেননি, তাদের জন্য শুভকামনা — পরের ব্যাচে আবার চেষ্টা করুন।", "From all approved startups, the VOSB team picks the best for the final. If you are not selected, better luck next time — try the next batch."],
    ["🗳️", "রাউন্ড ২ · ফাইনাল ভোট", "Round 2 · Final: public vote", "ফাইনালে নির্বাচিত স্টার্টআপগুলো প্রকাশ হয়। এক ক্লিকে সবাই ভোট দিতে পারে।", "The selected finalists go public. Anyone can vote in one click."],
    ["🎤", "রাউন্ড ২ · পিচ ও নম্বর", "Round 2 · Final: pitch & marks", "শার্ক ট্যাংকের মতো পিচ — বিচারকরা ১০০-এর মধ্যে নম্বর দেন।", "A Shark-Tank style pitch — judges give marks out of 100."],
    ["🏆", "বিজয়ী ও সনদ", "Winners & certificates", "বিজয়ীরা পায় বিশেষ সুবিধা; অনুমোদিত সবাই পায় যাচাইযোগ্য সনদ।", "Winners get special perks; every approved startup gets a verifiable certificate."],
  ];
  const FAQ = [
    ["কারা আবেদন করতে পারবেন?", "Who can apply?", "বাংলাদেশের যে কেউ — শিক্ষার্থী, চাকরিজীবী, প্রতিষ্ঠাতা বা ব্যবসায়ী। আপনার ব্যবসা আইডিয়া, চলমান বা স্কেলিং — যেকোনো পর্যায়ে হতে পারে।", "Anyone in Bangladesh — students, job holders, founders and business owners. Your business can be at idea, running or scaling stage."],
    ["আবেদনের ফি কত?", "How much does it cost?", "প্রতিটি ব্যাচের ঘোষণায় লেখা থাকে — কোনো ব্যাচ ফ্রি, কোনোটিতে সামান্য এন্ট্রি ফি থাকে। পেমেন্ট বিকাশ/নগদ ইত্যাদিতে, TrxID দিয়ে যাচাই হয়।", "It is written in each batch announcement — some batches are free, some have a small entry fee. You pay by bKash / Nagad etc. and enter the TrxID."],
    ["ভোট কীভাবে কাজ করে?", "How does voting work?", "ফাইনালে নির্বাচিত স্টার্টআপগুলোতে ভোট দেওয়া যায়। বিনামূল্যে অ্যাকাউন্ট খুলে ইমেইল নিশ্চিত করুন। প্রতিটি স্টার্টআপে একবার ভোট দেওয়া যায় এবং প্রতি ব্যাচে সীমিত সংখ্যক ভোট থাকে। নিজের স্টার্টআপে ভোট দেওয়া যায় না। ভুয়া ভোট বাতিল হয়।", "You vote for the startups selected for the final. Make a free account and confirm your email. You can vote once per startup and each batch has a limited number of votes. You cannot vote for your own startup. Fake votes are removed."],
    ["কীভাবে ফাইনালে যাওয়া যায়?", "How do I get into the final?", "প্রথমে আবেদন অনুমোদন হয়। এরপর রাউন্ড ১ — প্রাথমিক বাছাই: VOSB টিম অনুমোদিত স্টার্টআপ থেকে ফাইনালের জন্য সেরাদের বেছে নেয়। শুধু নির্বাচিতরাই ফাইনালে ভোট, পিচ ও নম্বরের প্রতিযোগিতায় থাকে। নির্বাচিত না হলে পরের ব্যাচে আবার আবেদন করতে পারবেন।", "First your application is approved. Then comes Round 1 — preliminary selection: the VOSB team picks the best approved startups for the final. Only selected startups compete in the final with votes, pitch and marks. If you are not selected, you can apply again in the next batch."],
    ["বিজয়ী কীভাবে ঠিক হয়?", "How are winners chosen?", "ফাইনালে নির্বাচিতদের মধ্যে — বিচারকদের নম্বর (১০০-এর মধ্যে) এবং জনগণের ভোট — দুটো মিলিয়ে চূড়ান্ত স্কোর। অনুপাত প্রতিটি ব্যাচ পেজে দেখানো থাকে। সব নম্বর ও আপডেটের সময় সবাই দেখতে পারে।", "Among the finalists, judges' marks (out of 100) plus public votes make the final score. The split is shown on each batch page. Everyone can see all marks and when they were updated."],
    ["সনদ কীভাবে পাব ও কেউ জাল করলে?", "How do I get my certificate? What if someone fakes one?", "ফলাফল ঘোষণার সময় অনুমোদিত প্রতিটি স্টার্টআপের প্রতিষ্ঠাতা ও টিম সদস্যের জন্য (প্রাথমিক বাছাইয়ে নির্বাচিত না হলেও) সনদ আপনা-আপনি তৈরি হয় (“আমার প্রতিযোগিতা” পেজে)। প্রতিটি সনদে অনন্য নম্বর ও QR কোড আছে; এই পেজের “সনদ যাচাই” অংশে যে কেউ তা মিলিয়ে দেখতে পারে।", "When results are announced, a certificate is created automatically for every founder and listed team member of each approved startup — even if not selected for the final (in “My competition”). Each one has a unique number and QR code; anyone can check it in “Verify a certificate” on this page."],
    ["আমার আইডিয়া কি কপি হওয়া থেকে সুরক্ষিত?", "Is my idea protected from being copied?", "আবেদন জমা দিলে আপনার জমা দেওয়া তথ্যের তারিখযুক্ত রেকর্ড VOSB রাখে — কবে কী জমা দিয়েছেন তার প্রমাণ হিসেবে কাজে লাগে। আপনার গোপন তথ্য (আয়-ব্যয়, কাগজপত্র, পিচ) শুধু VOSB টিম ও নির্ধারিত বিচারকরা দেখেন; তারা তা গোপন রাখেন, অন্য কারও কাছে দেন না এবং নিজেদের ব্যবসায় ব্যবহার করেন না। কিন্তু VOSB পেটেন্ট অফিস নয়: পাবলিক পেজে যা প্রকাশ করবেন তা সবাই দেখতে পাবে, আর কেউ কপি করলে তা আটকানোর আইনি অধিকার পেতে DPDT (পেটেন্ট, ডিজাইন, ট্রেডমার্ক) বা কপিরাইট অফিসে নিবন্ধন করতে হয়। তাই পাবলিক ঘরে গোপন কারিগরি বিবরণ লিখবেন না।", "When you apply, VOSB keeps a dated record of what you submitted — useful as evidence of what you shared and when. Your confidential details (financials, documents, pitch) are seen only by the VOSB team and assigned judges, who keep them confidential, do not pass them on and do not use them in their own business. But VOSB is not a patent office: anything on your public page is visible to everyone, and to get a legal right to stop copying you must register with DPDT (patents, designs, trademarks) or the Copyright Office. So don’t put secret technical details in public fields."],
    ["আমি কি একাধিক ব্যাচে অংশ নিতে পারি?", "Can I join more than one batch?", "হ্যাঁ। প্রতি ব্যাচে সর্বোচ্চ ৩টি স্টার্টআপ জমা দেওয়া যায়।", "Yes. You can send up to 3 startups to one batch."],
  ];

  /* ---------- small helpers ---------- */
  const pill = (a) => `<span class="ac-pill ${a[0]}">${esc(T(a[1], a[2]))}</span>`;
  const tx = (o, k) => (o ? T(o[k + "_bn"] || o[k + "_en"] || "", o[k + "_en"] || o[k + "_bn"] || "") : "");
  const fmtD = (iso, o) => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return ""; const s = d.toLocaleDateString(BN() ? "bn-BD" : "en-GB", Object.assign({ timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" }, o || {})); return BN() ? nd(s) : s; };
  const fmtDT = (iso) => { if (!iso) return ""; const d = new Date(iso); if (isNaN(d)) return ""; const s = d.toLocaleString(BN() ? "bn-BD" : "en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }); return BN() ? nd(s) : s; };
  const dr = (a, b) => (a && b ? fmtD(a) + " – " + fmtD(b) : a ? fmtD(a) : "—");
  const dday = (s) => (s ? s + "T12:00:00+06:00" : null);   // plain dates → noon Dhaka (no time-zone drift)
  const money = (n) => "৳" + num(Number(n || 0).toLocaleString("en-IN"));
  const rr = (n) => String(Math.round(Number(n) * 10) / 10);
  const paras = (s) => String(s || "").split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const lines = (s) => String(s || "").split(/\n+/).filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join("");
  const err = (e) => {
    const m = String((e && e.message) || e || "");
    const map = [[/own startup/i, "নিজের স্টার্টআপে ভোট দেওয়া যায় না।", "You cannot vote for your own startup."], [/used all .* votes/i, "এই ব্যাচের সব ভোট আপনি ব্যবহার করেছেন। আরেকটিতে দিতে চাইলে একটি ভোট তুলে নিন।", "You have used all your votes in this batch. Remove one to vote again."],
      [/Voting is not open/i, "এখন ভোট চলছে না।", "Voting is not open right now."], [/confirm your email/i, "আগে আপনার ইমেইল নিশ্চিত করুন (ইনবক্স দেখুন)।", "Please confirm your email address first (check your inbox)."],
      [/Too many/i, "অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন।", "Too many tries — please wait a little and try again."], [/removed by the VOSB team/i, "এই ভোটটি VOSB টিম বাতিল করেছে।", "This vote was removed by the VOSB team."],
      [/not open for this batch|are closed|not open/i, "এই ব্যাচে এখন আবেদন নেওয়া হচ্ছে না।", "This batch is not taking applications right now."], [/up to 3 startups/i, "প্রতি ব্যাচে সর্বোচ্চ ৩টি স্টার্টআপ জমা দেওয়া যায়।", "You can send up to 3 startups to one batch."],
      [/already in this batch/i, "এই নামে একটি স্টার্টআপ এই ব্যাচে আগেই আছে।", "A startup with this name is already in this batch."], [/Transaction ID has already/i, "এই TrxID আগেই ব্যবহার হয়েছে।", "This Transaction ID has already been used."],
      [/Transaction ID exactly/i, "পেমেন্ট SMS-এ দেওয়া TrxID হুবহু লিখুন (অক্ষর ও সংখ্যা)।", "Enter the Transaction ID exactly as in your payment SMS."], [/mobile number you sent/i, "যে নম্বর থেকে টাকা পাঠিয়েছেন সেটি লিখুন (01XXXXXXXXX)।", "Enter the mobile number you sent money from (01XXXXXXXXX)."],
      [/payment method that is available/i, "চালু আছে এমন একটি পেমেন্ট মাধ্যম বেছে নিন।", "Choose a payment method that is available."], [/limit of/i, "এই ব্যাচের আবেদনের সীমা পূর্ণ হয়ে গেছে।", "This batch has reached its application limit."],
      [/coupon_invalid|Coupon: coupon_invalid/i, "এই কুপন কোডটি সঠিক নয়।", "This coupon code is not valid."], [/coupon_not_for_service/i, "এই কুপনটি প্রতিযোগিতার জন্য নয়।", "This coupon cannot be used for the competition."], [/coupon_not_started/i, "এই কুপন এখনো চালু হয়নি।", "This coupon is not active yet."], [/coupon_expired/i, "এই কুপনের মেয়াদ শেষ।", "This coupon has expired."], [/coupon_min_amount/i, "এই কুপনের জন্য ন্যূনতম টাকার শর্ত পূরণ হয়নি।", "The minimum amount for this coupon is not met."], [/coupon_used_up/i, "এই কুপন ব্যবহারের সীমা শেষ।", "This coupon has been used up."], [/coupon_already_used/i, "আপনি এই কুপন আগেই ব্যবহার করেছেন।", "You have already used this coupon."],
      [/can no longer/i, "এই আবেদনটি আর বদলানো যাবে না।", "This application can no longer be changed."], [/Please enter your startup name/i, "স্টার্টআপের নাম লিখুন।", "Please enter your startup name."]];
    for (const [re, bn, en] of map) if (re.test(m)) return T(bn, en);
    const c = m.match(/^Check "([^"]+)": (.+)$/); if (c) return T("“" + c[1] + "” ঠিক করুন: " + c[2], "Check “" + c[1] + "”: " + c[2]);
    return friendly(e);
  };
  const open = (b) => b && b.stage === "applying" && (!b.apply_start || Date.now() >= +new Date(b.apply_start)) && (!b.apply_end || Date.now() <= +new Date(b.apply_end));
  const votingOpen = (b) => b && b.stage === "voting" && (!b.vote_start || Date.now() >= +new Date(b.vote_start)) && (!b.vote_end || Date.now() <= +new Date(b.vote_end));
  const bname = (b) => T(b.name_bn, b.name_en);
  const shareUrl = (id) => ORIGIN + "/competition#/s/" + id;

  /* ---------- state ---------- */
  const st = { batches: null, err: "", stats: {}, crit: {}, tab: null, list: null, myv: {}, detail: null, my: null, myErr: "", info: null, upd: {}, form: null, verify: { code: "", res: null, busy: false }, lastHash: "" };
  const route = () => {
    const h = (location.hash || "").replace(/^#\/?/, "").split("?")[0], p = h.split("/").filter(Boolean);
    if (!p.length) return { v: "home" };
    if (p[0] === "b" && p[1]) return p[2] === "apply" ? { v: "apply", slug: p[1] } : { v: "batch", slug: p[1], tab: p[2] || null };
    if (p[0] === "edit" && p[1]) return { v: "edit", id: p[1] };
    if (p[0] === "s" && p[1]) return { v: "startup", id: p[1] };
    if (p[0] === "my") return { v: "my" };
    if (p[0] === "certs") return { v: "certs" };
    if (p[0] === "verify") return { v: "verify", code: p[1] || "" };
    return { v: "home" };
  };
  const go = (h) => { if (location.hash === h) render(); else { st.fwdAt = Date.now(); location.hash = h; } };
  const batchBySlug = (s) => (st.batches || []).find((b) => b.slug === s);
  const batchById = (id) => (st.batches || []).find((b) => b.id === id);

  /* ---------- data ---------- */
  /* Public reads go straight to the database over plain web requests, with a time limit and retries. They do not wait for the sign-in library
     (and its tab lock), which could leave the page on the grey loading boxes with no end. */
  async function pub(path, body) {
    const S = (window.VOSB || {}).supabase || {};
    let last;
    for (let i = 0; i < 3; i++) {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 7000);
      try {
        const res = await fetch(S.url + "/rest/v1/" + path, { method: body ? "POST" : "GET", signal: ac.signal, headers: Object.assign({ apikey: S.anonKey }, body ? { "content-type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined });
        if (!res.ok) throw new Error("request failed " + res.status);
        return await res.json();
      } catch (e) { last = e; await new Promise((r) => setTimeout(r, 500 * (i + 1))); } finally { clearTimeout(t); }
    }
    throw last;
  }
  const readRpc = (name, args) => (A().isIn() ? rpc(name, args) : pub("rpc/" + name, args || {}));   // signed in: the answer also says what this person voted for
  /* the batch list as last seen on this device: drawn at once, then replaced by the fresh one */
  const CACHE = "vosb-comp-v1";
  function fromCache() {
    try { const c = JSON.parse(localStorage.getItem(CACHE) || "null"); if (c && Array.isArray(c.batches) && c.batches.length && Date.now() - c.t < 24 * 3600 * 1000) { st.batches = c.batches; if (c.info) st.info = c.info; st.stale = true; } } catch (e) {}
  }
  function toCache() { try { localStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), batches: (st.batches || []).filter((b) => b.stage !== "draft"), info: st.info })); } catch (e) {} }
  async function loadBatches() {
    try {
      st.batches = (await pub("comp_batches?select=*&deleted_at=is.null&order=starts_on.asc")) || []; st.err = "";
    } catch (e) { st.err = friendly(e); if (!st.batches) st.batches = null; }
  }
  async function loadInfo() { if (st.info && !st.stale) return; try { st.info = (await pub("rpc/comp_public_info", {})) || {}; } catch (e) { st.info = st.info || {}; } }
  async function loadStats(b) { if (st.stats[b.id] || RANK[b.stage] < 2) return; try { st.stats[b.id] = (await pub("rpc/comp_batch_stats", { p_batch: b.id })) || {}; } catch (e) { st.stats[b.id] = {}; } }
  async function loadCrit(b) { if (st.crit[b.id]) return; try { st.crit[b.id] = (await pub("comp_criteria?select=*&batch_id=eq." + encodeURIComponent(b.id) + "&active=eq.true&order=sort.asc")) || []; } catch (e) { st.crit[b.id] = []; } }
  async function loadMyVotes(b) { if (!A().isIn() || RANK[b.stage] < 4) { st.myv[b.id] = null; return; } try { st.myv[b.id] = await rpc("comp_my_votes", { p_batch: b.id }); } catch (e) { st.myv[b.id] = null; } }
  async function loadList(b, more) {
    const L = st.list;
    if (!L || L.id !== b.id) return;
    L.busy = true; if (!more) { L.items = []; }
    try {
      const r = await readRpc("comp_public_apps", { p_batch: b.id, p_sort: L.sort, p_q: L.q || null, p_limit: 24, p_offset: more ? L.items.length : 0 });
      L.total = r.total || 0; L.visible = r.visible !== false; L.votingOpen = !!r.voting_open;
      L.items = more ? L.items.concat(r.items || []) : r.items || []; L.err = ""; L.t = Date.now();
    } catch (e) { L.err = err(e); }
    L.busy = false;
    if (route().v === "batch") render(true);
  }
  async function loadMy() {
    if (!A().isIn()) { st.my = null; return; }
    try { st.my = await rpc("comp_my_applications"); st.myErr = ""; } catch (e) { st.myErr = err(e); if (!st.my) st.my = []; }
  }

  /* ---------- small pieces ---------- */
  function feeTxt(b) { return Number(b.entry_fee) > 0 ? money(b.entry_fee) : T("ফ্রি", "Free"); }
  function prizeBadge(b) { const p = PRIZE[b.prize_kind] || PRIZE.other; return `${p[0]} ${esc(T(p[1], p[2]))}`; }
  function stepper(b) {
    const cur = RANK[b.stage];
    const dates = { applying: dr(b.apply_start, b.apply_end), reviewing: b.apply_end ? T("থেকে ", "from ") + fmtD(b.apply_end) : "", voting: dr(b.vote_start, b.vote_end), pitching: dr(dday(b.pitch_start), dday(b.pitch_end)), results: b.result_on ? fmtD(dday(b.result_on)) : "" };
    return `<ol class="cp-steps" aria-label="${T("প্রতিযোগিতার ধাপ", "Competition steps")}">${STEPS.map((s) => { const r = RANK[s[0]], cls = cur > r || b.stage === "closed" ? "done" : cur === r ? "now" : ""; return `<li class="${cls}"><span class="cp-sd" aria-hidden="true">${cls === "done" ? "✓" : s[1]}</span><b>${esc(T(s[2], s[3]))}</b><small>${esc(dates[s[0]] || "")}</small></li>`; }).join("")}</ol>`;
  }
  function batchCard(b) {
    const s = SEASON[b.season] || SEASON.spring, stage = STG[b.stage] || STG.draft, stat = st.stats[b.id] || {};
    const a = open(b);
    return `<article class="cp-batch cp-s-${esc(b.season)}">
      <div class="cp-b-top"><span class="cp-season">${b.kind === "extra" ? "⚡ " + T("বিশেষ ব্যাচ", "Special batch") : s[0] + " " + esc(T(s[1], s[2]))}</span>${pill(stage)}</div>
      <h3>${esc(bname(b))}</h3>
      <p class="cp-dates">📅 ${esc(dr(dday(b.starts_on), dday(b.ends_on)))}</p>
      <ul class="cp-facts"><li>🎟️ <b>${esc(feeTxt(b))}</b> ${T("এন্ট্রি", "entry")}</li><li>${prizeBadge(b)}</li><li>🏆 ${T("সেরা", "Top")} ${num(b.winners_count)} ${T("বিজয়ী", "winners")}</li>${stat.applied ? `<li>🚀 ${num(stat.applied)} ${T("আবেদন", "applied")}</li>` : ""}</ul>
      <div class="cp-b-act">${RANK[b.stage] === 4 ? `<a class="btn btn-orange" href="#/b/${esc(b.slug)}/startups">🗳️ ${T("ভোট দিন →", "Vote now →")}</a><a class="btn btn-outline" href="#/b/${esc(b.slug)}">${T("বিস্তারিত", "Details")}</a>` : `<a class="btn ${a ? "btn-orange" : "btn-outline"}" href="#/b/${esc(b.slug)}">${a ? T("আবেদন করুন →", "Apply now →") : RANK[b.stage] >= 5 ? T("দেখুন →", "View →") : T("বিস্তারিত →", "Details →")}</a>`}</div>
    </article>`;
  }
  /* Yearly schedule: names are always English and the cards show no year (the schedule repeats every year). */
  function roadmap() {
    const by = {}; (st.batches || []).filter((b) => RANK[b.stage] >= 1 && b.kind !== "extra").forEach((b) => { by[b.season + b.tier] = b; });   // later batch of the same slot wins; drafts are never shown
    const MO = { springalpha: "Jan–Feb", springbravo: "Mar–Apr", summeralpha: "May–Jun", summerbravo: "Jul–Aug", fallalpha: "Sep–Oct", fallbravo: "Nov–Dec" };
    return `<div class="cp-road" role="list">${["spring", "summer", "fall"].map((se) => { const s = SEASON[se];
      return `<div class="cp-rs cp-s-${se}" role="listitem"><h3>${s[0]} ${esc(s[2])} <small>${esc(s[4])}</small></h3>${["alpha", "bravo"].map((t) => { const b = by[se + t];
        const nm = s[2] + " " + (t === "alpha" ? "Alpha" : "Bravo") + " Batch", mo = MO[se + t];
        return b ? `<a class="cp-rb on" href="#/b/${esc(b.slug)}"><b>${esc(nm)}</b><small>${esc(mo)}</small>${pill(STG[b.stage] || STG.draft)}</a>`
          : `<div class="cp-rb"><b>${esc(nm)}</b><small>${esc(mo)}</small><span class="ac-pill draft">${T("শীঘ্রই ঘোষণা", "To be announced")}</span></div>`; }).join("")}</div>`; }).join("")}</div>`;
  }
  function perksHtml(list) {
    const ps = (list && list.length ? list.map((p) => [p.key, p.icon, p.bn, p.en, p.d_bn, p.d_en]) : PERKS);
    return `<div class="cp-perks">${ps.map((p) => `<div class="cp-perk"><span class="cp-pi" aria-hidden="true">${esc(p[1])}</span><div><h4>${esc(T(p[2], p[3]))}</h4><p>${esc(T(p[4], p[5]))}</p></div></div>`).join("")}</div>
      <p class="cp-fine">${T("🎓 অনুমোদিত সবাই (ফাইনালে না গেলেও, বিজয়ী না হলেও) যাচাইযোগ্য অংশগ্রহণ সনদ পাবেন।", "🎓 Every approved startup — even if not in the final or not a winner — gets a verifiable participation certificate.")}</p>`;
  }
  function faqHtml() { return `<div class="cp-faq">${FAQ.map((f) => `<details><summary>${esc(T(f[0], f[1]))}</summary><p>${esc(T(f[2], f[3]))}</p></details>`).join("")}</div>`; }
  function loading() { root.innerHTML = `<div class="ac-skel" aria-hidden="true"></div><div class="ac-skel" aria-hidden="true"></div>`; }
  function errCard(msg, act) { root.innerHTML = `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">⚠️</div><p>${esc(msg)}</p><p><button type="button" class="btn btn-orange" data-act="${act || "retry"}">${T("আবার চেষ্টা করুন", "Try again")}</button></p></div>`; }
  function gate(bn, en) {
    root.innerHTML = `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🔐</div><h2>${T("লগইন প্রয়োজন", "Sign in to continue")}</h2><p class="muted">${T(bn, en)} ${T("অ্যাকাউন্ট বিনামূল্যে — এক মিনিটেই হয়ে যায়।", "An account is free and takes a minute.")}</p>
      <p class="ac-acts" style="justify-content:center"><button type="button" class="btn btn-orange" data-act="login">${T("লগইন / সাইন আপ", "Log in / Sign up")}</button><a class="btn btn-outline" href="#/">${T("← প্রতিযোগিতা", "← Competition")}</a></p></div>`;
  }

  /* ---------- HOME ---------- */
  function heroTop() {
    const hero = $("#cp-hero-cta"); if (!hero) return;
    hero.innerHTML = `<a class="btn btn-orange" href="#/" data-go="batches">${T("ব্যাচ দেখুন", "See batches")}</a><a class="btn btn-outline cp-ghost" href="#/my">${T("আমার প্রতিযোগিতা", "My competition")}</a>${hasCerts() ? `<a class="btn btn-outline cp-ghost" href="#/certs">🎓 ${T("আমার সনদ", "My certificate")}</a>` : ""}`;
    ensureMy();
  }
  /* "My certificate" shows only for a signed-in person who really holds a valid certificate; nobody else sees anything there */
  function certList() { const out = []; (st.my || []).forEach((a) => (a.certs || []).forEach((c, i) => out.push({ a, c, i }))); return out; }
  function hasCerts() { return !!(A().isIn() && Array.isArray(st.my) && certList().length); }
  function ensureMy() {
    if (!A().isIn() || st.my != null || st.myBusy) return;
    st.myBusy = true;
    loadMy().then(() => { st.myBusy = false; if (hasCerts()) heroTop(); }, () => { st.myBusy = false; });
  }
  function heroSide() {
    const el = $("#cp-hero-side"); if (!el) return;
    const fact = (n, bn, en) => `<div><b>${esc(n)}</b><small>${esc(T(bn, en))}</small></div>`;
    const side = `<div class="cp-nat" role="note">
      <span class="cp-nat-badge">🇧🇩 ${T("জাতীয় পর্যায়", "National level")}</span>
      <h2>${T("বাংলাদেশের সবচেয়ে বড় জাতীয় স্টার্টআপ প্ল্যাটফর্ম", "Bangladesh's biggest national startup platform")}</h2>
      <p>${T("এটি কোনো স্থানীয় বা ক্যাম্পাস প্রতিযোগিতা নয়। সারা দেশের স্টার্টআপ এক মঞ্চে — একটিই জাতীয় প্ল্যাটফর্ম।", "This is not a local or campus contest. Startups from all over the country on one stage — one national platform.")}</p>
      <div class="cp-nat-facts">${fact(num(6), "ব্যাচ প্রতি বছর", "batches a year")}${fact(num(64), "জেলা থেকে আবেদন", "districts can apply")}${fact(num(2), "রাউন্ড", "rounds")}${fact(num(30) + "K+", "মানুষের কাছে পৌঁছানো", "people reached")}</div>
      <ol class="cp-nat-track" aria-label="${T("দুই রাউন্ড", "Two rounds")}"><li><span>1</span><b>${T("প্রাথমিক বাছাই", "Preliminary selection")}</b></li><li><span>2</span><b>${T("ফাইনাল", "The final")}</b><small>${T("ভোট + পিচ", "votes + pitch")}</small></li><li><span>🏆</span><b>${T("বিজয়ী", "Winners")}</b></li></ol></div>`;
    if (side !== st.sideH || !el.firstChild) { el.innerHTML = side; st.sideH = side; }
  }
  function whyStrip() {
    const items = [["🇧🇩", "একটিই জাতীয় মঞ্চ", "One national stage", "সারা বাংলাদেশের স্টার্টআপের জন্য একটিই বড় প্ল্যাটফর্ম — শুধু একটি শহর বা ক্যাম্পাসের জন্য নয়।", "One big platform for startups across Bangladesh — not just one city or campus."],
      ["🔎", "দুই রাউন্ডে ন্যায্য বাছাই", "Fair, in two rounds", "আগে প্রাথমিক বাছাই, তারপর ফাইনাল। সেরারাই ফাইনালে পৌঁছায়।", "A preliminary selection first, then the final. The strongest reach the final."],
      ["🗳️", "জনগণ + বিচারক", "People + judges", "ফাইনালে জনগণের ভোট ও বিচারকদের নম্বর মিলিয়ে বিজয়ী — সব নম্বর প্রকাশ্যে।", "In the final, winners come from public votes plus judges' marks — all marks are public."],
      ["🎓", "যাচাইযোগ্য সনদ", "Verifiable certificate", "অনন্য নম্বর ও QR কোডসহ সনদ — যে কেউ অনলাইনে মিলিয়ে দেখতে পারে।", "A certificate with a unique number and QR code — anyone can check it online."]];
    return `<div class="cp-why">${items.map((x) => `<div><span aria-hidden="true">${x[0]}</span><h3>${esc(T(x[1], x[2]))}</h3><p>${esc(T(x[3], x[4]))}</p></div>`).join("")}</div>`;
  }
  function ideaNote(compact) {
    const t = T("আপনার আইডিয়া নথিভুক্ত ও গোপন থাকে", "Your idea is on record and kept confidential");
    const b = T("আবেদন জমা দিলে আপনি কী জমা দিয়েছেন ও কবে — তার তারিখযুক্ত রেকর্ড VOSB রাখে। আয়-ব্যয়, কাগজপত্র ও পিচ-সামগ্রী শুধু VOSB টিম ও নির্ধারিত বিচারকরা দেখেন; তারা এগুলো গোপন রাখেন এবং মূল্যায়ন ছাড়া অন্য কাজে বা নিজেদের ব্যবসায় ব্যবহার করেন না। শুধু আপনার প্রকাশযোগ্য প্রোফাইল পাবলিক হয়।", "When you apply, VOSB keeps a dated record of what you submitted and when. Financials, documents and pitch material are seen only by the VOSB team and the assigned judges; they keep them confidential and do not use them for anything but judging, or in their own business. Only your publishable profile becomes public.");
    const f = T("এটি রেকর্ড ও গোপনীয়তার অঙ্গীকার — পেটেন্ট বা আইনি নিবন্ধন নয়। পাবলিক ঘরে গোপন কারিগরি তথ্য লিখবেন না; আইনি সুরক্ষার জন্য DPDT বা কপিরাইট অফিসে নিবন্ধন করুন।", "This is a record and a confidentiality promise — not a patent or legal registration. Don’t put secret technical details in public fields; for legal protection register with DPDT or the Copyright Office.");
    return `<div class="cp-idea${compact ? " cp-idea-sm" : ""}" role="note"><span aria-hidden="true">🛡️</span><div><h3>${esc(t)}</h3><p>${esc(b)}</p><small>${esc(f)}</small></div></div>`;
  }
  function roundsCard() {
    return `<div class="cp-rounds"><div class="cp-round r1"><span class="cp-rn">${T("রাউন্ড ১", "Round 1")}</span><h3>🔎 ${T("প্রাথমিক বাছাই", "Preliminary selection")}</h3><p>${T("আবেদন জমা দেওয়ার পর VOSB টিম অনুমোদিত স্টার্টআপগুলো দেখে ফাইনালের জন্য সেরাদের বেছে নেয়।", "After you apply, the VOSB team looks at all approved startups and picks the best for the final.")}</p><p class="cp-luck">🍀 ${T("নির্বাচিত না হলে? শুভকামনা — পরের ব্যাচে আবার চেষ্টা করুন। আপনার অংশগ্রহণ সনদ তো থাকছেই।", "Not selected? Better luck next time — try the next batch. You still get your participation certificate.")}</p></div>
      <div class="cp-round r2"><span class="cp-rn">${T("রাউন্ড ২", "Round 2")}</span><h3>🏆 ${T("ফাইনাল — বিজয়ীর লড়াই", "The final — the race for the win")}</h3><p>${T("শুধু নির্বাচিত স্টার্টআপগুলো জনগণের ভোট ও বিচারকদের পিচ-নম্বরে প্রতিযোগিতা করে। এখান থেকেই বিজয়ী ঠিক হয়।", "Only the selected startups compete — on public votes and the judges' pitch marks. The winners come from here.")}</p></div></div>`;
  }
  function homeHtml() {
    const bs = (st.batches || []).filter((b) => RANK[b.stage] >= 1);
    const live = bs.filter((b) => ["applying", "voting", "pitching", "reviewing"].includes(b.stage));
    const upcoming = bs.filter((b) => !live.includes(b) && b.stage !== "results" && b.stage !== "closed" || b.stage === "announced");
    const past = bs.filter((b) => b.stage === "results" || b.stage === "closed");
    const group = (title, list) => (list.length ? `<h2 class="cp-h">${title}</h2><div class="cp-bgrid">${list.map(batchCard).join("")}</div>` : "");
    const none = !bs.length;
    return `${whyStrip()}${ideaNote(false)}<span id="cp-batches" class="cp-anchor" tabindex="-1"></span>${none ? `<div class="ac-card cp-soon"><div class="ac-big" aria-hidden="true">🗓️</div><h2>${T("প্রথম ব্যাচ শীঘ্রই ঘোষণা হচ্ছে", "The first batch will be announced soon")}</h2><p class="muted">${T("নিচে বছরের ৬টি ব্যাচের সময়সূচি দেখুন। ঘোষণার সঙ্গে সঙ্গে এখানে আবেদন শুরু হবে।", "See the 6 batches of the year below. Applications open here as soon as a batch is announced.")}</p></div>` : ""}
      ${group(T("🔥 এখন চলছে", "🔥 Happening now"), live)}${group(T("🗓️ আসছে", "🗓️ Coming up"), upcoming.filter((b) => !live.includes(b)))}${group(T("🏆 সম্পন্ন ব্যাচ", "🏆 Past batches"), past)}
      <h2 class="cp-h">${T("📆 বছরের ৬টি ব্যাচ", "📆 Six batches a year")}</h2><p class="cp-sub">${T("স্প্রিং, সামার ও ফল — প্রতি ঋতুতে দুটি ব্যাচ (আলফা ও ব্রাভো)।", "Spring, Summer and Fall — two batches (Alpha and Bravo) in each season.")}</p>${roadmap()}
      <h2 class="cp-h">${T("দুই রাউন্ডে প্রতিযোগিতা", "Two rounds to the win")}</h2>${roundsCard()}
      <h2 class="cp-h">${T("কীভাবে কাজ করে", "How it works")}</h2><ol class="cp-how">${HOW.map((h, i) => `<li><span class="cp-hn" aria-hidden="true">${esc(h[0])}</span><div><h3>${num(i + 1)}. ${esc(T(h[1], h[2]))}</h3><p>${esc(T(h[3], h[4]))}</p></div></li>`).join("")}</ol>
      <h2 class="cp-h">${T("বিজয়ীরা যা পান", "What winners get")}</h2>${perksHtml((bs[0] || {}).perks)}
      <h2 class="cp-h">${T("সাধারণ প্রশ্ন", "Questions")}</h2>${faqHtml()}
      <div class="ac-card cp-verify-teaser"><div><h3>🔎 ${T("সনদ যাচাই করুন", "Verify a certificate")}</h3><p class="muted">${T("কারও সনদ আসল কি না জানতে সনদের নম্বর দিয়ে যাচাই করুন।", "Check if a certificate is real using its number.")}</p></div><a class="btn btn-outline" href="#/verify">${T("যাচাই করুন", "Verify")}</a></div>`;
  }

  /* ---------- BATCH ---------- */
  function batchTabs(b, tab) {
    const r = RANK[b.stage];
    const tabs = [["overview", "📋", "পরিচিতি", "Overview"]];
    if (r >= 4) tabs.push(["startups", "🚀", "ফাইনালিস্ট", "Finalists"]);
    if (r >= 4) tabs.push(["leaderboard", "🏅", "লিডারবোর্ড", "Leaderboard"]);
    tabs.push(["updates", "📣", "আপডেট", "Updates"], ["rules", "📜", "নিয়ম", "Rules"]);
    return `<div class="ac-tabs cp-tabs" role="tablist">${tabs.map((t) => `<button type="button" role="tab" aria-selected="${t[0] === tab}" data-tab="${t[0]}">${t[1]} <span>${esc(T(t[2], t[3]))}</span></button>`).join("")}</div>`;
  }
  function batchHead(b) {
    const stage = STG[b.stage] || STG.draft, a = open(b), s = SEASON[b.season] || SEASON.spring;
    const last = a && b.apply_end ? T("আবেদনের শেষ তারিখ: ", "Last date to apply: ") + fmtD(b.apply_end)
      : b.stage === "announced" && b.apply_start ? T("আবেদন শুরু: ", "Applications open: ") + fmtD(b.apply_start)
      : b.stage === "applying" ? T("আবেদন এখন বন্ধ", "Applications are closed") : "";
    const cta = a ? `<a class="btn btn-orange" href="#/b/${esc(b.slug)}/apply">${T("এখনই আবেদন করুন →", "Apply now →")}</a>` : RANK[b.stage] === 4 ? `<a class="btn btn-orange" href="#/b/${esc(b.slug)}/startups">🗳️ ${T("ভোট দিন →", "Vote now →")}</a>` : "";
    return `<section class="ac-card cp-bhead cp-s-${esc(b.season)}"><div class="cp-bh-top"><a class="cp-back" href="#/">← ${T("সব ব্যাচ", "All batches")}</a>${pill(stage)}</div>
      <div class="cp-bh-grid"><div class="cp-bh-txt"><p class="cp-season">${b.kind === "extra" ? "⚡ " + T("বিশেষ ব্যাচ", "Special batch") + " · " + num(b.year) : s[0] + " " + esc(T(s[1], s[2])) + " · " + num(b.year)}</p><h1>${esc(bname(b))}</h1><p class="cp-bsum">${esc(tx(b, "summary"))}</p></div>
      <div class="cp-bh-cta"><div class="cp-bh-fee"><small>${T("এন্ট্রি ফি", "Entry fee")}</small><b>${esc(feeTxt(b))}</b></div>${cta}${last ? `<p class="cp-bh-last">📅 ${esc(last)}</p>` : ""}</div></div>
      <ul class="cp-facts"><li><span aria-hidden="true">🏆</span><b>${prizeBadge(b).replace(/^\S+\s/, "")}</b><small>${T("পুরস্কারের ধরন", "Prize type")}</small></li><li><span aria-hidden="true">🥇</span><b>${num(b.winners_count)}</b><small>${T("বিজয়ী", "Winners")}</small></li><li><span aria-hidden="true">🗳️</span><b>${num(b.votes_per_user)}</b><small>${T("ভোট প্রতি জনে", "Votes per person")}</small></li></ul>
      ${stepper(b)}</section>`;
  }
  function overviewTab(b) {
    const crit = st.crit[b.id] || [], tot = crit.reduce((s, c) => s + c.max_points, 0);
    const prize = tx(b, "prize");
    return `<div class="cp-two"><div>
      <div class="ac-card"><h3>${T("এই ব্যাচ সম্পর্কে", "About this batch")}</h3><div class="cp-prose">${paras(tx(b, "about"))}</div>${prize ? `<div class="ac-note">🏆 <b>${T("পুরস্কার:", "Prize:")}</b> ${esc(prize)}${b.prize_amount ? ` · ${money(b.prize_amount)}` : ""}</div>` : ""}</div>
      <div class="ac-card"><h3>${T("বিজয়ীরা যা পান", "What winners get")}</h3>${perksHtml(b.perks)}</div></div>
      <div><div class="ac-card"><h3>${T("কীভাবে স্কোর হয়", "How scoring works")}</h3>
        <div class="cp-weights"><div class="cp-w" style="--w:${b.judge_weight}"><b>${num(b.judge_weight)}%</b><small>${T("বিচারকদের নম্বর", "Judges' marks")}</small></div><div class="cp-w v" style="--w:${b.vote_weight}"><b>${num(b.vote_weight)}%</b><small>${T("জনগণের ভোট", "Public votes")}</small></div></div>
        <p class="cp-fine">${T("বিচারকরা ১০০-এর মধ্যে নম্বর দেন। ভোটে সবচেয়ে বেশি ভোট পাওয়া স্টার্টআপ ১০০ পায়, বাকিরা অনুপাতে।", "Judges give marks out of 100. The startup with the most votes gets 100 and the others are scaled to it.")}</p>
        ${crit.length ? `<ul class="cp-crit">${crit.map((c) => `<li><span><b>${esc(T(c.name_bn, c.name_en))}</b><small>${esc(T(c.desc_bn || "", c.desc_en || ""))}</small></span><em>${num(c.max_points)}</em></li>`).join("")}<li class="tot"><span><b>${T("মোট", "Total")}</b></span><em>${num(tot)}</em></li></ul>` : ""}</div>
      <div class="ac-card"><h3>${T("গুরুত্বপূর্ণ তারিখ", "Key dates")}</h3><ul class="cp-dl"><li><span>📝 ${T("আবেদন", "Applications")}</span><b>${esc(dr(b.apply_start, b.apply_end))}</b></li><li><span>🗳️ ${T("ভোট", "Voting")}</span><b>${esc(dr(b.vote_start, b.vote_end))}</b></li><li><span>🎤 ${T("পিচ", "Pitch")}</span><b>${esc(dr(dday(b.pitch_start), dday(b.pitch_end)))}</b></li><li><span>🏆 ${T("ফলাফল", "Results")}</span><b>${esc(b.result_on ? fmtD(dday(b.result_on)) : "—")}</b></li></ul></div></div></div>`;
  }
  function voteBar(b) {
    const mv = st.myv[b.id];
    if (!votingOpen(b)) return "";
    if (!A().isIn()) return `<div class="ac-note cp-votebar">🗳️ ${T("ভোট দিতে বিনামূল্যে লগইন করুন। প্রতি স্টার্টআপে একটি ভোট।", "Sign in (free) to vote. One vote per startup.")} <button type="button" class="btn btn-orange ac-sm" data-act="login">${T("লগইন", "Sign in")}</button></div>`;
    return mv ? `<div class="ac-note cp-votebar">🗳️ ${T("আপনার বাকি ভোট:", "Votes left:")} <b>${num(mv.left)}</b> / ${num(mv.limit)}</div>` : "";
  }
  function stuCard(it, b) {
    const L = st.list, vo = L && L.votingOpen, mine = it.mine;
    const rk = it.rank ? `<span class="cp-rank">${it.result === "winner" ? "🏆" : "⭐"} #${num(it.rank)}${it.award_en ? " · " + esc(T(it.award_bn || it.award_en, it.award_en)) : ""}</span>` : "";
    const btn = vo ? (mine ? `<span class="cp-mine">${T("আপনার স্টার্টআপ", "Your startup")}</span>` : `<button type="button" class="cp-vote ${it.me_voted ? "on" : ""}" data-vote="${esc(it.id)}" aria-pressed="${it.me_voted ? "true" : "false"}">${it.me_voted ? "✓ " + T("ভোট দিয়েছেন", "Voted") : "👍 " + T("ভোট দিন", "Vote")}</button>`) : "";
    return `<article class="cp-stu">
      <a class="cp-stu-h" href="#/s/${esc(it.id)}">${logoBox(it.logo_url, it.startup_name, "cp-logo")}<div><h3>${esc(it.startup_name)}</h3><p class="cp-tag">${esc(it.tagline || "")}</p></div></a>
      ${rk}<p class="cp-idea">${esc(it.idea || "")}</p>
      <div class="cp-chips">${it.industry ? `<span>${esc(indLabel(it.industry))}</span>` : ""}${it.stage ? `<span>${esc(stageLabel(it.stage))}</span>` : ""}${it.district ? `<span>📍 ${esc(pl(it.district))}</span>` : ""}</div>
      <div class="cp-stu-f"><span class="cp-vc" ${it.votes == null ? "hidden" : ""}><b data-vc="${esc(it.id)}">${num(it.votes == null ? 0 : it.votes)}</b> ${T("ভোট", "votes")}</span>${btn}<a class="cp-more" href="#/s/${esc(it.id)}">${T("বিস্তারিত", "Details")} →</a></div></article>`;
  }
  const indLabel = (id) => { const o = (CFG().industries || []).find((x) => x.id === id); return o ? T(o.bn, o.en) : id; };
  const STAGEL = { idea: ["আইডিয়া পর্যায়", "Idea stage"], running: ["চলমান ব্যবসা", "Running business"], scaling: ["স্কেলিং ব্যবসা", "Scaling business"] };
  const stageLabel = (id) => { const o = STAGEL[id]; return o ? T(o[0], o[1]) : id; };
  function startupsTab(b) {
    const L = st.list;
    if (!L || L.id !== b.id) return "";
    const items = L.items || [];
    return `${voteBar(b)}<div class="cp-tools"><input type="search" id="cp-q" class="cp-search" placeholder="${T("স্টার্টআপ খুঁজুন…", "Search startups…")}" value="${esc(L.q || "")}" aria-label="${T("খুঁজুন", "Search")}" maxlength="60">
      <select id="cp-sort" aria-label="${T("সাজান", "Sort")}"><option value="votes" ${L.sort === "votes" ? "selected" : ""}>${T("সবচেয়ে বেশি ভোট", "Most votes")}</option><option value="new" ${L.sort === "new" ? "selected" : ""}>${T("নতুন আগে", "Newest first")}</option><option value="name" ${L.sort === "name" ? "selected" : ""}>${T("নাম (A–Z)", "Name (A–Z)")}</option></select></div>${L.total ? `<p class="cp-fine">${T("এরা প্রাথমিক বাছাইয়ে নির্বাচিত ফাইনালিস্ট।", "These are the finalists selected in the preliminary round.")}</p>` : ""}
      ${L.err ? `<div class="ac-msg err">${esc(L.err)}</div>` : ""}
      ${L.busy && !items.length ? `<div class="ac-skel" aria-hidden="true"></div>` : items.length ? `<div class="cp-sgrid">${items.map((it) => stuCard(it, b)).join("")}</div>` : `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🔍</div><p>${L.q ? T("কিছু পাওয়া যায়নি।", "Nothing found.") : T("ফাইনালিস্টদের তালিকা এখনও প্রকাশ হয়নি।", "The finalists have not been published yet.")}</p></div>`}
      ${items.length < (L.total || 0) ? `<p class="ac-acts" style="justify-content:center"><button type="button" class="btn btn-outline" data-act="more" ${L.busy ? "disabled" : ""}>${L.busy ? T("লোড হচ্ছে…", "Loading…") : T("আরও দেখুন", "Show more")} (${num(items.length)}/${num(L.total)})</button></p>` : ""}`;
  }
  function lbTab(b) {
    const L = st.list;
    if (!L || L.id !== b.id) return "";
    const items = L.items || [], showJ = items.some((x) => x.judge != null);
    return `<div class="ac-card cp-lbnote"><p>${showJ ? T(`চূড়ান্ত স্কোর = বিচারকদের নম্বর × ${num(b.judge_weight)}% + ভোট-স্কোর × ${num(b.vote_weight)}%।`, `Final score = judges' marks × ${b.judge_weight}% + vote score × ${b.vote_weight}%.`) : T("বিচারকদের নম্বর যোগ হলে এখানে চূড়ান্ত র‍্যাঙ্কিং দেখা যাবে। এখন ভোট অনুযায়ী সাজানো।", "The final ranking appears here once judges' marks are added. For now it is sorted by votes.")}</p></div>
      ${L.err ? `<div class="ac-msg err">${esc(L.err)}</div>` : ""}
      ${L.busy && !items.length ? `<div class="ac-skel" aria-hidden="true"></div>` : `<ol class="cp-lb">${items.map((it, i) => `<li class="${it.result === "winner" ? "win" : ""}"><a href="#/s/${esc(it.id)}"><span class="cp-pos">${num(it.rank || i + 1)}</span>${logoBox(it.logo_url, it.startup_name, "cp-logo sm")}<span class="cp-lbn"><b>${esc(it.startup_name)}</b><small>${esc(it.tagline || "")}</small></span>
        <span class="cp-nums">${it.judge != null ? `<span><b>${num(rr(it.judge))}</b><small>${T("নম্বর", "Marks")}</small></span>` : ""}${it.votes != null ? `<span><b>${num(it.votes)}</b><small>${T("ভোট", "Votes")}</small></span>` : ""}${it.final != null ? `<span class="fin"><b>${num(rr(it.final))}</b><small>${T("স্কোর", "Score")}</small></span>` : ""}</span></a></li>`).join("")}</ol>`}
      ${items.length < (L.total || 0) ? `<p class="ac-acts" style="justify-content:center"><button type="button" class="btn btn-outline" data-act="more">${T("আরও দেখুন", "Show more")}</button></p>` : ""}`;
  }
  function updatesTab(b) {
    const u = st.upd[b.id];
    if (!u) return `<div class="ac-skel" aria-hidden="true"></div>`;
    return u.length ? `<ol class="cp-tl">${u.map((e) => `<li><time>${esc(fmtDT(e.created_at))}</time><h4>${esc(T(e.title_bn, e.title_en))}</h4>${e.body_en || e.body_bn ? `<p>${esc(T(e.body_bn || e.body_en, e.body_en || e.body_bn))}</p>` : ""}</li>`).join("")}</ol>` : `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">📣</div><p>${T("এখনও কোনো আপডেট নেই।", "No updates yet.")}</p></div>`;
  }
  function rulesTab(b) { return `<div class="ac-card"><h3>${T("নিয়ম ও শর্ত", "Rules")}</h3><ul class="cp-rules">${lines(tx(b, "rules"))}</ul></div>`; }

  async function batchView(r) {
    const b = batchBySlug(r.slug);
    if (!b) { root.innerHTML = `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🤔</div><p>${T("এই ব্যাচটি পাওয়া যায়নি।", "This batch was not found.")}</p><p><a class="btn btn-orange" href="#/">${T("সব ব্যাচ", "All batches")}</a></p></div>`; return; }
    let tab = r.tab || st.tab;
    const rk = RANK[b.stage];
    const allowed = ["overview", "updates", "rules"].concat(rk >= 4 ? ["startups", "leaderboard"] : []);
    if (!tab || !allowed.includes(tab)) tab = rk === 4 || rk === 5 ? "startups" : rk >= 6 ? "leaderboard" : "overview";
    st.tab = tab;
    if (tab === "startups" || tab === "leaderboard") {
      const want = tab === "leaderboard" ? (b.scores_public && rk >= 5 ? "rank" : "votes") : (st.list && st.list.id === b.id && st.list.tab === "startups" ? st.list.sort : "votes");
      if (!st.list || st.list.id !== b.id || st.list.tab !== tab || (st.list.t && Date.now() - st.list.t > 600000)) { st.list = { id: b.id, tab, sort: want, q: "", items: [], total: 0, busy: true, votingOpen: votingOpen(b) }; loadList(b, false); loadMyVotes(b).then(() => { if (route().v === "batch") render(true); }); }
    }
    if (tab === "updates" && !st.upd[b.id]) { rpc("comp_batch_updates", { p_batch: b.id }).then((d) => { st.upd[b.id] = d || []; if (route().v === "batch") render(true); }).catch(() => { st.upd[b.id] = []; if (route().v === "batch") render(true); }); }
    const body = tab === "overview" ? overviewTab(b) : tab === "startups" ? startupsTab(b) : tab === "leaderboard" ? lbTab(b) : tab === "updates" ? updatesTab(b) : rulesTab(b);
    root.innerHTML = `${batchHead(b)}${batchTabs(b, tab)}<div class="cp-tabbody">${body}</div>`;
  }

  /* ---------- STARTUP DETAIL ---------- */
  function scoreCard(scores, judge, upd, final) {
    if (!scores || !scores.length) return "";
    return `<div class="ac-card cp-score"><h3>🎯 ${T("বিচারকদের নম্বর", "Judges' marks")}</h3>
      <ul class="cp-bars">${scores.map((s) => `<li><div class="cp-bl"><span>${esc(T(s.name_bn, s.name_en))}</span><b>${s.points == null ? "—" : num(rr(s.points))} / ${num(s.max)}</b></div><div class="cp-bar"><i style="width:${s.points == null ? 0 : Math.min(100, (s.points / s.max) * 100)}%"></i></div>${s.updated_at ? `<small>${T("আপডেট:", "Updated:")} ${esc(fmtDT(s.updated_at))}</small>` : ""}${s.note ? `<small class="cp-nt">💬 ${esc(s.note)}</small>` : ""}</li>`).join("")}</ul>
      <div class="cp-total"><span>${T("মোট (১০০-এর মধ্যে)", "Total (out of 100)")}</span><b>${judge == null ? "—" : num(rr(judge))}</b></div>${final != null ? `<div class="cp-total f"><span>${T("চূড়ান্ত স্কোর (ভোটসহ)", "Final score (with votes)")}</span><b>${num(rr(final))}</b></div>` : ""}
      ${upd ? `<p class="cp-fine">🕒 ${T("সর্বশেষ আপডেট:", "Last updated:")} ${esc(fmtDT(upd))}</p>` : ""}</div>`;
  }
  function answerVal(a) {
    const v = a.value; if (v == null) return "";
    if (a.type === "select" || a.type === "radio") { const o = (a.options || []).find((x) => x.id === v); return o ? T(o.bn, o.en) : v; }
    if (a.type === "multiselect") return (v || []).map((x) => { const o = (a.options || []).find((y) => y.id === x); return o ? T(o.bn, o.en) : x; }).join(", ");
    if (a.type === "checkbox") return v ? "✓" : "—";
    return String(v);
  }
  async function startupView(r) {
    if (!st.detail || st.detail.id !== r.id) { st.detail = { id: r.id, d: undefined }; loading();
      try { st.detail.d = await readRpc("comp_public_app", { p_id: r.id }); } catch (e) { st.detail.err = err(e); st.detail.d = null; }
      if (route().v !== "startup" || route().id !== r.id) return; }
    const d = st.detail.d;
    if (!d) { root.innerHTML = `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🤔</div><p>${esc(st.detail.err || T("এই স্টার্টআপটি পাওয়া যায়নি বা এখনও প্রকাশ হয়নি।", "This startup was not found or is not published yet."))}</p><p><a class="btn btn-orange" href="#/">${T("প্রতিযোগিতা", "Competition")}</a></p></div>`; return; }
    const b = batchById(d.batch_id), vo = votingOpen(b), mv = st.myv[d.batch_id];
    if (b && st.myv[d.batch_id] === undefined && A().isIn()) loadMyVotes(b).then(() => { if (route().v === "startup") render(true); });
    const rank = d.rank ? `<p class="cp-rank big">${d.result === "winner" ? "🏆" : "⭐"} #${num(d.rank)} ${d.award_en ? "· " + esc(T(d.award_bn || d.award_en, d.award_en)) : ""}</p>` : "";
    const team = (d.team || []).filter((t) => t.name);
    const links = [d.website_url ? `<a class="btn btn-outline ac-sm" href="${esc(U().safeHref(d.website_url))}" target="_blank" rel="noopener nofollow">🌐 ${T("ওয়েবসাইট / পেজ", "Website / page")}</a>` : "", d.video_url ? `<a class="btn btn-outline ac-sm" href="${esc(U().safeHref(d.video_url))}" target="_blank" rel="noopener nofollow">▶ ${T("ভিডিও", "Video")}</a>` : "", d.pitch_link ? `<a class="btn btn-outline ac-sm" href="${esc(U().safeHref(d.pitch_link))}" target="_blank" rel="noopener nofollow">🎤 ${T("পিচ দেখুন", "Watch the pitch")}</a>` : ""].join("");
    const fb = "https://www.facebook.com/sharer/sharer.php?u=" + encodeURIComponent(shareUrl(d.id));
    root.innerHTML = `<p><a class="cp-back" href="#/b/${esc(b ? b.slug : "")}/startups">← ${b ? esc(bname(b)) : T("প্রতিযোগিতা", "Competition")}</a></p>
      <div class="cp-two sd"><div>
        <div class="ac-card cp-sd-h">${logoBox(d.logo_url, d.startup_name, "cp-logo xl")}<div><h1>${esc(d.startup_name)}</h1><p class="cp-tag">${esc(d.tagline || "")}</p>${rank}<div class="cp-chips">${d.industry ? `<span>${esc(indLabel(d.industry))}</span>` : ""}${d.stage ? `<span>${esc(stageLabel(d.stage))}</span>` : ""}${d.district ? `<span>📍 ${esc(pl(d.district))}${d.division ? ", " + esc(pl(d.division)) : ""}</span>` : ""}</div></div></div>
        <div class="ac-card"><h3>💡 ${T("আইডিয়া", "The idea")}</h3><div class="cp-prose">${paras(d.idea)}</div></div>
        ${(d.answers || []).map((a) => `<div class="ac-card"><h3>${esc(T(a.label_bn, a.label_en))}</h3><div class="cp-prose">${paras(answerVal(a))}</div></div>`).join("")}
        ${team.length || d.founder_name ? `<div class="ac-card"><h3>👥 ${T("টিম", "Team")}</h3><ul class="cp-team">${d.founder_name ? `<li><b>${esc(d.founder_name)}</b><small>${T("প্রতিষ্ঠাতা", "Founder")}</small></li>` : ""}${team.map((t) => `<li><b>${esc(t.name)}</b><small>${esc(t.role || "")}</small></li>`).join("")}</ul></div>` : ""}
      </div><div>
        <div class="ac-card cp-vcard"><div class="cp-bigv" ${d.votes == null ? "hidden" : ""}><b data-vc="${esc(d.id)}">${num(d.votes == null ? 0 : d.votes)}</b><small>${T("ভোট", "votes")}</small></div>
          ${vo ? (d.mine ? `<p class="cp-mine">${T("এটি আপনার স্টার্টআপ", "This is your startup")}</p>` : `<button type="button" class="cp-vote lg ${d.me_voted ? "on" : ""}" data-vote="${esc(d.id)}" aria-pressed="${d.me_voted ? "true" : "false"}">${d.me_voted ? "✓ " + T("ভোট দিয়েছেন (তুলে নিন)", "Voted (tap to undo)") : "👍 " + T("ভোট দিন", "Vote for this startup")}</button>${A().isIn() && mv ? `<p class="cp-fine">${T("আপনার বাকি ভোট:", "Votes left:")} <b>${num(mv.left)}</b></p>` : !A().isIn() ? `<p class="cp-fine">${T("ভোট দিতে বিনামূল্যে লগইন করুন।", "Sign in (free) to vote.")}</p>` : ""}`) : `<p class="cp-fine">${T("এখন ভোট চলছে না।", "Voting is not open right now.")}</p>`}
          <div class="ac-btns cp-share"><button type="button" class="btn btn-outline ac-sm" data-copy="${esc(shareUrl(d.id))}">🔗 ${T("লিংক কপি", "Copy link")}</button><a class="btn btn-outline ac-sm" href="${esc(fb)}" target="_blank" rel="noopener">f ${T("শেয়ার", "Share")}</a></div>${links ? `<div class="ac-btns">${links}</div>` : ""}</div>
        ${scoreCard(d.scores, d.judge, d.scores_updated_at, d.final)}
        ${d.pitch_at && !d.scores ? `<div class="ac-card"><h3>🎤 ${T("পিচের সময়", "Pitch time")}</h3><p>${esc(fmtDT(d.pitch_at))}</p></div>` : ""}
      </div></div>`;
  }

  /* ---------- VERIFY ---------- */
  function verifyHtml() {
    const v = st.verify, r = v.res;
    let out = "";
    if (r) {
      if (!r.found) out = `<div class="ac-card cp-vres bad"><div class="ac-big" aria-hidden="true">❌</div><h2>${T("এই নম্বরে কোনো সনদ পাওয়া যায়নি", "No certificate found for this number")}</h2><p class="muted">${T("নম্বরটি আবার দেখে লিখুন। না মিললে সনদটি আসল নাও হতে পারে।", "Check the number and try again. If it still does not match, the certificate may not be genuine.")}</p></div>`;
      else {
        const ok = r.status === "valid", kind = r.kind === "winner" ? T("বিজয়ী সনদ", "Winner certificate") : r.kind === "finalist" ? T("ফাইনালিস্ট সনদ", "Finalist certificate") : T("অংশগ্রহণ সনদ", "Participation certificate");
        out = `<div class="ac-card cp-vres ${ok ? "ok" : "bad"}"><div class="ac-big" aria-hidden="true">${ok ? "✅" : "⚠️"}</div><h2>${ok ? T("সনদটি আসল ও বৈধ", "This certificate is genuine and valid") : r.status === "revoked" ? T("এই সনদ বাতিল করা হয়েছে", "This certificate was cancelled") : T("এই সনদের জায়গায় নতুন সনদ দেওয়া হয়েছে", "This certificate was replaced by a newer one")}</h2>
          <dl class="cp-vdl"><div><dt>${T("সনদ নম্বর", "Certificate number")}</dt><dd><code>${esc(r.code)}</code></dd></div><div><dt>${T("প্রাপক", "Awarded to")}</dt><dd><b>${esc(r.holder_name)}</b> · ${esc(r.holder_role || "")}</dd></div><div><dt>${T("স্টার্টআপ", "Startup")}</dt><dd>${esc(r.startup_name)}</dd></div><div><dt>${T("ব্যাচ", "Batch")}</dt><dd>${esc(T(r.batch_bn, r.batch_en))}</dd></div><div><dt>${T("ধরন", "Type")}</dt><dd>${esc(kind)}${r.award_en ? " · " + esc(T(r.award_bn || r.award_en, r.award_en)) : ""}${r.rank && r.kind === "winner" ? " · #" + num(r.rank) : ""}</dd></div><div><dt>${T("ইস্যুর তারিখ", "Issued on")}</dt><dd>${esc(fmtD(r.issued_at))}</dd></div></dl></div>`;
      }
    }
    return `<div class="ac-card cp-vbox"><h2>🔎 ${T("সনদ যাচাই", "Verify a certificate")}</h2><p class="muted">${T("সনদের নিচে ছাপা নম্বর লিখুন (যেমন VOSB-SPA27-00001-ABC123) অথবা সনদের QR কোড স্ক্যান করুন।", "Type the number printed on the certificate (e.g. VOSB-SPA27-00001-ABC123) or scan its QR code.")}</p>
      <form id="cp-vf" class="cp-vform" novalidate><input id="cp-vin" type="text" inputmode="text" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="40" placeholder="VOSB-XXXXX-00000-XXXXXX" value="${esc(v.code)}" aria-label="${T("সনদ নম্বর", "Certificate number")}"><button class="btn btn-orange" type="submit" ${v.busy ? "disabled" : ""}>${v.busy ? T("যাচাই হচ্ছে…", "Checking…") : T("যাচাই করুন", "Verify")}</button></form></div>${out}`;
  }
  async function doVerify(code) {
    const v = st.verify; v.code = String(code || "").toUpperCase().replace(/\s+/g, ""); v.busy = true; v.res = null; render(true);
    try { v.res = await rpc("comp_verify_certificate", { p_code: v.code }); } catch (e) { v.res = null; toast(err(e), "err"); }
    v.busy = false; render(true);
  }

  /* ---------- APPLY / EDIT FORM ---------- */
  const draftKey = (id) => "vosb-comp-draft-" + id;
  async function openForm(r) {
    const key = r.v === "edit" ? "e" + r.id : "n" + r.slug;
    if (st.form && st.form.key === key) return render(true);
    if (!A().isIn()) return gate("আবেদন করতে লগইন করুন।", "Sign in to apply.");
    loading();
    try {
      const c = await sb(); let b, app = null;
      if (r.v === "edit") {
        const q = await c.from("comp_applications").select("*").eq("id", r.id).maybeSingle();
        if (q.error || !q.data) throw new Error("Not allowed"); app = q.data; b = batchById(app.batch_id);
      } else b = batchBySlug(r.slug);
      if (!b) return (root.innerHTML = `<div class="ac-card ac-center"><p>${T("ব্যাচটি পাওয়া যায়নি।", "Batch not found.")}</p><p><a class="btn btn-orange" href="#/">${T("সব ব্যাচ", "All batches")}</a></p></div>`);
      const ff = await c.from("comp_form_fields").select("*").eq("batch_id", b.id).eq("active", true).order("sort");
      if (ff.error) throw ff.error;
      let settings = null; if (Number(b.entry_fee) > 0) { try { settings = await rpc("get_listing_settings"); } catch (e) { settings = null; } }
      const prof = await c.from("profiles").select("full_name,phone").eq("id", A().user().id).maybeSingle();
      const vals = {};
      if (app) { ["startup_name", "tagline", "idea", "stage", "industry", "division", "district", "applicant_type", "founder_name", "phone", "logo_url", "website_url", "video_url"].forEach((k) => { if (app[k] != null) vals[k] = app[k]; }); vals.team_members = app.team_members || []; Object.assign(vals, app.answers || {}); }
      else {
        try { Object.assign(vals, JSON.parse(localStorage.getItem(draftKey(b.id)) || "{}")); } catch (e) {}
        if (!vals.founder_name && prof.data && prof.data.full_name) vals.founder_name = prof.data.full_name;
        if (!vals.phone && prof.data && prof.data.phone) vals.phone = prof.data.phone;
      }
      st.form = { key, b, app, appId: app ? app.id : null, fields: ff.data || [], vals, bad: new Set(), msg: "", busy: false, done: null, settings, pay: { method: "", sender: "", trx: "", coupon: "" }, quote: null };
      const live = Object.keys((settings && settings.methods) || {}).filter((k) => settings.methods[k] && settings.methods[k].enabled); st.form.pay.method = live[0] || "";
    } catch (e) { st.form = null; return errCard(err(e), "retry"); }
    render(); toContent({ v: "apply" });
  }
  const optLbl = (o) => T(o.bn || o.en, o.en || o.bn);
  function fieldHtml(f) {
    const F = st.form, v = F.vals[f.key], k = esc(f.key), lbl = esc(T(f.label_bn, f.label_en)), help = f.help_en || f.help_bn ? `<small class="cp-help">${esc(T(f.help_bn || f.help_en, f.help_en || f.help_bn))}</small>` : "", req = f.required ? ` <span class="cp-req" aria-hidden="true">*</span>` : "";
    const bad = F.bad.has(f.key) ? " cp-bad" : "", mx = f.max_len || (f.type === "textarea" ? 2000 : 200);
    const wrap = (inner, cls) => `<div class="ac-fld cp-f${bad} ${cls || ""}" data-fk="${k}">${inner}${help}</div>`;
    const L = (id) => `<label for="${id}">${lbl}${req}</label>`;
    switch (f.type) {
      case "textarea": return wrap(`${L("f-" + k)}<textarea id="f-${k}" data-f="${k}" rows="4" maxlength="${mx}">${esc(v || "")}</textarea><small class="cp-cnt" data-cnt="${k}">${num((v || "").length)}/${num(mx)}</small>`, "wide");
      case "select": return wrap(`${L("f-" + k)}<select id="f-${k}" data-f="${k}"><option value="">${T("— বেছে নিন —", "— Choose —")}</option>${(f.options || []).map((o) => `<option value="${esc(o.id)}" ${v === o.id ? "selected" : ""}>${esc(optLbl(o))}</option>`).join("")}</select>`);
      case "radio": return wrap(`<span class="cp-lab">${lbl}${req}</span><div class="cp-opts">${(f.options || []).map((o) => `<label class="cp-opt"><input type="radio" name="r-${k}" data-f="${k}" value="${esc(o.id)}" ${v === o.id ? "checked" : ""}> ${esc(optLbl(o))}</label>`).join("")}</div>`, "wide");
      case "multiselect": return wrap(`<span class="cp-lab">${lbl}${req}</span><div class="cp-opts">${(f.options || []).map((o) => `<label class="cp-opt"><input type="checkbox" data-mf="${k}" value="${esc(o.id)}" ${(v || []).includes(o.id) ? "checked" : ""}> ${esc(optLbl(o))}</label>`).join("")}</div>`, "wide");
      case "checkbox": return wrap(`<label class="cp-opt cp-agree"><input type="checkbox" data-f="${k}" ${v === true ? "checked" : ""}> <span>${lbl}${req}</span></label>`, "wide");
      case "division": return wrap(`${L("f-" + k)}<select id="f-${k}" data-f="${k}" data-div><option value="">${T("— বিভাগ —", "— Division —")}</option>${Object.keys(CFG().divisions || {}).map((d) => `<option value="${esc(d)}" ${v === d ? "selected" : ""}>${esc(pl(d))}</option>`).join("")}</select>`);
      case "district": return wrap(`${L("f-" + k)}<select id="f-${k}" data-f="${k}" data-dist>${distOpts(F.vals.division, v)}</select>`);
      case "image": return wrap(`<span class="cp-lab">${lbl}${req}</span><div class="cp-img">${v ? `<img src="${esc(U().safeHref(v))}" alt="" referrerpolicy="no-referrer">` : `<span class="cp-imgph" aria-hidden="true">🖼️</span>`}<div><label class="btn btn-outline ac-sm">${v ? T("বদলান", "Change") : T("ছবি আপলোড", "Upload image")}<input type="file" accept="image/png,image/jpeg,image/webp" data-up="${k}" hidden></label>${v ? ` <button type="button" class="btn btn-outline ac-sm" data-rmimg="${k}">${T("সরান", "Remove")}</button>` : ""}</div></div>`, "wide");
      case "team": { const rows = Array.isArray(v) ? v : []; return wrap(`<span class="cp-lab">${lbl}${req}</span><div class="cp-team-ed">${rows.map((t, i) => `<div class="cp-trow"><input type="text" data-t="${i}.name" value="${esc(t.name || "")}" placeholder="${T("নাম", "Name")}" maxlength="80" aria-label="${T("নাম", "Name")}"><input type="text" data-t="${i}.role" value="${esc(t.role || "")}" placeholder="${T("ভূমিকা (যেমন CTO)", "Role (e.g. CTO)")}" maxlength="60" aria-label="${T("ভূমিকা", "Role")}"><button type="button" class="cp-x" data-trm="${i}" aria-label="${T("সরান", "Remove")}">✕</button></div>`).join("")}${rows.length < 10 ? `<button type="button" class="btn btn-outline ac-sm" data-tadd>＋ ${T("সদস্য যোগ করুন", "Add a member")}</button>` : ""}</div>`, "wide"); }
      default: { const t = f.type === "email" ? "email" : f.type === "url" ? "url" : f.type === "phone" ? "tel" : f.type === "date" ? "date" : "text"; return wrap(`${L("f-" + k)}<input id="f-${k}" data-f="${k}" type="${t}" ${f.type === "number" ? 'inputmode="decimal"' : f.type === "phone" ? 'inputmode="tel" data-phone' : ""} maxlength="${f.type === "url" ? 300 : mx}" value="${esc(v == null ? "" : v)}" autocomplete="off">`, f.type === "text" && f.key === "tagline" ? "wide" : ""); }
    }
  }
  function distOpts(div, cur) {
    const list = ((CFG().divisions || {})[div]) || [];
    return `<option value="">${div ? T("— জেলা —", "— District —") : T("আগে বিভাগ বেছে নিন", "Choose a division first")}</option>${list.map((d) => `<option value="${esc(d)}" ${cur === d ? "selected" : ""}>${esc(pl(d))}</option>`).join("")}`;
  }
  function payHtml(b, F) {
    if (!(Number(b.entry_fee) > 0)) return "";
    const app = F.app, ps = app && app.pay_status;
    const head = (amt, was, sub) => `<div class="pay-head"><div class="pay-brand"><span class="pay-vosb">VOSB</span><span>${T("প্রতিযোগিতার এন্ট্রি ফি", "Competition entry fee")}</span></div><div class="pay-amt">${was ? `<s class="pay-was">${money(was)}</s> ` : ""}${amt > 0 ? money(amt) : T("বিনামূল্যে", "Free")}<small>${sub}</small></div></div>`;
    if (ps === "pending" || ps === "verified" || ps === "waived") return `<div class="ac-card pay-card pay-ok">${head(Number(app.pay_amount != null ? app.pay_amount : b.entry_fee), 0, esc(T(PAYS[ps][1], PAYS[ps][2])))}<div class="pay-state"><div class="pay-tick" aria-hidden="true">✓</div><h3>${pill(PAYS[ps])}</h3></div></div>`;
    const S = F.settings, ms = (S && S.methods) || {}, live = (CFG().payMethods || []).filter((m) => ms[m.id] && ms[m.id].enabled);
    if (live.length && !live.some((m) => m.id === F.pay.method)) F.pay.method = live[0].id;
    const cur = ms[F.pay.method] || {}, m = live.find((x) => x.id === F.pay.method) || {};
    const q = F.quote, cp = q && q.coupon ? q : null, free = !!(cp && Number(cp.amount) <= 0), pay = cp ? Number(cp.amount) : Number(b.entry_fee), off = cp ? Number(cp.discount) || 0 : 0;
    const cbox = `<div class="pay-cpn"><label for="pay-cpn">${T("কুপন কোড আছে?", "Have a coupon code?")}</label><div class="pay-cpn-r"><input id="pay-cpn" data-pay="coupon" maxlength="24" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${T("কোড লিখুন", "Enter code")}" value="${esc(F.pay.coupon)}"${cp ? " readonly" : ""}>
      ${cp ? `<button type="button" class="btn btn-outline ac-sm" data-act="coupon-off">${T("সরান", "Remove")}</button>` : `<button type="button" class="btn btn-outline ac-sm" data-act="coupon"${F.cbusy ? " disabled" : ""}>${F.cbusy ? "…" : "Apply"}</button>`}</div>
      <div class="pay-cpn-m ${cp ? "ok" : q && q.coupon_error ? "err" : ""}" role="status">${cp ? T(`✓ কুপন প্রয়োগ হয়েছে — ছাড় ${money(off)}`, `✓ Coupon applied — you save ${money(off)}`) : q && q.coupon_error ? esc(err("Coupon: " + q.coupon_error)) : ""}</div></div>`;
    const sub = cp && off > 0 ? T(`কুপন ${esc(cp.coupon)} · ছাড় ${money(off)}`, `Coupon ${esc(cp.coupon)} · you save ${money(off)}`) : T("একবারের ফি · আবেদনের সময়", "one-time · paid with your application");
    const body = free ? `<div class="ac-note"><b>${T("কুপনে সম্পূর্ণ ফি মওকুফ!", "This coupon covers the whole fee!")}</b> ${T("কোনো পেমেন্ট লাগবে না — সরাসরি আবেদন জমা দিন।", "No payment is needed — just submit your application.")}</div>`
      : live.length ? `<h3 class="pay-h">${T("পেমেন্ট পদ্ধতি বেছে নিন", "Choose a payment method")}</h3>
        <div class="pay-methods" role="radiogroup" aria-label="${T("পেমেন্ট পদ্ধতি", "Payment method")}">${live.map((x) => `<button type="button" role="radio" aria-checked="${F.pay.method === x.id}" class="pay-m on ${F.pay.method === x.id ? "sel" : ""}" data-pmb="${esc(x.id)}" style="--pc:${esc(x.color)}"><span class="pay-mlogo">${esc(x.name)}</span><span class="pay-mtxt">${T("এখন চালু", "Available now")}</span></button>`).join("")}</div>
        <ol class="pay-how"><li>${T(`আপনার ${esc(m.name)} অ্যাপ খুলে <b>Send Money</b> বেছে নিন।`, `Open your ${esc(m.name)} app and choose <b>Send Money</b>.`)}</li><li>${T("নিচের নম্বরে ঠিক", "Send exactly")} <b>${money(pay)}</b> ${T("পাঠান।", "to the number below.")}</li><li>${T("পেমেন্টের SMS-এর <b>TrxID</b> ও আপনার নম্বর নিচে দিন।", "Enter the <b>TrxID</b> from the SMS and your number below.")}</li></ol>
        ${cur.number ? `<div class="pay-num"><span class="pay-nl">${T("Send Money নম্বর", "Send Money number")}</span><b>${esc(cur.number)}</b><button type="button" class="btn btn-outline ac-sm" data-cpv="${esc(cur.number)}">${T("কপি", "Copy")}</button></div>` : `<div class="ac-note">${T("পেমেন্ট নম্বর দেখতে লগইন করুন।", "Sign in to see the payment number.")}</div>`}
        <div class="pay-num pay-amt"><span class="pay-nl">${T("পাঠানোর পরিমাণ", "Amount to send")}</span><b>${money(pay)}</b><button type="button" class="btn btn-outline ac-sm" data-cpv="${Math.round(pay)}">${T("কপি", "Copy")}</button></div>
        <div class="ac-fld"><label for="pay-snd">${T("যে নম্বর থেকে টাকা পাঠিয়েছেন", "The number you sent money from")}</label><input id="pay-snd" data-pay="sender" inputmode="tel" maxlength="16" autocomplete="tel" placeholder="01XXXXXXXXX" value="${esc(F.pay.sender)}"></div>
        <div class="ac-fld"><label for="pay-trx">${T("ট্রানজেকশন আইডি (TrxID)", "Transaction ID (TrxID)")}</label><input id="pay-trx" data-pay="trx" maxlength="16" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="${T("যেমন: 9AB3C4D5EF", "e.g. 9AB3C4D5EF")}" value="${esc(F.pay.trx)}"></div>
        <p class="pay-note">${T("পেমেন্ট ভেরিফাই হতে কিছু সময় লাগতে পারে। অনুমোদনের খবর নোটিফিকেশনে পাবেন।", "Verifying a payment can take a little while. You will get a notification once it is approved.")}</p>`
      : `<div class="ac-note">${T("এই মুহূর্তে কোনো পেমেন্ট মাধ্যম চালু নেই। আপনি ড্রাফট সেভ করে পরে জমা দিতে পারেন।", "No payment method is available right now. You can save a draft and submit later.")}</div>`;
    return `<div class="ac-card pay-card cp-pay">${head(free ? 0 : pay, off > 0 ? Number(b.entry_fee) : 0, sub)}
      ${ps === "rejected" ? `<div class="ac-note">${T("আগের পেমেন্ট গৃহীত হয়নি", "Your last payment was not accepted")}${app.pay_note ? ": " + esc(app.pay_note) : ""}. ${T("নতুন করে পেমেন্ট করুন।", "Please pay again.")}</div>` : ""}
      ${cbox}${body}</div>`;
  }
  function formHtml() {
    const F = st.form, b = F.b;
    if (F.done) return `<div class="ac-card ac-center cp-done"><div class="ac-big" aria-hidden="true">🎉</div><h2>${T("আবেদন জমা হয়েছে!", "Application received!")}</h2><p class="muted">${T("VOSB টিম আপনার আবেদন রিভিউ করবে; অনুমোদিত হলে প্রাথমিক বাছাইয়ে যাবে, তারপর নির্বাচিতরা ফাইনালে। অনুমোদন, বাছাইয়ের ফল, নম্বর ও সব আপডেট “আমার প্রতিযোগিতা” পেজে এবং নোটিফিকেশনে পাবেন।", "The VOSB team will review it; once approved it goes into the preliminary selection, and the selected startups go on to the final. Approval, the selection result, marks and every update will appear in “My competition” and in your notifications.")}</p>
      <p class="ac-acts" style="justify-content:center"><a class="btn btn-orange" href="#/my">${T("আমার প্রতিযোগিতা", "My competition")}</a><a class="btn btn-outline" href="#/b/${esc(b.slug)}">${T("← ব্যাচ পেজ", "← Batch page")}</a></p></div>`;
    const secs = ["startup", "founder", "traction", "extra"].map((s) => [s, F.fields.filter((f) => f.section === s)]).filter((x) => x[1].length);
    const edit = !!F.app && F.app.status !== "draft", rn = F.app && F.app.review_note && F.app.status === "changes_requested";
    return `<p><a class="cp-back" href="#/b/${esc(b.slug)}">← ${esc(bname(b))}</a></p><div class="ac-card cp-fh"><h1>${edit ? T("আবেদন সংশোধন", "Edit your application") : T("আবেদন ফর্ম", "Application form")}</h1><p class="muted">${esc(bname(b))} · ${esc(feeTxt(b))} · ${T("শেষ তারিখ:", "Last date:")} ${esc(fmtD(b.apply_end))}</p>${rn ? `<div class="ac-note">⚠️ <b>${T("VOSB টিমের নোট:", "Note from the VOSB team:")}</b> ${esc(F.app.review_note)}</div>` : ""}<p class="cp-fine">${T("* চিহ্নিত ঘরগুলো বাধ্যতামূলক। সনদে আপনার নাম যেমন লিখবেন ঠিক তেমন ছাপা হবে।", "Fields marked * are required. Your name is printed on the certificate exactly as you type it.")}</p></div>
      <form id="cp-form" class="cp-form" novalidate>${ideaNote(true)}${secs.map((s) => `<fieldset class="ac-card cp-sec"><legend>${SECT[s[0]][0]} ${esc(T(SECT[s[0]][1], SECT[s[0]][2]))}</legend><div class="ac-grid2">${s[1].map(fieldHtml).join("")}</div></fieldset>`).join("")}${payHtml(b, F)}
      <div class="ac-msg ${F.msgKind || ""}" id="cp-msg" role="alert" aria-live="polite">${esc(F.msg || "")}</div>
      <div class="cp-bar-act"><a class="btn btn-outline" href="#/b/${esc(b.slug)}">${T("বাতিল", "Cancel")}</a><div class="ac-acts">${!F.app || F.app.status === "draft" ? `<button type="button" class="btn btn-outline" data-act="draft" ${F.busy ? "disabled" : ""}>💾 ${T("ড্রাফট সেভ", "Save draft")}</button>` : ""}<button type="button" class="btn btn-orange" data-act="submit" ${F.busy ? "disabled" : ""}>${F.busy ? T("অপেক্ষা করুন…", "Please wait…") : edit ? T("পরিবর্তন জমা দিন", "Submit changes") : T("আবেদন জমা দিন →", "Submit application →")}</button></div></div></form>`;
  }
  const emptyVal = (f, v) => v == null || v === "" || (Array.isArray(v) && !v.length) || (f.type === "checkbox" && v !== true);
  function localMissing() { const F = st.form; return F.fields.filter((f) => f.required && emptyVal(f, F.vals[f.key])); }
  function persistDraft() { const F = st.form; if (!F || F.app) return; try { localStorage.setItem(draftKey(F.b.id), JSON.stringify(F.vals)); } catch (e) {} }
  async function uploadImg(key, file) {
    const F = st.form;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast(T("শুধু PNG, JPG বা WebP ছবি দিন।", "Please choose a PNG, JPG or WebP image."), "err");
    if (file.size > 8 * 1024 * 1024) return toast(T("ছবি ৮ MB-এর কম হতে হবে।", "Image must be under 8 MB."), "err");
    try {
      toast(T("আপলোড হচ্ছে…", "Uploading…"));
      const { blob, ext } = await resizeImg(file, 640), uid = A().user().id, path = `${uid}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`, c = await sb();
      const up = await c.storage.from("comp-media").upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: "31536000" });
      if (up.error) throw up.error;
      F.vals[key] = c.storage.from("comp-media").getPublicUrl(path).data.publicUrl; persistDraft(); render(true);
    } catch (e) { toast(err(e), "err"); }
  }
  async function applyCoupon() {
    const F = st.form; if (!F || F.cbusy) return;
    const code = String(F.pay.coupon || "").trim().toUpperCase();
    if (!code) { F.quote = null; render(true); return; }
    F.cbusy = true; render(true);
    try { const r = await rpc("comp_fee_quote", { p_code: code, p_batch: F.b.id }); F.quote = Object.assign({}, r, { code }); F.pay.coupon = code; }
    catch (e) { F.quote = { coupon: null, coupon_error: String((e && e.message) || e), code }; }
    F.cbusy = false; render(true);
  }
  async function saveForm(submit) {
    const F = st.form; if (F.busy) return;
    F.bad = new Set(); F.msg = ""; F.msgKind = "";
    if (!String(F.vals.startup_name || "").trim()) { F.bad.add("startup_name"); F.msg = T("আগে স্টার্টআপের নাম লিখুন।", "Please write your startup name first."); F.msgKind = "err"; render(true); return focusBad(); }
    if (submit) {
      const miss = localMissing();
      if (miss.length) { miss.forEach((f) => F.bad.add(f.key)); F.msg = T("এই ঘরগুলো পূরণ করুন: ", "Please fill: ") + miss.map((f) => T(f.label_bn, f.label_en)).join(", "); F.msgKind = "err"; render(true); return focusBad(); }
      if (Number(F.b.entry_fee) > 0 && F.pay.coupon.trim() && !(F.app && ["pending", "verified", "waived"].includes(F.app.pay_status)) && (!F.quote || F.quote.code !== F.pay.coupon.trim().toUpperCase())) { await applyCoupon(); if (!F.quote || !F.quote.coupon || Number(F.quote.amount) > 0) { F.msg = F.quote && F.quote.coupon ? T("কুপন প্রয়োগ হয়েছে — নতুন অংকটি দেখে আবার জমা দিন।", "Coupon applied — check the new amount, then submit again.") : T("কুপন কোডটি ঠিক করুন বা ঘরটি ফাঁকা রাখুন।", "Fix the coupon code or clear the box."); F.msgKind = F.quote && F.quote.coupon ? "ok" : "err"; render(true); return; } }
      if (Number(F.b.entry_fee) > 0 && !(F.app && ["pending", "verified", "waived"].includes(F.app.pay_status)) && F.settings && !(F.quote && F.quote.coupon && Number(F.quote.amount) <= 0) && Object.values(F.settings.methods || {}).some((m) => m && m.enabled) && (!F.pay.trx || !F.pay.sender)) { F.msg = T("পেমেন্টের নম্বর ও TrxID লিখুন।", "Enter the payment number and TrxID."); F.msgKind = "err"; render(true); return; }
    }
    F.busy = true; render(true);
    try {
      const r = await rpc("comp_save_application", { p_batch: F.b.id, p_app: F.appId, p_data: F.vals, p_submit: !!submit, p_pay: submit && Number(F.b.entry_fee) > 0 ? { method: F.pay.method, sender: F.pay.sender, trx: F.pay.trx, coupon: F.quote && F.quote.coupon ? F.quote.coupon : "" } : null });
      F.appId = r.id; F.busy = false;
      if (r.missing && r.missing.length) { F.fields.filter((f) => r.missing.includes(f.label_en)).forEach((f) => F.bad.add(f.key)); F.msg = T("এই ঘরগুলো পূরণ করুন: ", "Please fill: ") + r.missing.join(", "); F.msgKind = "err"; render(true); return focusBad(); }
      if (submit && r.status === "submitted") { F.done = true; try { localStorage.removeItem(draftKey(F.b.id)); } catch (e) {} st.my = null; render(); toContent({ v: "apply" }); return; }
      F.app = F.app || { status: "draft" }; F.msg = T("ড্রাফট সেভ হয়েছে ✓ — পরে ফিরে এসে শেষ করতে পারবেন।", "Draft saved ✓ — you can come back and finish later."); F.msgKind = "ok"; try { localStorage.removeItem(draftKey(F.b.id)); } catch (e) {}
      if (route().v !== "edit") history.replaceState(null, "", "#/edit/" + r.id), (st.form.key = "e" + r.id);
      render(true);
    } catch (e) { F.busy = false; F.msg = err(e); F.msgKind = "err"; render(true); }
  }
  function focusBad() { const el = $(".cp-bad"); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); const i = el.querySelector("input,select,textarea"); if (i) try { i.focus({ preventScroll: true }); } catch (e) {} } }

  /* ---------- MY COMPETITION ---------- */
  function nextStep(a, b) {
    const rk = RANK[a.batch.stage], s = a.status;
    if (s === "draft") return T("ড্রাফট সেভ আছে — শেষ করে জমা দিন।", "Your draft is saved — finish and submit it.");
    if (s === "submitted" || s === "under_review") return rk <= 2 ? T("আমরা আপনার আবেদন পেয়েছি। আবেদন শেষ হলে রিভিউ শুরু হবে।", "We have your application. Review starts after applications close.") : T("আপনার আবেদন রিভিউ হচ্ছে — শীঘ্রই জানানো হবে।", "Your application is being reviewed — we will tell you soon.");
    if (s === "changes_requested") return T("নিচের নোট দেখে আবেদন ঠিক করে আবার জমা দিন।", "Read the note below, fix your application and submit again.");
    if (s === "waitlist") return T("আপনি অপেক্ষমাণ তালিকায় — জায়গা খালি হলে জানানো হবে।", "You are on the waiting list — we will tell you if a place opens.");
    if (s === "rejected") return T("এই আবেদনটি অনুমোদন করা যায়নি। পরের ব্যাচে আবার চেষ্টা করতে পারেন।", "This application was not approved. You are welcome to try the next batch.");
    if (s === "approved") {
      const pr = a.prelim || "pending";
      if (pr === "not_selected") return rk >= 6 ? T("ধন্যবাদ অংশ নেওয়ার জন্য। এবার ফাইনালে নির্বাচিত হননি — পরের ব্যাচে শুভকামনা! আপনার অংশগ্রহণ সনদ নিচে।", "Thank you for taking part. You were not selected for the final this time — better luck next time! Your participation certificate is below.")
        : T("ধন্যবাদ আবেদনের জন্য। এবার ফাইনালে নির্বাচিত হননি — পরের ব্যাচে শুভকামনা! ফলাফল ঘোষণার পর আপনার অংশগ্রহণ সনদ তৈরি হবে।", "Thank you for applying. You were not selected for the final this time — better luck next time! Your participation certificate is created when results are announced.");
      if (pr === "pending") return rk >= 6 ? T("ধন্যবাদ অংশ নেওয়ার জন্য। আপনার সনদ নিচে প্রস্তুত।", "Thank you for taking part. Your certificate is ready below.")
        : T("✅ আবেদন অনুমোদিত — আপনি প্রাথমিক বাছাইয়ে আছেন। কারা ফাইনালে যাচ্ছে তা শীঘ্রই জানানো হবে।", "✅ Approved — you are in the preliminary round. We will announce who goes to the final soon.");
      if (rk <= 3) return T("🎉 অভিনন্দন! আপনি ফাইনালে নির্বাচিত হয়েছেন! ভোট শুরু হলে আপনার স্টার্টআপ প্রকাশ হবে।", "🎉 Congratulations — you are selected for the final! Your startup goes public when voting starts.");
      if (rk === 4) return T("🗳️ আপনি ফাইনালে — আপনার স্টার্টআপ এখন ভোটের জন্য প্রকাশিত। লিংক শেয়ার করে ভোট চান!", "🗳️ You are in the final — your startup is live for voting. Share your link and ask for votes!");
      if (rk === 5) return a.pitch_at ? T("🎤 পিচের সময়: ", "🎤 Pitch time: ") + fmtDT(a.pitch_at) : T("🎤 ফাইনালের পিচ রাউন্ড চলছে — আপনার সময় ঠিক হলে জানানো হবে।", "🎤 The final pitch round is on — we will tell you your slot.");
      return a.result === "winner" ? T("🏆 অভিনন্দন! আপনি বিজয়ী!", "🏆 Congratulations — you are a winner!") : T("ধন্যবাদ ফাইনালে অংশ নেওয়ার জন্য। আপনার সনদ নিচে প্রস্তুত।", "Thank you for taking part in the final. Your certificate is ready below.");
    }
    return "";
  }
  function myPerks(a) {
    const win = a.result === "winner", ps = a.batch.perks && a.batch.perks.length ? a.batch.perks : PERKS.map((p) => ({ key: p[0], icon: p[1], bn: p[2], en: p[3], d_bn: p[4], d_en: p[5] }));
    const done = {}; (a.perks_done || []).forEach((p) => { done[p.key] = p; });
    return `<div class="cp-myp"><h4>${win ? T("🏆 আপনার বিজয়ী সুবিধা", "🏆 Your winner perks") : T("🎁 বিজয়ীরা যা পান", "🎁 What winners get")}</h4><ul>${ps.map((p) => { const d = done[p.key], on = win && d && d.done; return `<li class="${on ? "on" : win ? "wait" : ""}"><span>${on ? "✅" : win ? "⏳" : esc(p.icon)}</span><div><b>${esc(T(p.bn, p.en))}</b>${win ? `<small>${on ? T("প্রদান সম্পন্ন", "Delivered") + (d.note ? " · " + esc(d.note) : "") : T("প্রক্রিয়াধীন — VOSB টিম যোগাযোগ করবে", "In progress — the VOSB team will contact you")}</small>` : ""}</div></li>`; }).join("")}</ul></div>`;
  }
  function myCard(a) {
    const b = a.batch, bt = batchById(b.id) || b, canEdit = ["draft", "submitted", "changes_requested"].includes(a.status) && (a.status === "draft" ? open(bt) : RANK[b.stage] >= 2 && RANK[b.stage] <= 3), rk = RANK[b.stage];
    const canWd = ["draft", "submitted", "changes_requested", "under_review", "waitlist"].includes(a.status) && rk < 4;
    const hasScores = (a.scores || []).some((s) => s.points != null), fin = a.status === "approved" && a.prelim === "selected";
    const pay = Number(b.entry_fee) > 0 && a.status !== "draft" ? `<span>${pill(PAYS[a.pay_status] || PAYS.none)}</span>` : "";
    return `<article class="ac-card cp-my"><div class="cp-my-h">${logoBox(a.logo_url, a.startup_name, "cp-logo")}<div><h3>${esc(a.startup_name)}</h3><p class="muted">${esc(T(b.name_bn, b.name_en))}</p></div><div class="cp-my-p">${pill(AST[a.status] || AST.draft)}${a.status === "approved" ? pill(PRE[a.prelim] || PRE.pending) : ""}${pay}</div></div>
      <div class="ac-note cp-next">${esc(nextStep(a))}</div>
      ${a.status === "approved" && a.prelim_note && a.prelim !== "pending" ? `<div class="ac-note">💬 <b>${T("প্রাথমিক বাছাই সম্পর্কে VOSB টিমের নোট:", "Note from the VOSB team on the preliminary selection:")}</b> ${esc(a.prelim_note)}</div>` : ""}
      ${a.review_note && ["changes_requested", "rejected", "approved", "waitlist"].includes(a.status) ? `<div class="ac-note">💬 <b>${T("VOSB টিমের নোট:", "Note from the VOSB team:")}</b> ${esc(a.review_note)}</div>` : ""}
      ${a.coupon_code && Number(a.pay_discount) > 0 ? `<div class="ac-note">🎟️ ${T("কুপন", "Coupon")} <b>${esc(a.coupon_code)}</b> · ${T("ছাড়", "discount")} ${money(a.pay_discount)}</div>` : ""}
      ${a.pay_status === "rejected" && a.pay_note ? `<div class="ac-note">💳 ${esc(a.pay_note)}</div>` : ""}
      ${fin && rk >= 4 ? `<div class="ac-tiles cp-tiles"><div><b>${num(a.votes)}</b><small>${T("ভোট", "Votes")}</small></div>${a.judge != null ? `<div><b>${num(rr(a.judge))}</b><small>${T("বিচারকদের নম্বর", "Judges' marks")}</small></div>` : ""}${a.final != null && rk >= 5 ? `<div><b>${num(rr(a.final))}</b><small>${T("চূড়ান্ত স্কোর", "Final score")}</small></div>` : ""}${a.place && rk >= 5 ? `<div><b>#${num(a.place)}</b><small>${T("বর্তমান অবস্থান", "Current place")}</small></div>` : ""}</div>` : ""}
      ${hasScores && fin ? scoreCard(a.scores, a.judge, a.scores_updated_at, null) : ""}
      ${a.feedback && fin ? `<div class="ac-note">🗒️ <b>${T("বিচারকদের মন্তব্য:", "Judges' feedback:")}</b> ${esc(a.feedback)}</div>` : ""}
      ${fin && rk >= 5 && (a.pitch_at || a.pitch_link) ? `<div class="ac-note">🎤 ${a.pitch_at ? esc(fmtDT(a.pitch_at)) : ""}${a.pitch_note ? " · " + esc(a.pitch_note) : ""} ${a.pitch_link ? `<a href="${esc(U().safeHref(a.pitch_link))}" target="_blank" rel="noopener nofollow">${T("লিংক", "Link")}</a>` : ""}</div>` : ""}
      ${fin ? myPerks(a) : ""}
      ${(a.certs || []).length ? `<div class="cp-certs"><h4>🎓 ${T("আপনার সনদ", "Your certificates")}</h4>${a.certs.map((c, i) => `<div class="cp-cert"><span class="cp-cert-i">${c.kind === "winner" ? "🏆" : "🎓"}</span><div><b>${esc(c.holder_name)}</b><small>${esc(c.holder_role || "")} · <code>${esc(c.code)}</code></small></div><button type="button" class="btn btn-orange ac-sm" data-cert="${esc(a.id)}:${i}">${T("দেখুন / ডাউনলোড", "View / download")}</button></div>`).join("")}</div>` : a.status === "approved" && rk >= 6 ? `<p class="cp-fine">${T("সনদ তৈরি হচ্ছে — একটু পরে পেজটি রিফ্রেশ করুন।", "Your certificate is being prepared — refresh in a moment.")}</p>` : ""}
      ${(a.events || []).length ? `<details class="cp-evd" ${rk >= 3 ? "open" : ""}><summary>${T("সব আপডেট", "All updates")} (${num(a.events.length)})</summary><ol class="cp-tl">${a.events.map((e) => `<li><time>${esc(fmtDT(e.created_at))}</time><h4>${esc(T(e.title_bn, e.title_en))}</h4>${e.body_en || e.body_bn ? `<p>${esc(T(e.body_bn || e.body_en, e.body_en || e.body_bn))}</p>` : ""}</li>`).join("")}</ol></details>` : ""}
      <div class="ac-btns">${canEdit ? `<a class="btn btn-orange ac-sm" href="#/edit/${esc(a.id)}">${a.status === "draft" ? T("শেষ করুন →", "Finish →") : T("সংশোধন", "Edit")}</a>` : ""}${fin && rk >= 4 ? `<a class="btn btn-outline ac-sm" href="#/s/${esc(a.id)}">${T("পাবলিক পেজ", "Public page")}</a><button type="button" class="btn btn-outline ac-sm" data-copy="${esc(shareUrl(a.id))}">🔗 ${T("লিংক কপি", "Copy link")}</button>` : ""}<a class="btn btn-outline ac-sm" href="#/b/${esc(b.slug)}">${T("ব্যাচ পেজ", "Batch page")}</a>${canWd ? `<button type="button" class="btn btn-outline ac-sm cp-wd" data-wd="${esc(a.id)}">${T("প্রত্যাহার", "Withdraw")}</button>` : ""}</div></article>`;
  }
  function certsView() {
    if (!A().isIn()) return gate("আপনার সনদ দেখতে লগইন করুন।", "Sign in to see your certificates.");
    if (st.my == null) { loading(); loadMy().then(() => { if (route().v === "certs") render(true); }); return; }
    const L = certList();
    root.innerHTML = `<div class="cp-myh"><h1>🎓 ${T("আমার সনদ", "My certificate")}</h1><p class="muted">${T("আপনার সব সনদ এখানে — দেখুন বা ডাউনলোড করুন।", "All your certificates are here — view or download them.")}</p></div>${st.myErr ? `<div class="ac-msg err">${esc(st.myErr)}</div>` : ""}
      ${L.length ? `<div class="cp-certs">${L.map((x) => `<div class="cp-cert"><span class="cp-cert-i">${x.c.kind === "winner" ? "🏆" : "🎓"}</span><div><b>${esc(x.c.holder_name)}</b><small>${esc(x.c.holder_role || "")} · <code>${esc(x.c.code)}</code></small></div><button type="button" class="btn btn-orange ac-sm" data-cert="${esc(x.a.id)}:${x.i}">${T("দেখুন / ডাউনলোড", "View / download")}</button></div>`).join("")}</div>`
        : `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🎓</div><h2>${T("এখনও কোনো সনদ নেই", "No certificates yet")}</h2><p class="muted">${T("সনদ তৈরি হলে এখানে দেখা যাবে।", "Your certificate will show here once it is issued.")}</p><p><a class="btn btn-outline" href="#/my">${T("আমার প্রতিযোগিতা", "My competition")}</a></p></div>`}
      <p><a class="cp-back" href="#/">${T("← প্রতিযোগিতা", "← Competition")}</a></p>`;
  }
  function myView() {
    if (!A().isIn()) return gate("আপনার আবেদন, নম্বর ও সনদ দেখতে লগইন করুন।", "Sign in to see your applications, marks and certificates.");
    if (st.my == null) { loading(); loadMy().then(() => { if (route().v === "my") render(true); }); return; }
    root.innerHTML = `<div class="cp-myh"><h1>${T("আমার প্রতিযোগিতা", "My competition")}</h1><p class="muted">${T("আপনার আবেদন, স্ট্যাটাস, নম্বর, আপডেট ও সনদ — সব এক জায়গায়।", "Your applications, status, marks, updates and certificates — all in one place.")}</p></div>${st.myErr ? `<div class="ac-msg err">${esc(st.myErr)}</div>` : ""}
      ${st.my.length ? st.my.map(myCard).join("") : `<div class="ac-card ac-center"><div class="ac-big" aria-hidden="true">🚀</div><h2>${T("এখনও কোনো আবেদন নেই", "No applications yet")}</h2><p class="muted">${T("কোনো ব্যাচে আবেদন করলে এখানে সব আপডেট দেখতে পাবেন।", "Apply to a batch and every update will show up here.")}</p><p><a class="btn btn-orange" href="#/" data-go="batches">${T("ব্যাচ দেখুন", "See batches")}</a></p></div>`}`;
  }

  /* ---------- shell ---------- */
  function setMeta(r) {
    const t = r.v === "batch" || r.v === "apply" ? (batchBySlug(r.slug) ? bname(batchBySlug(r.slug)) + " | " : "") : r.v === "my" ? T("আমার প্রতিযোগিতা | ", "My competition | ") : r.v === "certs" ? T("আমার সনদ | ", "My certificate | ") : r.v === "verify" ? T("সনদ যাচাই | ", "Verify certificate | ") : "";
    document.title = t + T("জাতীয় স্টার্টআপ প্রতিযোগিতা | Voice of Startup Bangladesh", "National Startup Competition | Voice of Startup Bangladesh");
  }
  /* new page: land on the top of the content (just under the header), never on the big hero, never below it */
  /* the site CSS has "scroll-behavior: smooth" (for in-page links); a new page must open in place, never slide up/down, so jump instantly */
  function jump(y) { const d = document.documentElement, p = d.style.scrollBehavior; d.style.scrollBehavior = "auto"; window.scrollTo(0, y); d.style.scrollBehavior = p; }
  /* Back / Forward: return to where the reader was on that page. The content may still be loading, so wait (max ~5 s) until the page is tall enough, then jump; stop as soon as the reader scrolls or touches. */
  function settleTo(y) {
    const t0 = Date.now(); let ok = 0;
    const stop = () => { clearInterval(iv); ["wheel", "touchstart", "keydown", "mousedown"].forEach((e) => window.removeEventListener(e, stop, true)); };
    const iv = setInterval(() => {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (max >= y - 2) { if (Math.abs(window.scrollY - y) > 2) jump(y); if (!ok) ok = Date.now(); if (Date.now() - ok > 1200) stop(); }
      else if (Date.now() - t0 > 5000) { jump(max); stop(); }
    }, 80);
    ["wheel", "touchstart", "keydown", "mousedown"].forEach((e) => window.addEventListener(e, stop, { capture: true, passive: true }));
    st.scrolling = Date.now();
  }
  function toContent(r) {
    if (r.v === "home") { jump(0); return; }
    const top = Math.max(0, root.getBoundingClientRect().top + window.scrollY - 76);
    if (Math.abs(window.scrollY - top) > 2) jump(top);
  }
  function render(keep) {
    const r = route(), y = window.scrollY;
    heroTop(); heroSide(); setMeta(r);
    document.body.classList.toggle("cp-inner", r.v !== "home");
    if (st.batches == null && !st.err) { loading(); return; }
    if (st.batches == null) return errCard(st.err);
    if (r.v === "home") { const h = homeHtml(); if (h !== st.homeH || !root.querySelector(".cp-why")) { root.innerHTML = h; st.homeH = h; } st.batches.forEach((b) => { if (RANK[b.stage] >= 2 && !st.stats[b.id]) loadStats(b).then(() => { if (route().v === "home") render(true); }); }); }
    else if (r.v === "batch") { const b = batchBySlug(r.slug); if (b && !st.crit[b.id]) { loadCrit(b).then(() => { if (route().v === "batch") render(true); }); } if (b && !st.stats[b.id]) loadStats(b); batchView(r); }
    else if (r.v === "startup") startupView(r);
    else if (r.v === "verify") { root.innerHTML = verifyHtml(); if (r.code && !st.verify.res && !st.verify.busy && st.verify.auto !== r.code) { st.verify.auto = r.code; doVerify(r.code); } }
    else if (r.v === "my") myView();
    else if (r.v === "certs") certsView();
    else if (r.v === "apply" || r.v === "edit") { if (!A().isIn()) gate("আবেদন করতে লগইন করুন।", "Sign in to apply."); else if (st.form && st.form.key === (r.v === "edit" ? "e" + r.id : "n" + r.slug)) root.innerHTML = formHtml(); else openForm(r); }
    if (keep) { if (!(st.scrolling && Date.now() - st.scrolling < 1500)) jump(y); } else if (st.lastHash !== location.hash) { if (st.back != null) { const y0 = st.back; st.back = null; settleTo(y0); } else toContent(r); }
    if (st.goBatches && r.v === "home" && !keep) { st.goBatches = false; scrollToBatches(true); }
    st.lastHash = location.hash;
  }

  /* ---------- events ---------- */
  async function doVote(id, btn) {
    if (!A().isIn()) { const u = await A().requireLogin("ভোট দিতে লগইন করুন।", "Sign in to vote."); if (!u) return; await loadMyVotes(batchById((st.detail && st.detail.d && st.detail.d.batch_id) || (st.list && st.list.id))); }
    const item = (st.list && st.list.items || []).find((x) => x.id === id) || (st.detail && st.detail.d && st.detail.d.id === id ? st.detail.d : null);
    const on = !(item && item.me_voted);
    if (btn) btn.disabled = true;
    try {
      const r = await rpc("comp_vote", { p_app: id, p_on: on });
      const upd = (x) => { if (!x) return; x.me_voted = r.voted; if (r.votes != null) x.votes = r.votes; };
      upd(item); (st.list && st.list.items || []).forEach((x) => { if (x.id === id) upd(x); });
      const bid = (st.list && st.list.id) || (st.detail && st.detail.d && st.detail.d.batch_id);
      if (bid) st.myv[bid] = Object.assign(st.myv[bid] || { limit: 0, ids: [] }, { left: r.left });
      toast(r.voted ? T("ভোট দেওয়া হয়েছে ✓", "Vote counted ✓") : T("ভোট তুলে নেওয়া হয়েছে", "Vote removed"), "ok");
    } catch (e) { toast(err(e), "err"); }
    render(true);
  }
  root.addEventListener("click", async (e) => {
    const t = e.target.closest("button,a,[data-tab]"); if (!t || !root.contains(t)) return;
    const d = t.dataset;
    if (d.tab) { const r = route(); go("#/b/" + r.slug + "/" + d.tab); return; }
    if (d.vote) return doVote(d.vote, t);
    if (d.pmb && st.form) { st.form.pay.method = d.pmb; render(true); return; }
    if (d.cpv) { try { await navigator.clipboard.writeText(d.cpv); toast(T("কপি হয়েছে ✓", "Copied ✓"), "ok"); } catch (x) { window.prompt(T("কপি করুন:", "Copy this:"), d.cpv); } return; }
    if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast(T("লিংক কপি হয়েছে ✓", "Link copied ✓"), "ok"); } catch (x) { window.prompt(T("লিংক কপি করুন:", "Copy this link:"), d.copy); } return; }
    if (d.cert) { const [id, i] = d.cert.split(":"), a = (st.my || []).find((x) => x.id === id), c = a && a.certs[+i]; if (c && window.VOSB_CERT) window.VOSB_CERT.open(c, (st.info && st.info.cert) || {}); else toast(T("সনদ লোড হচ্ছে, আবার চেষ্টা করুন।", "Certificate is loading, please try again."), "err"); return; }
    if (d.wd) { const dlg = dialog(`<button type="button" class="ac-dlg-x" data-x aria-label="${T("বন্ধ করুন", "Close")}">✕</button><h2>${T("আবেদন প্রত্যাহার?", "Withdraw this application?")}</h2><p class="muted">${T("প্রত্যাহার করলে আবেদনটি আর বিবেচনা করা হবে না।", "A withdrawn application is no longer considered.")}</p><div class="ac-acts"><button type="button" class="btn btn-orange" data-ok>${T("হ্যাঁ, প্রত্যাহার", "Yes, withdraw")}</button><button type="button" class="btn btn-outline" data-x>${T("না", "No")}</button></div>`);
      dlg.el.addEventListener("click", async (ev) => { if (ev.target.closest("[data-x]")) dlg.close(); if (ev.target.closest("[data-ok]")) { try { await rpc("comp_withdraw_application", { p_app: d.wd }); toast(T("আবেদন প্রত্যাহার হয়েছে", "Application withdrawn"), "ok"); st.my = null; await loadMy(); } catch (x) { toast(err(x), "err"); } dlg.close(); render(true); } }); return; }
    if (d.rmimg && st.form) { delete st.form.vals[d.rmimg]; persistDraft(); render(true); return; }
    if (d.tadd !== undefined && st.form) { const v = st.form.vals.team_members = st.form.vals.team_members || []; if (v.length < 10) v.push({ name: "", role: "" }); persistDraft(); render(true); const i = $$(".cp-trow input[data-t$='.name']"); if (i.length) i[i.length - 1].focus(); return; }
    if (d.trm !== undefined && st.form) { st.form.vals.team_members.splice(+d.trm, 1); persistDraft(); render(true); return; }
    switch (d.act) {
      case "login": A().open("login"); break;
      case "retry": st.err = ""; st.batches = null; loading(); await Promise.all([loadBatches(), loadInfo()]); render(); break;
      case "more": if (st.list) { const b = batchBySlug(route().slug); if (b) { loadList(b, true); render(true); } } break;
      case "coupon": applyCoupon(); break;
      case "coupon-off": if (st.form) { st.form.quote = null; st.form.pay.coupon = ""; render(true); } break;
      case "draft": saveForm(false); break;
      case "submit": saveForm(true); break;
    }
  });
  root.addEventListener("submit", (e) => { if (e.target.id === "cp-vf") { e.preventDefault(); const v = $("#cp-vin").value.trim(); if (!v) { toast(T("সনদ নম্বর লিখুন, যেমন VOSB-…", "Type the certificate number first."), "err"); $("#cp-vin").focus(); } else { st.verify.res = null; history.replaceState(null, "", "#/verify/" + encodeURIComponent(v.toUpperCase())); st.verify.auto = v.toUpperCase(); doVerify(v); } } else if (e.target.id === "cp-form") e.preventDefault(); });
  let qT;
  root.addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "cp-q" && st.list) { clearTimeout(qT); qT = setTimeout(() => { const b = batchBySlug(route().slug); st.list.q = t.value.trim(); st.list.busy = true; if (b) loadList(b, false); }, 380); return; }
    if (!st.form) return;
    const F = st.form;
    if (t.dataset.f && !t.hasAttribute("data-dist") && !t.hasAttribute("data-div") && t.type !== "radio" && t.type !== "checkbox") { F.vals[t.dataset.f] = t.value; if (F.bad.delete(t.dataset.f)) { const w = t.closest(".cp-f"); if (w) w.classList.remove("cp-bad"); } const c = $(`[data-cnt="${t.dataset.f}"]`); if (c) c.textContent = num(t.value.length) + "/" + num(t.maxLength > 0 ? t.maxLength : 2000); persistDraft(); }
    else if (t.dataset.t) { const [i, k] = t.dataset.t.split("."); if (F.vals.team_members && F.vals.team_members[+i]) F.vals.team_members[+i][k] = t.value; persistDraft(); }
    else if (t.dataset.pay) { F.pay[t.dataset.pay] = t.value; if (t.dataset.pay === "coupon" && F.quote && F.quote.code !== t.value.trim().toUpperCase()) { F.quote = null; } }
  });
  root.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "cp-sort" && st.list) { const b = batchBySlug(route().slug); st.list.sort = t.value; st.list.busy = true; if (b) loadList(b, false); render(true); return; }
    if (t.dataset.up && st.form) { const f = t.files && t.files[0]; t.value = ""; if (f) uploadImg(t.dataset.up, f); return; }
    if (!st.form) return;
    const F = st.form;
    if (t.hasAttribute("data-div")) { F.vals.division = t.value; F.vals.district = ""; const d = $("#f-district"); if (d) d.innerHTML = distOpts(t.value, ""); persistDraft(); return; }
    if (t.hasAttribute("data-dist")) { F.vals.district = t.value; persistDraft(); return; }
    if (t.dataset.pm !== undefined) { F.pay.method = t.value; render(true); return; }
    if (t.dataset.mf) { F.vals[t.dataset.mf] = $$(`[data-mf="${t.dataset.mf}"]:checked`).map((x) => x.value); persistDraft(); return; }
    if (t.dataset.f && (t.type === "checkbox")) { F.vals[t.dataset.f] = t.checked; F.bad.delete(t.dataset.f); persistDraft(); return; }
    if (t.dataset.f && (t.type === "radio" || t.tagName === "SELECT")) { F.vals[t.dataset.f] = t.value; F.bad.delete(t.dataset.f); persistDraft(); }
  });
  /* "See batches": on the home view just scroll down to the batch list; from another view go home first */
  function scrollToBatches(instant) {
    const el = $("#cp-batches"); if (!el) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    st.scrolling = Date.now();
    el.scrollIntoView({ behavior: reduce || instant ? "auto" : "smooth", block: "start" });
  }
  /* a link to the page you are already on (e.g. "My competition" while on it) would do nothing: bring the content into view instead */
  document.addEventListener("click", (e) => {
    const l = e.target.closest && e.target.closest("a[href^='#/']"); if (!l || l.hasAttribute("data-go") || e.defaultPrevented) return;
    if (l.getAttribute("href") === location.hash) { e.preventDefault(); const h = $(".cp-hero") || root; h.scrollIntoView({ behavior: "smooth", block: "start" }); }
  });
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("[data-go='batches']"); if (!a) return;
    e.preventDefault();
    if (route().v === "home") { scrollToBatches(); return; }
    st.goBatches = true; st.fwdAt = Date.now(); location.hash = "#/";
  });
  st.pos = {};
  window.addEventListener("scroll", () => { if (!(st.hcAt && Date.now() - st.hcAt < 1800)) st.pos[location.hash] = window.scrollY; }, { passive: true });   // remember where the reader is on each page (not while a page change is settling)
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("a[href^='#']")) st.fwdAt = Date.now(); }, true);
  window.addEventListener("hashchange", () => { st.hcAt = Date.now(); const viaForward = st.fwdAt && Date.now() - st.fwdAt < 800; st.back = !viaForward && st.pos[location.hash] != null && st.pos[location.hash] > 40 ? st.pos[location.hash] : null; const r = route(); if (r.v !== "startup") st.detail = null; if (r.v !== "apply" && r.v !== "edit" && st.form && !st.form.done) st.form = null; if (st.form && st.form.done && r.v !== "apply" && r.v !== "edit") st.form = null; if (r.v !== "batch" && r.v !== "startup") st.list = null;   /* keep the loaded startups while one startup page is open, so Back shows the same list (also after "Show more") at once */ if (r.v === "my") st.my = null; if (r.v === "verify") { st.verify.res = null; st.verify.auto = null; } render(); });

  async function boot() {
    await Promise.all([loadBatches(), loadInfo()]); st.stale = false;
    if (st.batches && !st.err) toCache();
    render(st.lastHash === location.hash);   // already drawn from the saved copy: update in place, do not move the reader
  }
  fromCache();
  whenReady(() => {
    A().onChange(async () => { st.my = null; st.myv = {}; if (st.form && !st.form.done) st.form = null; st.list = null; render(true); });
    U().onRender(() => { render(true); });
    render();
    boot();
  });
})();
