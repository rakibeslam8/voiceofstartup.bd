/* Voice of Startup Bangladesh — ই-পেপার language helper.
   The e-paper is written in Bangla; when the reader is in English (site language switch, or ?lang=en) every fixed word of the reader and of the
   printed page (menus, buttons, masthead, "continued on page 2", months, weekdays …) is turned into English here. The news text itself is not
   translated here: in English mode the page maker is given the English headlines, English summaries and English article texts from the database.
   loc(text)  -> the text with every known Bangla phrase replaced by English, and Bangla digits turned into 0-9.
   watch(el)  -> keeps the reader's own screens (side panel, dialogs, toolbar, toasts) in English as they are drawn. */
(function () {
  "use strict";
  const q = new URLSearchParams(location.search).get("lang");
  let lg = q === "en" || q === "bn" ? q : "";
  if (!lg) { try { lg = localStorage.getItem("vosb-lang") === "en" ? "en" : "bn"; } catch (e) { lg = "bn"; } }
  const EN = lg === "en";
  const BNUM = "০১২৩৪৫৬৭৮৯";

  const D = {
    // sections, desks
    "ব্যবসা ও অর্থনীতি": "Business & Economy", "স্টার্টআপ ও প্রযুক্তি": "Startups & Technology", "ফাউন্ডার স্টোরি ও সাক্ষাৎকার": "Founder Stories & Interviews",
    "বাজার ও আন্তর্জাতিক বাণিজ্য": "Markets & International Trade", "ফান্ডিং ও বিনিয়োগ": "Funding & Investment", "সুযোগ, নীতি ও চাকরি": "Opportunities, Policy & Jobs",
    "শেষের পাতা · পুঁজিবাজার": "Last Page · Capital Market", "প্রথম পাতা": "Front Page",
    "অর্থনীতি ডেস্ক:": "Economy Desk:", "প্রযুক্তি ডেস্ক:": "Technology Desk:", "ফান্ডিং ডেস্ক:": "Funding Desk:", "ফাউন্ডার ডেস্ক:": "Founders Desk:",
    "বাজার ডেস্ক:": "Markets Desk:", "সুযোগ ডেস্ক:": "Opportunities Desk:", "ভিওএসবি ডেস্ক:": "VOSB Desk:", "ভিওএসবি ডেস্ক": "VOSB Desk",
    "অর্থনীতি ডেস্ক": "Economy Desk", "প্রযুক্তি ডেস্ক": "Technology Desk", "ফান্ডিং ডেস্ক": "Funding Desk", "ফাউন্ডার ডেস্ক": "Founders Desk", "বাজার ডেস্ক": "Markets Desk", "সুযোগ ডেস্ক": "Opportunities Desk",
    "ব্যবসা": "Business", "প্রযুক্তি": "Technology", "বাজার": "Markets", "আন্তর্জাতিক": "International", "ফাউন্ডার স্টোরি": "Founder Story", "সুযোগ": "Opportunity",
    "ইভেন্ট": "Events", "ফান্ডিং": "Funding", "গাইড": "Guide", "সাক্ষাৎকার": "Interview", "সম্পাদকীয়": "Editorial", "ভিওএসবি": "VOSB", "খবর": "News",
    // months, weekdays
    "জানুয়ারি": "January", "ফেব্রুয়ারি": "February", "মার্চ": "March", "এপ্রিল": "April", "মে": "May", "জুন": "June", "জুলাই": "July", "আগস্ট": "August",
    "সেপ্টেম্বর": "September", "অক্টোবর": "October", "নভেম্বর": "November", "ডিসেম্বর": "December",
    "রবিবার": "Sunday", "সোমবার": "Monday", "মঙ্গলবার": "Tuesday", "বুধবার": "Wednesday", "বৃহস্পতিবার": "Thursday", "শুক্রবার": "Friday", "শনিবার": "Saturday",
    // masthead and page furniture
    "স্টার্টআপ ও ব্যবসার ডিজিটাল দৈনিক": "Bangladesh's digital daily on startups and business", "প্রধান সংস্করণ · পৃষ্ঠা": "Main Edition · Page", "প্রধান সংস্করণ": "Main Edition",
    "বর্ষ ০১ · সংখ্যা": "Vol. 01 · Issue", "ফেসবুক: Voice of Startup Bangladesh": "Facebook: Voice of Startup Bangladesh",
    "সম্পাদক: VOSB Team · editor@voiceofstartup.bd · ঢাকা, বাংলাদেশ · voiceofstartup.bd/epaper": "Editor: VOSB Team · editor@voiceofstartup.bd · Dhaka, Bangladesh · voiceofstartup.bd/epaper",
    "পাতা-": "Page ", "পৃষ্ঠা": "Page", "পাতা তৈরি হচ্ছে…": "Preparing the page…", "ইন্টারেক্টিভ পাতা তৈরি হচ্ছে…": "Preparing the interactive page…",
    "বিজ্ঞাপন": "Advertisement", "বিস্তারিত দেখুন": "See details", "এই পাতায় আজ নতুন খবর নেই।": "No new stories on this page today.",
    "প্রথম পাতার": "Page 1", "২য় পাতার": "Page 2", "৩য় পাতার": "Page 3", "৪র্থ পাতার": "Page 4", "৫ম পাতার": "Page 5", "৬ষ্ঠ পাতার": "Page 6", "৭ম পাতার": "Page 7", "৮ম পাতার": "Page 8", "৯ম পাতার": "Page 9", "১০ম পাতার": "Page 10",
    // reader: toolbar, panel, buttons
    "লোড হচ্ছে…": "Loading…", "লোড হচ্ছে": "Loading", "বন্ধ করুন": "Close", "আগের সংখ্যা": "Previous issue", "আগের দিন": "Previous day", "আর্কাইভ দেখুন": "Open archive", "আর্কাইভ লোড হয়নি। একটু পরে আবার চেষ্টা করুন।": "The archive did not load. Please try again in a moment.", "আর্কাইভ": "Archive",
    "পরের সংখ্যা": "Next issue", "পরের দিন": "Next day", "পাতা বেছে নিন": "Choose a page", "সকল পাতা": "All pages", "আগের পাতা": "Previous page", "পরের পাতা": "Next page", "নির্বাচিত খবর": "Selected story",
    "খুঁজুন": "Search", "ডাউনলোড": "Download", "প্রিন্ট": "Print", "পিডিএফ": "PDF", "ইমেইলে ই-পেপার": "E-paper by e-mail", "ইমেইলে পাচ্ছেন": "Getting it by e-mail",
    "ই-পেপার ·": "E-paper ·", "ই-পেপার": "E-paper", "আজকের সংখ্যা": "Today's issue", "সংখ্যা": "Issue",
    "খবর পড়তে পাতার যেকোনো লেখায় ট্যাপ করুন।": "Tap any story on the page to read it.", "এখানে পুরো খবর বড় অক্ষরে খুলবে": "The full story opens here in large type", "শেয়ার, ডাউনলোড ও শুনুন সুবিধাসহ।": "with share, download and listen options.",
    "প্রতিদিন সকালে নতুন সংখ্যা": "A new issue every morning", "৩০ দিনের সংখ্যা সবার জন্য খোলা। পুরোনো সব সংখ্যা পড়তে বিনামূল্যে সদস্য হোন।": "The last 30 days are open to everyone. Join free to read all older issues.",
    "খবরের ছবি ডাউনলোড": "Download story picture", "খবরের পিডিএফ ডাউনলোড": "Download story PDF", "পাতা বা পাতার অংশ ডাউনলোড": "Download a page or part of a page", "লিংক কপি হয়েছে": "Link copied", "লিংক কপি করুন": "Copy the link", "লিংক কপি": "Copy link",
    "বড় পর্দায় দেখুন": "View full screen", "ফেসবুকে শেয়ার": "Share on Facebook", "এক্সে শেয়ার": "Share on X", "হোয়াটসঅ্যাপে শেয়ার": "Share on WhatsApp",
    "বাকি অংশ: পৃষ্ঠা": "Rest of the story: page", "খবরের ছবি": "Story picture", "খবর পিডিএফ": "Story PDF", "পুরো পাতা/অংশ": "Full page / part", "শেয়ার": "Share", "ফেসবুক": "Facebook", "হোয়াটসঅ্যাপ": "WhatsApp", "লিংক": "Link",
    "অ বড় অক্ষরে পড়ুন": "A Read in large type", "লেখা ছোট করুন": "Smaller text", "লেখা বড় করুন": "Larger text", "শুনুন": "Listen", "বড় করে দেখুন": "View larger", "যাচাইকৃত সূত্র": "Verified source",
    " পর — এখান থেকে চলছে": " — continues from here", "শুরু থেকে পড়ুন": "Read from the start", "পড়ার সুবিধার জন্য বড় লেখা": "Large type for easy reading", "পুরো খবর আনা হচ্ছে…": "Loading the full story…", "পূর্ণ খবর পড়ুন →": "Read the full story →",
    "আজকের ই-পেপার এখনো প্রস্তুত হয়নি": "Today's e-paper is not ready yet", "প্রতিদিন সকালে নতুন সংখ্যা প্রকাশ হয়। একটু পরে আবার দেখুন, অথবা আগের সংখ্যা পড়ুন।": "A new issue is published every morning. Check again in a little while, or read an earlier issue.",
    "এটি ৩০ দিনের পুরোনো সংখ্যা": "This issue is more than 30 days old", "-এর সংখ্যাটি সদস্যদের জন্য। বিনামূল্যে সাইন-আপ বা লগইন করে পড়ুন।": " issue is for members. Sign up free or log in to read it.", "লগইন / সাইন-আপ": "Log in / Sign up",
    "ই-পেপার খোলা যায়নি": "The e-paper could not be opened", "ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।": "Check your internet connection and try again.", "আবার চেষ্টা করুন": "Try again",
    " (সদস্যদের জন্য)": " (members only)", "তারিখ বেছে নিন। শেষ ৩০ দিনের সংখ্যা সবার জন্য খোলা": "Choose a date. The last 30 days are open to everyone", "; পুরোনো সংখ্যা (🔒) পড়তে বিনামূল্যে লগইন করুন": "; log in free to read older issues (🔒)",
    "আগের মাস": "Previous month", "পরের মাস": "Next month", "সব সংখ্যার তালিকা (টেক্সট) →": "List of all issues (text) →", "পুরোনো সংখ্যা পড়তে লগইন করুন": "Log in to read older issues",
    "শিরোনাম বা খবরের শব্দ লিখুন। প্রথমে এই সংখ্যায়, তারপর সব সংখ্যায় খোঁজা হবে।": "Type a headline or a word from a story. It searches this issue first, then all issues.", "যেমন: ফান্ডিং, বিকাশ, আইপিও": "e.g. funding, bKash, IPO", "খোঁজার শব্দ": "Search words",
    "এই সংখ্যায় কিছু পাওয়া যায়নি।": "Nothing found in this issue.", "এই সংখ্যায়": "In this issue", "সব সংখ্যায় খোঁজা এখন যাচ্ছে না। একটু পরে আবার চেষ্টা করুন।": "Searching all issues is not working right now. Please try again in a moment.", "সব সংখ্যায়": "In all issues", "খুঁজছি…": "Searching…",
    "অন্য সংখ্যায় কিছু পাওয়া যায়নি।": "Nothing found in other issues.", "অন্য সংখ্যায়": "In other issues", "পাতা": "Page",
    "ইমেইলে ই-পেপার পেতে লগইন করুন": "Log in to get the e-paper by e-mail", "প্রতিদিন সকালে ই-পেপার ইমেইলে পাবেন": "You will get the e-paper by e-mail every morning", "ইমেইল বন্ধ করা হয়েছে": "E-mail delivery is off", "এখন হচ্ছে না, একটু পরে চেষ্টা করুন": "Not working right now, please try again soon",
    // downloads
    "পুরো ই-পেপার, বেছে নেওয়া পাতা, অথবা পাতার যেকোনো অংশ।": "the whole e-paper, chosen pages, or any part of a page.", "এই সংখ্যার ছবি ও পিডিএফ এখনো তৈরি হচ্ছে। কয়েক মিনিট পরে আবার চেষ্টা করুন, অথবা “প্রিন্ট” ব্যবহার করুন।": "The pictures and PDF of this issue are still being made. Try again in a few minutes, or use “Print”.",
    "টি পাতার ছবি তৈরি হয়েছে, বাকিগুলো কিছুক্ষণের মধ্যেই হবে।": " page pictures are ready, the rest will follow shortly.", "১. পুরো ই-পেপার": "1. The whole e-paper", "পুরো পিডিএফ (": "Whole PDF (", " পাতা)": " pages)", "পিডিএফ এখনো তৈরি হয়নি": "The PDF is not made yet",
    "২. পাতা বেছে নিন": "2. Choose pages", "সব পাতা": "All pages", "কোনোটি নয়": "None", "একটি পিডিএফ": "One PDF", "ছবি (JPG)": "Picture (JPG)", "৩. পাতার যেকোনো অংশ": "3. Any part of a page",
    "পাতার ওপর আঙুল বা মাউস টেনে বাক্স আঁকুন — সেই অংশ ছবি বা পিডিএফ হয়ে নামবে।": "Drag a box over the page with your finger or mouse — that part downloads as a picture or PDF.", "-এর অংশ বেছে নিন": " — choose a part", "কমপক্ষে একটি পাতা বেছে নিন।": "Choose at least one page.",
    "সেরা মানের পিডিএফ তৈরি হচ্ছে — ফাইল বড়, একটু সময় লাগবে…": "Making the best-quality PDF — the file is large, it takes a moment…", "পুরো পিডিএফ — সেরা মান (": "Whole PDF — best quality (", "হালকা পিডিএফ (ছোট ফাইল)": "Light PDF (small file)",
    "তৈরি হচ্ছে…": "Preparing…", "হয়েছে": "Done", "এখন নামানো গেল না। একটু পরে আবার চেষ্টা করুন।": "Could not download right now. Please try again in a moment.", "এই পাতার ছবি এখনো তৈরি হয়নি": "This page's picture is not ready yet", "পাতা খোলা যায়নি": "The page could not be opened",
    "যে অংশ চান তার ওপর বাক্স টেনে আঁকুন": "drag a box over the part you want", "স্ক্রল": "Scroll", "বাতিল": "Cancel", "বাছাই হয়েছে": "Selected", "আবার আঁকুন": "Draw again", "আঁকুন": "Draw", "নামছে": "Downloading", "এখন হচ্ছে না, আবার চেষ্টা করুন": "Not working right now, please try again",
    "আগে একটি খবর বেছে নিন": "Choose a story first", "এই খবরের অংশ পাওয়া যায়নি": "That story could not be found on the page", "ডাউনলোড": "Download", "পুরো": "Whole",
    "এ": "", // placeholder (never matched alone below)
  };
  delete D["এ"];
  const keys = Object.keys(D).sort((a, b) => b.length - a.length);
  const RE = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  const BANGLA = /[\u0980-\u09FF]/;
  function loc(s) {
    if (!EN || s == null) return s;
    s = String(s);
    if (!BANGLA.test(s)) return s;
    // "continued on page N" / "continued from page N" markers first (they carry a number in the middle)
    s = s.replace(/এরপর\s+([০-৯0-9]+)\s+এর পাতায়/g, "Continued on page $1").replace(/এরপর … পাতায়/g, "Continued on another page");
    s = s.replace(RE, (m) => D[m]);
    return s.replace(/[০-৯]/g, (d) => String(BNUM.indexOf(d)));
  }
  const WD_BN = "র সো ম বু বৃ শু শ".split(" "), WD_EN = "S M T W T F S".split(" ");

  /* keeps the reader's own screens in English: text, and the words in aria-label / title / placeholder / alt, of every node that is added or changed.
     Newspaper pages (.ep-pg) are skipped: the page maker writes them in English itself. */
  function watch(el) {
    if (!EN || !el || !window.MutationObserver) return;
    const skip = (n) => { const e = n.nodeType === 1 ? n : n.parentElement; return !e || !!e.closest(".ep-pg,.ep-meas,.ep-mwrap,script,style"); };
    const attrs = ["aria-label", "title", "placeholder", "alt"];
    const fix = (n) => {
      if (n.nodeType === 3) { if (BANGLA.test(n.nodeValue) || /[০-৯]/.test(n.nodeValue)) { const v = loc(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; } return; }
      if (n.nodeType !== 1 || skip(n)) return;
      attrs.forEach((a) => { const v = n.getAttribute(a); if (v && BANGLA.test(v)) { const w = loc(v); if (w !== v) n.setAttribute(a, w); } });
      for (let c = n.firstChild; c; c = c.nextSibling) fix(c);
    };
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === "childList") m.addedNodes.forEach((n) => { if (!skip(n)) fix(n); });
        else if (m.type === "characterData") { if (!skip(m.target)) fix(m.target); }
        else if (m.type === "attributes") { if (!skip(m.target)) { const v = m.target.getAttribute(m.attributeName); if (v && BANGLA.test(v)) { const w = loc(v); if (w !== v) m.target.setAttribute(m.attributeName, w); } } }
      }
    });
    mo.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: attrs });
    fix(el);
  }
  window.VOSB_EP_I18N = { en: EN, lang: EN ? "en" : "bn", loc, watch, wd: EN ? WD_EN : WD_BN, D };
  if (EN) { document.documentElement.setAttribute("data-eplang", "en"); }
})();
