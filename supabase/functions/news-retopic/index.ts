// Voice of Startup Bangladesh — news-retopic (Supabase Edge Function)
// Re-checks the TOPIC of stories that were published automatically, with the current topic.ts, and (only when told to) corrects the wrong ones.
//   {"mode":"dry"}   -> compares and writes the proposed changes to topic_retopic_log (applied=false). Changes nothing on the site.
//   {"mode":"apply"} -> applies the proposed changes that are still valid (the story still has the old topic) and marks them applied.
//   {"mode":"undo"}  -> puts back the old topic of every applied change.
// Never touches articles written or published by hand (only stories linked from news_inbox.auto_post_id), and skips a story whose topic a person
// changed after publishing (its stored draft topic differs from the story's topic).
// Callers: x-cron-secret (news_secret_ok) or the signed-in owner. Not scheduled.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { pickTopic } from "./topic.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!, KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ADMIN_EMAIL = "rakib@voiceofstartup.bd", ADMIN_ID = "c9c7d62e-08ee-4b0b-a3d8-572b7ac66d38";
const ORIGINS = ["https://www.voiceofstartup.bd", "https://voiceofstartup.bd"];
const TOPICS = ["funding", "founder", "business", "opportunity", "tech", "market", "events", "guide", "international", "interview", "lifestyle"];
const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": ORIGINS.includes(req.headers.get("origin") || "") ? req.headers.get("origin")! : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, content-type, x-cron-secret, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin",
});
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });
const plain = (s: string) => String(s || "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, " ").replace(/[#*_>`|]/g, " ").replace(/\s+/g, " ").trim();
const dec = (v: string) => { try { return decodeURIComponent(v); } catch { return v; } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
  if (req.method !== "POST") return json(req, { ok: false, error: "POST only" }, 405);
  const db = createClient(URL_, KEY, { auth: { persistSession: false } });
  let allowed = false;
  const cs = req.headers.get("x-cron-secret") || "";
  if (cs) { const { data } = await db.rpc("news_secret_ok", { p: cs }); allowed = data === true; }
  if (!allowed) {
    const tok = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (tok) { const { data: u } = await db.auth.getUser(tok); const user = u?.user; if (user && (user.email || "").toLowerCase() === ADMIN_EMAIL && user.id === ADMIN_ID) allowed = true; }
  }
  if (!allowed) return json(req, { ok: false, error: "not allowed" }, 403);
  let body: { mode?: string } = {}; try { body = await req.json(); } catch { /* none */ }
  const mode = body.mode === "apply" ? "apply" : body.mode === "undo" ? "undo" : "dry";

  if (mode === "undo") {
    const { data: rows } = await db.from("topic_retopic_log").select("id,post_id,old_category,new_category").eq("applied", true).limit(5000);
    let n = 0;
    for (const r of rows || []) {
      const { error } = await db.from("posts").update({ category: r.old_category }).eq("id", r.post_id).eq("category", r.new_category);
      if (!error) { n++; await db.from("topic_retopic_log").update({ applied: false, applied_at: null }).eq("id", r.id); }
    }
    return json(req, { ok: true, mode, undone: n });
  }

  if (mode === "apply") {
    const { data: rows } = await db.from("topic_retopic_log").select("id,post_id,old_category,new_category").eq("applied", false).limit(5000);
    let n = 0, skipped = 0; const by: Record<string, number> = {};
    for (const r of rows || []) {
      if (!TOPICS.includes(r.new_category)) { skipped++; continue; }
      const { data: up, error } = await db.from("posts").update({ category: r.new_category }).eq("id", r.post_id).eq("category", r.old_category).select("id");
      if (!error && up && up.length) { n++; by[r.old_category + " → " + r.new_category] = (by[r.old_category + " → " + r.new_category] || 0) + 1; await db.from("topic_retopic_log").update({ applied: true, applied_at: new Date().toISOString() }).eq("id", r.id); } else skipped++;
    }
    return json(req, { ok: true, mode, applied: n, skipped, by });
  }

  // dry run
  const { data: srcs } = await db.from("news_sources").select("section,topic");
  const srcTopic = new Map<string, string>(); (srcs || []).forEach((s: { section: string; topic: string | null }) => { if (s.topic) srcTopic.set(s.section, s.topic); });
  await db.from("topic_retopic_log").delete().eq("applied", false);
  const found: Array<Record<string, unknown>> = []; let seen = 0, kept = 0, humanChanged = 0; const by: Record<string, number> = {};
  const PAGE = 200;
  for (let from = 0; ; from += PAGE) {
    const { data: inb, error } = await db.from("news_inbox").select("id,section,subsection,title,keywords,draft,auto_post_id").not("auto_post_id", "is", null).order("created_at", { ascending: true }).range(from, from + PAGE - 1);
    if (error) return json(req, { ok: false, error: error.message }, 500);
    if (!inb || !inb.length) break;
    const ids = inb.map((r: { auto_post_id: string }) => r.auto_post_id);
    const { data: ps } = await db.from("posts").select("id,category,title_bn,title_en,body_bn,body_en,auto_translated_bn,auto_translated_en,status").in("id", ids);
    const pm = new Map<string, Record<string, unknown>>(); (ps || []).forEach((p: Record<string, unknown>) => pm.set(p.id as string, p));
    for (const r of inb) {
      const p = pm.get(r.auto_post_id); if (!p) continue; seen++;
      const d = (r.draft || {}) as { category?: string; markdown?: string; excerpt?: string };
      if (d.category && d.category !== p.category) { humanChanged++; continue; }
      const origEn = p.auto_translated_bn === true; // English original, Bangla is the machine copy
      const text = plain(d.markdown || d.excerpt || (origEn ? (p.body_en as string) : (p.body_bn as string)) || (p.body_bn as string) || (p.body_en as string) || "");
      const title = r.title || (origEn ? (p.title_en as string) : (p.title_bn as string)) || (p.title_bn as string) || (p.title_en as string) || "";
      const tp = pickTopic({ title, keywords: r.keywords || "", text, subsection: r.subsection ? dec(r.subsection) : null, sourceTopic: srcTopic.get(r.section || "") || null }, TOPICS);
      if (tp.id === p.category) { kept++; continue; }
      by[p.category + " → " + tp.id] = (by[p.category + " → " + tp.id] || 0) + 1;
      found.push({ post_id: p.id, old_category: p.category, new_category: tp.id, fit: tp.fit, why: String(tp.why).slice(0, 200), title: String(title).slice(0, 160) });
    }
    if (inb.length < PAGE) break;
  }
  for (let i = 0; i < found.length; i += 200) await db.from("topic_retopic_log").insert(found.slice(i, i + 200));
  return json(req, { ok: true, mode, checked: seen, unchanged: kept, skipped_changed_by_a_person: humanChanged, proposed: found.length, by });
});
