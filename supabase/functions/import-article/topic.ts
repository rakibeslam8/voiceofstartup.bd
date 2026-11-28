// Picks the article topic (js/config.js -> categories) for a story, with no AI: weighted keyword matching on the headline, the
// publisher's own keywords, the web-address section and the first part of the text, plus a default topic per source.
// Used by news-prepare (ready drafts) and import-article ("Import from a link"). Keep both copies identical.
// Topic ids: funding founder business opportunity tech market events guide international interview lifestyle
// Word rules: a plain word matches a word that STARTS with it (Bangla endings like -র, -ে, -গুলো are fine);
//             "=word" must match the whole word; a phrase with a space is matched as text.
export type TopicPick = { id: string; fit: "good" | "weak"; why: string };

const KW: Record<string, string[]> = {
  funding: ["ফান্ডিং", "তহবিল সংগ্রহ", "বিনিয়োগ পেল", "বিনিয়োগ সংগ্রহ", "সিরিজ এ", "সিরিজ বি", "সিড রাউন্ড", "প্রি-সিড", "ভেঞ্চার", "=ভিসি", "অনুদান", "গ্রান্ট", "পিচ", "স্টার্টআপ প্রতিযোগিতা", "funding", "raises", "raised", "series a", "series b", "seed round", "pre-seed", "venture", "grant", "pitch", "accelerator"],
  founder: ["প্রতিষ্ঠাতা", "সহপ্রতিষ্ঠাতা", "উদ্যোক্তা", "সফল উদ্যোক্তা", "সাফল্যের গল্প", "সফলতার গল্প", "শূন্য থেকে", "=সিইও", "founder", "co-founder", "entrepreneur", "success story"],
  business: ["ব্যাংক", "সুদহার", "ঋণ", "রপ্তানি", "আমদানি", "শুল্ক", "=কর", "এনবিআর", "রাজস্ব", "বাজেট", "অর্থনীতি", "অর্থনৈতিক", "বিনিয়োগ", "বিডা", "বেজা", "বেপজা", "বিসিক", "শেয়ারবাজার", "পুঁজিবাজার", "ডিএসই", "রিজার্ভ", "ডলার", "মূল্যস্ফীতি", "অর্থমন্ত্রী", "বাণিজ্য", "শিল্প", "কারখানা", "পোশাক", "এলসি", "নীতিমালা", "প্রজ্ঞাপন", "গভর্নর", "মুদ্রা", "tax", "budget", "export", "import", "bank", "policy", "investment", "bida", "beza", "bepza", "bscic", "stock market", "economy"],
  opportunity: ["চাকরি", "নিয়োগ", "বিজ্ঞপ্তি", "আবেদন", "ইন্টার্ন", "ক্যারিয়ার", "বৃত্তি", "ফেলোশিপ", "স্কলারশিপ", "প্রশিক্ষণ", "শিক্ষানবিস", "পদে", "job", "jobs", "hiring", "vacancy", "apply", "scholarship", "fellowship", "internship", "career", "recruitment"],
  tech: ["প্রযুক্তি", "=এআই", "কৃত্রিম বুদ্ধিমত্তা", "সফটওয়্যার", "অ্যাপ", "ডিজিটাল", "সাইবার", "ইন্টারনেট", "ফিনটেক", "স্মার্টফোন", "ক্লাউড", "রোবট", "চ্যাটজিপিটি", "ব্লকচেইন", "ক্রিপ্টো", "ই-কমার্স", "এডটেক", "এগ্রিটেক", "স্পেসএক্স", "ওপেনএআই", "=ai", "tech", "technology", "software", "digital", "cyber", "saas", "fintech", "chatgpt", "blockchain", "crypto", "openai"],
  market: ["বাজার", "দাম", "মূল্য", "সোনার", "ভরি", "পণ্য", "ভোক্তা", "বিক্রি", "বিক্রয়", "জরিপ", "প্রতিবেদন", "প্রবৃদ্ধি", "ট্রেন্ড", "চাহিদা", "সরবরাহ", "খুচরা", "পাইকারি", "মোটরসাইকেল", "গাড়ি", "market", "price", "prices", "demand", "survey", "growth", "trend", "retail"],
  events: ["সম্মেলন", "সামিট", "মেলা", "কর্মশালা", "ওয়ার্কশপ", "সেমিনার", "প্রদর্শনী", "বুটক্যাম্প", "হ্যাকাথন", "summit", "conference", "expo", "workshop", "seminar", "bootcamp", "hackathon", "webinar"],
  guide: ["কীভাবে", "যেভাবে", "গাইড", "টিপস", "ধাপে ধাপে", "জেনে নিন", "করণীয়", "পদ্ধতি", "how to", "guide", "tips", "checklist", "tutorial"],
  international: ["ইউনিকর্ন", "সিলিকন ভ্যালি", "বৈশ্বিক", "বিশ্ব বাণিজ্য", "বিশ্ববাজার", "global", "unicorn", "silicon valley", "y combinator", "softbank", "sequoia"],
  interview: ["সাক্ষাৎকার", "মুখোমুখি", "মতামত", "interview", "op-ed", "opinion"],
  lifestyle: ["রেসিপি", "রান্না", "খাবার", "খাদ্যাভ্যাস", "স্বাস্থ্য", "ডায়াবেটিস", "ফ্যাটি লিভার", "ওজন", "ব্যায়াম", "ত্বক", "চুল", "রূপচর্চা", "ফ্যাশন", "পোশাকের ফ্যাশন", "সাজ", "ভ্রমণ", "বেড়ানো", "পর্যটন", "রাশিফল", "রাশি", "বিয়ে", "তারকা", "ছুটির দিনে", "মানুষের গল্প", "জীবনের গল্প", "কেনাকাটা", "সংসার", "সন্তান", "শিশু", "ঘুম", "মানসিক", "recipe", "health", "diet", "travel", "fashion", "horoscope", "wedding", "beauty", "fitness"],
};
/** the section of the web address (second part of Prothom Alo style links) points to a topic */
const SUB: Record<string, string> = { "world-business": "international", bank: "business", economics: "business", industry: "business", "stock-market": "business", employment: "opportunity", "chakri-news": "opportunity", health: "lifestyle", travel: "lifestyle", shopping: "lifestyle", fashion: "lifestyle", recipe: "lifestyle", horoscope: "lifestyle", style: "lifestyle" };

const toks = (t: string) => (String(t || "").toLowerCase().normalize("NFC").match(/[\p{L}\p{M}\p{N}]+/gu) || []);
function hits(kw: string[], tokens: string[], flat: string): string[] {
  const out: string[] = [];
  for (const k of kw) {
    if (k.includes(" ")) { if (flat.includes(k)) out.push(k); continue; }
    if (k.startsWith("=")) { const w = k.slice(1); if (tokens.includes(w)) out.push(w); continue; }
    if (tokens.some((t) => t.startsWith(k))) out.push(k);
  }
  return out;
}

export function pickTopic(i: { title?: string; keywords?: string; text?: string; subsection?: string | null; sourceTopic?: string | null }, valid: string[]): TopicPick {
  const T = toks(i.title || ""), K = toks(i.keywords || ""), B = toks((i.text || "").slice(0, 900));
  const tf = " " + T.join(" ") + " ", kf = " " + K.join(" ") + " ", bf = " " + B.join(" ") + " ";
  const score: Record<string, number> = {}, why: Record<string, string[]> = {};
  for (const id of Object.keys(KW)) {
    if (!valid.includes(id)) continue;
    const ht = hits(KW[id], T, tf), hk = hits(KW[id], K, kf), hb = hits(KW[id], B, bf);
    const s = ht.length * 3 + hk.length * 2 + Math.min(hb.length, 4);
    if (s > 0) { score[id] = s; why[id] = Array.from(new Set([...ht, ...hk, ...hb])).slice(0, 4); }
  }
  const sub = i.subsection ? (SUB[String(i.subsection).toLowerCase()] || "") : "";
  const src = i.sourceTopic && valid.includes(i.sourceTopic) ? i.sourceTopic : "";
  const total: Record<string, number> = { ...score };
  if (sub && valid.includes(sub)) total[sub] = (total[sub] || 0) + 2.5;
  if (src) total[src] = (total[src] || 0) + 2.5;
  let best = "", bs = 0;
  for (const [id, s] of Object.entries(total)) if (s > bs) { best = id; bs = s; }
  const content = best ? score[best] || 0 : 0;
  if (best && (content >= 3 || bs >= 5)) {
    const w = why[best] || []; const bits = [w.length ? "words: " + w.join(", ") : "", sub === best ? "section of the link" : "", src === best ? "default for this source" : ""].filter(Boolean);
    return { id: best, fit: "good", why: bits.join(" · ") };
  }
  const fallback = src || (sub && valid.includes(sub) ? sub : "") || (valid.includes("business") ? "business" : valid[0] || "business");
  return { id: fallback, fit: "weak", why: src ? "no clear match — this source's default topic" : "no clear match — please check the topic" };
}
