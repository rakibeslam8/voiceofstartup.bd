// Picks the article topic (js/config.js -> categories) for a story, with no AI: weighted keyword matching on the headline, the
// publisher's own keywords, the web-address section and the first part of the text, plus a default topic per source.
// Used by news-prepare (ready drafts), import-article ("Import from a link") and news-retopic (re-check of published stories).
// Keep all copies identical.  v3 = 23 Dec 2026 (v2 + a few rules found by re-reading published stories).
// Topic ids: funding founder business opportunity tech market events guide international interview lifestyle
// Word rules: a plain Bangla word matches a word that STARTS with it (endings like -র, -ে, -গুলো are fine); an English word must be the whole word (or its plural);
//             "=word" must match the whole word; a phrase with a space is matched as text.
// v2 adds: (1) journey patterns for founder stories (started small, left a job, "now ..."), (2) a foreign-company / world-news
// signal for International (no Bangladesh word in the headline), (3) the Prothom Alo "উদ্যোক্তা" section = founder story,
// (4) a fixed order for ties, (5) money-raised patterns for Funding.
export type TopicPick = { id: string; fit: "good" | "weak"; why: string };

const KW: Record<string, string[]> = {
  funding: ["ফান্ডিং", "তহবিল সংগ্রহ", "বিনিয়োগ পেল", "বিনিয়োগ সংগ্রহ", "সিরিজ এ", "সিরিজ বি", "সিড রাউন্ড", "প্রি-সিড", "ভেঞ্চার", "=ভিসি", "অনুদান", "গ্রান্ট", "পিচ", "স্টার্টআপ প্রতিযোগিতা", "funding", "series a", "series b", "seed round", "pre-seed", "venture", "grant", "pitch", "accelerator"],
  founder: ["প্রতিষ্ঠাতা", "সহপ্রতিষ্ঠাতা", "উদ্যোক্তা", "সফল উদ্যোক্তা", "সাফল্যের গল্প", "সফলতার গল্প", "শূন্য থেকে", "=সিইও", "founder", "co-founder", "entrepreneur", "success story"],
  business: ["ব্যাংক", "সুদহার", "ঋণ", "রপ্তানি", "আমদানি", "শুল্ক", "=কর", "এনবিআর", "রাজস্ব", "বাজেট", "অর্থনীতি", "অর্থনৈতিক", "বিনিয়োগ", "বিডা", "বেজা", "বেপজা", "বিসিক", "শেয়ারবাজার", "পুঁজিবাজার", "ডিএসই", "রিজার্ভ", "ডলার", "মূল্যস্ফীতি", "অর্থমন্ত্রী", "বাণিজ্য", "শিল্প", "কারখানা", "পোশাক", "এলসি", "নীতিমালা", "প্রজ্ঞাপন", "গভর্নর", "মুদ্রা", "সরকার", "বরাদ্দ", "tax", "budget", "export", "import", "bank", "policy", "investment", "bida", "beza", "bepza", "bscic", "stock market", "economy", "banking"],
  opportunity: ["চাকরি", "নিয়োগ", "বিজ্ঞপ্তি", "আবেদন", "ইন্টার্ন", "ক্যারিয়ার", "বৃত্তি", "ফেলোশিপ", "স্কলারশিপ", "প্রশিক্ষণ", "শিক্ষানবিস", "পদে", "jobs of the week", "job circular", "job vacancy", "job opportunity", "hiring", "hire", "hires", "recruiting", "recruits", "vacancy", "vacancies", "salary", "applicants", "apply", "scholarship", "fellowship", "internship", "career", "recruitment"],
  tech: ["প্রযুক্তি", "এআই", "কৃত্রিম বুদ্ধিমত্তা", "সফটওয়্যার", "অ্যাপ", "ডিজিটাল", "সাইবার", "ইন্টারনেট", "ফিনটেক", "স্মার্টফোন", "ক্লাউড", "রোবট", "চ্যাটজিপিটি", "ব্লকচেইন", "ক্রিপ্টো", "ই-কমার্স", "এডটেক", "এগ্রিটেক", "চিপ", "সেমিকন্ডাক্টর", "=ai", "tech", "technology", "software", "digital", "cyber", "saas", "fintech", "chatgpt", "blockchain", "crypto", "chatbot", "=llm", "claude", "gemini", "semiconductor", "chip", "quantum", "robot", "algorithm", "internet", "app", "smartphone", "cloud", "ict", "আইসিটি", "technological", "automation", "ecommerce", "edtech", "agritech", "healthtech", "datacenter"],
  market: ["বাজার", "দাম", "মূল্য", "সোনার", "ভরি", "পণ্য", "ভোক্তা", "বিক্রি", "বিক্রয়", "জরিপ", "প্রতিবেদন", "প্রবৃদ্ধি", "ট্রেন্ড", "চাহিদা", "সরবরাহ", "খুচরা", "পাইকারি", "মোটরসাইকেল", "গাড়ি", "market", "price", "demand", "survey", "growth", "trend", "retail"],
  events: ["সম্মেলন", "সামিট", "মেলা", "কর্মশালা", "ওয়ার্কশপ", "সেমিনার", "প্রদর্শনী", "বুটক্যাম্প", "হ্যাকাথন", "summit", "conference", "expo", "workshop", "seminar", "bootcamp", "hackathon", "webinar"],
  guide: ["কীভাবে", "যেভাবে", "গাইড", "টিপস", "ধাপে ধাপে", "জেনে নিন", "করণীয়", "পদ্ধতি", "how to", "guide", "tips", "checklist", "tutorial"],
  international: ["ইউনিকর্ন", "সিলিকন ভ্যালি", "বৈশ্বিক", "বিশ্ব বাণিজ্য", "বিশ্ববাজার", "unicorn", "silicon valley", "y combinator", "softbank", "sequoia"],
  interview: ["সাক্ষাৎকার", "মুখোমুখি", "মতামত", "interview", "op-ed", "opinion"],
  lifestyle: ["রেসিপি", "রান্না", "খাবার", "খাদ্যাভ্যাস", "স্বাস্থ্য", "ডায়াবেটিস", "ফ্যাটি লিভার", "ওজন", "ব্যায়াম", "ত্বক", "চুল", "রূপচর্চা", "ফ্যাশন", "পোশাকের ফ্যাশন", "সাজ", "ভ্রমণ", "বেড়ানো", "পর্যটন", "রাশিফল", "রাশি", "বিয়ে", "তারকা", "ছুটির দিনে", "মানুষের গল্প", "জীবনের গল্প", "কেনাকাটা", "সংসার", "সন্তান", "শিশু", "ঘুম", "মানসিক", "recipe", "health", "diet", "travel", "fashion", "horoscope", "wedding", "beauty", "fitness"],
};

/** Patterns tested on the headline (full weight) and on the first part of the text (weight 1, once). [pattern, headline weight, label] */
const PAT: Record<string, Array<[RegExp, number, string]>> = {
  business: [
    [/(বয়সসীমা|age limit)[^।]{0,40}(দাবি|আন্দোলন|বৈঠক|মন্ত্রিসভা|cabinet|protest|demand)|(দাবি|আন্দোলন|বৈঠক|মন্ত্রিসভা)[^।]{0,40}(বয়সসীমা|age limit)|বয়সসীমা\s*[০-৯0-9]+\s*:|অনশন|hunger strike/i, 9, "policy or protest news"],
    [/\b(funding|credit|liquidity|cash) crunch\b|\bred tape\b|alumni|অ্যালামনাই/i, 7, "business news"],
  ],
  lifestyle: [
    [/(অদ্ভুত|আজব)\s*(নিয়ম|নীতি|ঘটনা|কাণ্ড)/u, 9, "odd-stories"],
  ],
  tech: [
    [/cyber\s?(attack|attacks|threat|threats|security|crime|crimes|incident)|ransomware|\bhackers?\b|hacking|data breach|সাইবার\s*(হামলা|আক্রমণ|নিরাপত্তা|অপরাধ)|হ্যাকার/i, 6, "cyber"],
  ],
  market: [
    [/\b(gold|silver|dollar|oil|fuel|petrol|diesel|lpg|rice|onion|sugar|egg|eggs|potato|vegetable|vegetables|commodity|commodities)\s+(price|prices|rate|rates)\b|\bprices? of (a |the )?(dollar|gold|oil|rice|onion|sugar|essentials?)\b|\b(kerb|open[- ]market)\s+dollar|\bdollar\s+(rate|price|crosses|tops|hits)\b|সোনার\s*দাম|সোনার ভরি|ভরি|ডলারের\s*(দাম|দর)|(তেল|চাল|পেঁয়াজ|চিনি|ডিম|আলু|সবজি|নিত্যপণ্য|জ্বালানি)র?\s*দাম/iu, 6, "price story"],
  ],
  events: [
    [/\b\w*expo\b|এক্সপো/i, 4, "an expo"],
    [/\b(fair|expo|exhibition|summit|conference)\b[^.।]{0,45}\b(begin|begins|opens?|starts?|to be held|will be held|inaugurated?)\b|\b(begin|begins|opens?|starts?|to host|hosts?|launch)\b[^.।]{0,45}\b(fair|expo|exhibition)\b/i, 5, "an event"],
  ],
  founder: [
    [/শুরু(টা)?[^।]{0,40}(এখন|এখনো|আজ)|(এখন|আজ)[^।]{0,40}শুরু(টা)?/u, 6, "started small, now…"],
    [/(চাকরি|পেশা|ক্যারিয়ার|কর্পোরেট|ডিগ্রি|পড়াশোনা)\s*ছেড়ে/u, 6, "left a job to start"],
    [/ছেড়ে\s+\S+\s*(ব্যবসা|উদ্যোক্তা|খামার|চাষ|উদ্যোগ|কারখানা|দোকান)/u, 5, "left to start a business"],
    [/(শ্রমিক|কৃষক|দিনমজুর|ছাত্র|শিক্ষার্থী|গৃহিণী|প্রকৌশলী|ক্রিকেটার|কারিগর)\s*থেকে/u, 5, "from worker to owner"],
    [/সফল\s+(উদ্যোক্তা|ব্যবসায়ী|নারী|দম্পতি|স্টার্টআপ|কৃষি)|উদ্যোক্তা\s+(হয়ে|হলেন|হওয়ার|হয়েছেন)/u, 6, "successful entrepreneur"],
    [/(সাফল্য|সফলতা|সংগ্রাম|লড়াই|স্বপ্ন)[^।]{0,12}গল্প|গড়ার\s*গল্প|গল্প/u, 4, "a story of…"],
    [/ভাগ্য\s*(বদল|ফিরিয়ে)|জীবন\s*(বদল|বদলে)|বদলে\s*দিয়েছেন|স্বপ্ন\s*(দেখাচ্ছে|পূরণ)/u, 5, "life changed"],
    [/স্টার্টআপ\s*['‘’“”"]|['‘’“”"][^'‘’“”"]{2,30}['‘’“”"][^।]{0,20}স্টার্টআপ|বাংলাদেশি\s+স্টার্টআপ/u, 5, "a named startup"],
    [/(\d+|[০-৯]+)\s*(হাজার|টাকা|লাখ)\S*\s*(থেকে|দিয়ে|নিয়ে|পুঁজি\S*)\s*শুরু|পুঁজি\S*\s*নিয়ে\s*শুরু/u, 6, "started with little money"],
    [/যেভাবে[^।]{0,45}(গড়ল|গড়েছেন|গড়ে|সফল|বদল)|ব্যবসা\s*গড়/u, 6, "how they built it"],
    [/(পণ্য|সাবান|\S+)\s*যাচ্ছে[^।]{0,25}(দেশে|জাপানে|বিদেশে|ইউরোপে|যুক্তরাষ্ট্রে)|হাতে\s*(বানানো|তৈরি)/u, 5, "made here, sold abroad"],
    [/বাংলাদেশি\s*['‘’“”"]/u, 5, "a named Bangladeshi venture"],
    [/(দুই|তিন)\s*(ভাই|বোন|বন্ধু)|এক\s*দম্পতি|দম্পতি/u, 4, "people behind it"],
    [/(কোটি|লাখ)\s*টাকার\s*(ব্যবসা|উদ্যোগ|আয়)/u, 4, "a business of crores"],
    [/(বানাচ্ছেন|গড়ছেন|গড়েছেন|চালাচ্ছেন|গড়ে\s*তুলেছেন)/u, 3, "a person building it"],
    [/\b(quit (his|her|their) job|from scratch|started with|left (his|her|their) job to|journey of|how a .{0,30} (built|turned))\b/i, 6, "success story"],
  ],
  funding: [
    [/\b(win|wins|won|awarded|receives?)\b[^.।]{0,50}\b(fund|grant)\b/i, 8, "wins a fund"],
    [/(raises?|raised|secures?|secured|bags?|lands?|closes)\s+(a\s+)?\$?\s?[\d.,]+\s*(m|b|k|million|billion)?|\$\s?[\d.,]+\s*(million|billion|m|b)\b[^.]{0,30}(round|funding|investment)|\bseed (round|funding|stage)\b|\bseries [a-e]\b|\bpre-seed\b/i, 6, "money raised"],
    [/\$\s?[\d০-৯.,]+\s*(মিলিয়ন|বিলিয়ন)?[^।]{0,25}(সুরক্ষিত|সংগ্রহ|পেল|পেয়েছে|তুলল|তুলেছে)/u, 6, "money raised"],
    [/(startup|startups|স্টার্টআপ|innovation|innovative|ইনোভেশন|entrepreneur|entrepreneurs|উদ্যোক্তা)[^.।]{0,45}(competition|contest|prize|award|challenge|world cup|প্রতিযোগিতা|পুরস্কার)|(competition|contest|challenge|world cup|প্রতিযোগিতা)[^.।]{0,45}(startup|startups|স্টার্টআপ|innovation|ইনোভেশন)/i, 6, "startup competition"],
    [/(invest|investing|investment|commits?|fund|funds|funding|backs?)\b[^.।]{0,45}(startup|startups|স্টার্টআপ)|(startup|startups|স্টার্টআপ)[^.।]{0,45}(বিনিয়োগ|তহবিল|investment|funding)/i, 6, "funding for startups"],
    [/(মিলিয়ন|বিলিয়ন|কোটি|লাখ)[^।]{0,20}(ডলার|টাকা)[^।]{0,20}(তহবিল|বিনিয়োগ)[^।]{0,16}(পেল|পেয়েছে|সংগ্রহ|সুরক্ষিত|জোগাড়)/u, 6, "money raised"],
  ],
};

/** Bangladesh words: a headline with one of these is Bangladesh news, never "International". */
const BD = ["বাংলাদেশ", "ঢাকা", "চট্টগ্রাম", "সিলেট", "রাজশাহী", "খুলনা", "বরিশাল", "রংপুর", "ময়মনসিংহ", "কক্সবাজার", "নারায়ণগঞ্জ", "গাজীপুর", "বিডা", "বেজা", "বেপজা", "বিসিক", "এনবিআর", "ডিএসই", "সিএসই", "বিকাশ", "নগদ", "রবি", "গ্রামীণফোন", "ওয়ালটন", "প্রাণ", "ব্র্যাক", "বেক্সিমকো", "bangladesh", "bangladeshi", "bangladeshis", "dhaka", "chattogram", "chittagong", "sylhet", "bida", "beza", "bepza", "bscic", "bkash", "nagad", "robi", "grameenphone", "walton", "beximco", "=nbr", "=dse", "=bb", "pathao", "daraz", "bangla", "biman", "btrc", "বিটিআরসি", "=govt", "ganges", "গঙ্গা", "পদ্মা", "padma", "বাংলাদেশ ব্যাংক", "=pksf", "=bids"];
/** Foreign countries, world markets, global companies and well-known foreign business people. */
const FOREIGN = ["যুক্তরাষ্ট্র", "মার্কিন", "চীন", "ভারত", "জাপান", "কোরিয়া", "ইউরোপ", "ব্রিটেন", "জার্মান", "ফ্রান্স", "রাশিয়া", "কানাডা", "অস্ট্রেলিয়া", "সিঙ্গাপুর", "পাকিস্তান", "সৌদি", "দুবাই", "তুরস্ক", "ইসরায়েল", "ইরান", "ট্রাম্প", "বাইডেন", "মাস্ক", "ইলন", "এনভিডিয়া", "ওপেনএআই", "অ্যানথ্রপিক", "গুগল", "=মেটা", "অ্যাপল", "অ্যামাজন", "মাইক্রোসফট", "টেসলা", "স্পেসএক্স", "স্যামসাং", "উবার", "ইনটেল", "ইন্টেল", "ওরাকল", "আলিবাবা", "টিকটক", "ডিপমাইন্ড", "হুয়াং", "আল্টম্যান", "জাকারবার্গ", "বেজোস", "বাফেট", "ওয়াল স্ট্রিট", "নাসডাক", "আইএমএফ", "ওয়ার্ল্ড ব্যাংক", "বিশ্বব্যাংক", "ভিয়েতনাম", "ইন্দোনেশিয়া", "মালয়েশিয়া", "থাইল্যান্ড",
  "tata", "টাটা", "ইন্ডিয়া", "air india", "china", "chinese", "india", "indian", "japan", "japanese", "korea", "korean", "europe", "european", "=eu", "=uk", "britain", "british", "germany", "german", "france", "french", "russia", "russian", "canada", "canadian", "brazil", "australia", "singapore", "pakistan", "saudi", "dubai", "turkey", "israel", "iran", "vietnam", "indonesia", "malaysia", "thailand", "american",
  "trump", "biden", "vance", "putin", "=xi", "modi", "macron", "starmer", "carney", "powell", "yellen", "lagarde", "musk", "nvidia", "openai", "anthropic", "google", "alphabet", "=meta", "apple", "amazon", "microsoft", "tesla", "spacex", "samsung", "uber", "intel", "tsmc", "oracle", "softbank", "alibaba", "tencent", "tiktok", "bytedance", "deepmind", "huang", "altman", "zuckerberg", "bezos", "buffett", "nasdaq", "reliance", "perplexity", "netflix", "nike", "shein", "temu", "walmart", "boeing", "airbus", "spotify", "airbnb", "paypal", "stripe", "coinbase", "binance", "shopify", "salesforce", "adobe", "ibm", "cisco", "qualcomm", "=amd", "broadcom", "sony", "toyota", "honda", "volkswagen", "bmw", "starbucks", "disney", "xiaomi", "huawei", "byd", "foxconn", "vance",
  "billionaire", "billionaires", "trillionaire", "richest", "বিলিয়নিয়ার", "wall street", "united states", "u s", "washington", "world bank", "global", "worldwide", "world's", "silicon valley"];
/** Company-money / people words: with a foreign name they make the story "International" even when it is about AI or tech. */
const CORP = ["wealth", "billionaire", "billionaires", "trillionaire", "valuation", "valued", "market value", "market cap", "ipo", "layoff", "layoffs", "cut jobs", "cuts jobs", "ceo", "acquires", "acquisition", "acquire", "merger", "lawsuit", "antitrust", "shares", "stock", "stocks", "revenue", "loss", "losses", "lenders", "debt", "tariff", "tariffs", "trillion", "billion", "rival", "rivals", "bn", "senate", "congress", "legislation", "sanctions", "countermeasures", "ban", "বিলিয়ন", "ট্রিলিয়ন", "ধনী", "সম্পদ", "মূল্যমান", "ছাঁটাই", "অধিগ্রহণ", "শেয়ার", "আইপিও", "সিইও", "বিলিয়নিয়ার", "রাজস্ব", "ক্ষতি", "শুল্ক", "প্রতিদ্বন্দ্বী"];

/** the section of the web address (second part of Prothom Alo style links) points to a topic */
const SUB: Record<string, string> = { "world-business": "international", bank: "business", economics: "business", industry: "business", "stock-market": "business", employment: "opportunity", "chakri-news": "opportunity", health: "lifestyle", travel: "lifestyle", shopping: "lifestyle", fashion: "lifestyle", recipe: "lifestyle", horoscope: "lifestyle", style: "lifestyle" };
/** Prothom Alo "উদ্যোক্তা" section (the collector keeps only the first 60 characters of the encoded section, so it may arrive cut) */
const isEntrepreneurSection = (raw: string): boolean => { let d = raw; try { d = decodeURIComponent(raw); } catch { /* cut in the middle of a character */ } return /^%E0%A6%89%E0%A6%A6%E0%A7%8D%E0%A6%AF%E0%A7%8B%E0%A6%95/i.test(raw) || d.startsWith("উদ্যোক"); };
/** When two topics score the same, the one earlier in this list wins. */
const TIE = ["events", "opportunity", "funding", "guide", "interview", "lifestyle", "tech", "international", "business", "market", "founder"];

const toks = (t: string) => (String(t || "").toLowerCase().normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) || []);
function hits(kw: string[], tokens: string[], flat: string): string[] {
  const out: string[] = [];
  for (const k of kw) {
    if (k.includes(" ")) { if ((" " + flat + " ").includes(" " + k + " ") || flat.includes(k)) out.push(k); continue; }
    if (k.startsWith("=")) { const w = k.slice(1); if (tokens.includes(w)) out.push(w); continue; }
    if (/^[a-z]/.test(k)) { if (tokens.some((t) => t === k || t === k + "s" || t === k + "es")) out.push(k); continue; }
    if (tokens.some((t) => t.startsWith(k))) out.push(k);
  }
  return out;
}

export function pickTopic(i: { title?: string; keywords?: string; text?: string; subsection?: string | null; sourceTopic?: string | null }, valid: string[]): TopicPick {
  const title = String(i.title || ""), body = String(i.text || "").slice(0, 900);
  const T = toks(title), K = toks(i.keywords || ""), B = toks(body), B4 = toks(body.slice(0, 400));
  const tf = " " + T.join(" ") + " ", kf = " " + K.join(" ") + " ", bf = " " + B.join(" ") + " ", b4f = " " + B4.join(" ") + " ";
  const score: Record<string, number> = {}, why: Record<string, string[]> = {};
  const add = (id: string, s: number, w: string[]) => { if (!valid.includes(id) || s <= 0) return; score[id] = (score[id] || 0) + s; why[id] = Array.from(new Set([...(why[id] || []), ...w])).slice(0, 4); };
  for (const id of Object.keys(KW)) {
    const ht = hits(KW[id], T, tf), hk = hits(KW[id], K, kf), hb = hits(KW[id], B, bf);
    add(id, ht.length * 3 + hk.length * 2 + Math.min(hb.length, 4), [...ht, ...hk, ...hb]);
  }
  for (const id of Object.keys(PAT)) {
    let s = 0; const w: string[] = [];
    for (const [re, wt, label] of PAT[id]) {
      if (re.test(title)) { s += wt; w.push(label); } else if (re.test(body)) { s += 1; w.push(label); }
    }
    add(id, Math.min(s, 12), w);
  }
  // International: a foreign company / country / person with no Bangladesh word in the headline
  const bdT = hits(BD, T, tf).length, bdB = hits(BD, B4, b4f).length;
  const fT = hits(FOREIGN, T, tf), fB = hits(FOREIGN, B4, b4f);
  if (/\b(US|USA|U\.S\.)\b/.test(title)) fT.push("US");
  if (bdT === 0 && (fT.length > 0 || fB.length >= 2)) {
    let s = fT.length > 0 ? 3 + Math.min(fT.length - 1, 2) * 2 : 1;
    s += Math.min(fB.length, 2) * 0.5;
    if (bdB >= 5) s *= 0.5;
    const corp = hits(CORP, T, tf).length + hits(CORP, B4, b4f).length > 0;
    if (corp && fT.length > 0) s += 2;
    add("international", s, [...fT, ...fB].slice(0, 3).map((x) => "foreign: " + x));
  }
  const sub = i.subsection ? (SUB[String(i.subsection).toLowerCase()] || "") : "";
  const src = i.sourceTopic && valid.includes(i.sourceTopic) ? i.sourceTopic : "";
  const total: Record<string, number> = { ...score };
  const entre = !!i.subsection && isEntrepreneurSection(String(i.subsection));
  if (entre && valid.includes("founder")) total.founder = (total.founder || 0) + 6;
  else if (sub && valid.includes(sub)) total[sub] = (total[sub] || 0) + 2.5;
  if (src) total[src] = (total[src] || 0) + 2.5;
  // a job-section / job-source bonus only counts when the headline really looks like a job, exam or study notice (not an age-limit protest, a hunger strike, odd office rules…)
  const jobish = /নিয়োগ|চাকরি[^।]{0,14}সুযোগ|সুযোগ[^।]{0,14}চাকরি|পদে|পদ\s*[০-৯0-9]|আবেদন|বিজ্ঞপ্তি|সময়সূচি|প্রিলি|বিসিএস|ভর্তি|প্রশিক্ষণ|ইন্টার্ন|বৃত্তি|স্কলারশিপ|ক্যারিয়ার|ফলাফল|\b(jobs?|recruit\w*|vacanc\w*|hiring|apply|internship|scholarship|career|careers)\b/iu.test(title);
  if (!jobish) { if (sub === "opportunity") total.opportunity = (total.opportunity || 0) - 2.5; if (src === "opportunity") total.opportunity = (total.opportunity || 0) - 2.5; }
  let best = "", bs = 0;
  for (const id of TIE) { const s = total[id] || 0; if (s > bs) { best = id; bs = s; } }
  const content = best ? score[best] || 0 : 0;
  if (best && (content >= 3 || bs >= 5)) {
    const w = why[best] || []; const bits = [w.length ? "words: " + w.join(", ") : "", entre && best === "founder" ? "section of the link (entrepreneur)" : sub === best ? "section of the link" : "", src === best ? "default for this source" : ""].filter(Boolean);
    return { id: best, fit: "good", why: bits.join(" · ") };
  }
  const fallback = src || (sub && valid.includes(sub) ? sub : "") || (valid.includes("business") ? "business" : valid[0] || "business");
  return { id: fallback, fit: "weak", why: src ? "no clear match — this source's default topic" : "no clear match — please check the topic" };
}
