#!/usr/bin/env node
/* Voice of Startup Bangladesh — translation worker (run by .github/workflows/translate.yml every 15 minutes).
 * Asks the edge function "translate-queue" which auto-published articles still miss Bangla or English, translates them with the SAME translator
 * code as the admin editor (js/translate.js: Google web translator, MyMemory as second choice), checks the result and hands it back to be saved.
 * No paid API, no API key. If a translator is busy (HTTP 429) it waits and tries again; an article that cannot be finished is left alone
 * and tried again at the next run (after 6 failed tries it waits for the owner: Admin -> News inbox -> Translation -> "Try failed again").
 * Env: FN_URL, TRANSLATE_TOKEN; optional BATCH (articles per request, default 3), BUDGET_MIN (minutes, default 12), MAX_POSTS (default 30).
 * Exit code: 0 normally; 1 only when there was work and NOTHING could be translated (so the run turns red in GitHub). */
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const TR = require(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "js", "translate.js"));

const FN_URL = process.env.FN_URL, TOKEN = process.env.TRANSLATE_TOKEN;
if (!FN_URL || !TOKEN) { console.error("FN_URL and TRANSLATE_TOKEN are required"); process.exit(1); }
const BATCH = Math.max(1, Math.min(+process.env.BATCH || 3, 10));
const BUDGET = (+process.env.BUDGET_MIN || 12) * 60e3;
const MAX_POSTS = +process.env.MAX_POSTS || 30;
const T0 = Date.now(), STARTED = new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

/* ---- calls to the edge function ---- */
async function api(body, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(FN_URL, { method: "POST", headers: { "content-type": "application/json", "x-translate-token": TOKEN }, body: JSON.stringify(body) });
      const txt = await res.text();
      let j; try { j = JSON.parse(txt); } catch { j = { ok: false, error: txt.slice(0, 200) }; }
      if (res.status === 403) throw Object.assign(new Error("The token was refused (HTTP 403). Check the repository secret TRANSLATE_TOKEN."), { fatal: true });
      if (res.status >= 500 && i < tries - 1) { await sleep(3000 * (i + 1)); continue; }
      return { status: res.status, ...j };
    } catch (e) { if (e.fatal) throw e; last = e; await sleep(3000 * (i + 1)); }
  }
  throw last || new Error("edge function not reachable");
}

/* ---- polite fetch for the translators: spaced out, waits and retries when they say "too many requests" ---- */
let lastCall = 0, blocked429 = 0, okCalls = 0;
const stats = { google: 0, mymemory: 0 };
async function politeFetch(url, init) {
  const wait = 600 - (Date.now() - lastCall); if (wait > 0) await sleep(wait);
  let res;
  for (let i = 0; i < 4; i++) {
    lastCall = Date.now();
    try { res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) }); }
    catch (e) { if (i === 3) throw e; await sleep(2000 * (i + 1)); continue; }
    if (res.status === 429 || res.status >= 500) { blocked429++; if (i < 3) { await sleep([4000, 10000, 25000][i]); continue; } }
    break;
  }
  if (res.ok) { okCalls++; stats[/mymemory/.test(url) ? "mymemory" : "google"]++; }
  return res;
}
const opts = { fetch: politeFetch };

/* ---- what is missing ---- */
const bnN = (t) => (String(t || "").match(/[ঀ-৿]/g) || []).length;
const enN = (t) => (String(t || "").match(/[A-Za-z]/g) || []).length;
const has = (t) => String(t || "").trim().length > 0;
// is this text in the wrong language (or empty) for a field that must be `tgt`?
function wrong(tgt, t) {
  if (!has(t)) return true;
  const b = bnN(t), e = enN(t);
  if (tgt === "en") return b >= 12 || (b > 0 && b > e * 0.2);
  return e >= 12 && b < 0.2 * (b + e);
}
const looksOk = (tgt, t, min) => { t = String(t || "").trim(); if (!t) return false; const b = bnN(t), e = enN(t); return tgt === "en" ? e >= min && b <= Math.max(2, Math.floor(e * 0.05)) : b >= min && b >= (b + e) * 0.5; };
const FIELDS = ["title", "excerpt", "body"];

async function doPost(p) {
  const out = {};
  const notes = [];
  // which direction? decide per field from what exists
  for (const tgt of ["en", "bn"]) {
    const src = tgt === "en" ? "bn" : "en";
    for (const f of FIELDS) {
      const s = p[`${f}_${src}`], t = p[`${f}_${tgt}`];
      if (!has(s) || !wrong(tgt, t)) continue;
      if (wrong(src, s)) continue;   // the "source" is not in the source language either: leave it for a person
      let r;
      if (f === "title") r = await TR.headline(s, src, tgt, opts);
      else if (f === "excerpt") r = (await TR.title(s, src, tgt, opts)).slice(0, 300);
      else r = await TR.markdown(s, src, tgt, opts);
      if (!looksOk(tgt, r, f === "body" ? 20 : 3)) throw new Error(`${f} came back in the wrong language`);
      if (f === "body" && r.length < s.length * 0.25) throw new Error("body came back far too short");
      out[`${f}_${tgt}`] = r;
    }
    // picture description (alt text)
    const sAlt = p[`image_alt_${src}`] || (src === "bn" ? (bnN(p.image_alt) ? p.image_alt : "") : (enN(p.image_alt) && !bnN(p.image_alt) ? p.image_alt : ""));
    const tAlt = p[`image_alt_${tgt}`];
    if (has(sAlt) && (!has(tAlt) || (tgt === "en" ? bnN(tAlt) > 0 : bnN(tAlt) === 0 && enN(tAlt) >= 3))) {
      try { const r = String(await TR.title(sAlt, src, tgt, opts)).slice(0, 160); if (looksOk(tgt, r, 3)) out[`image_alt_${tgt}`] = r; } catch { /* the picture description is optional */ }
    }
  }
  return out;
}

async function main() {
  let done = 0, failed = 0, seen = new Set(), consecutiveFail = 0, note = "", aborted = false;
  try {
    outer: while (Date.now() - T0 < BUDGET && done + failed < MAX_POSTS) {
      const q = await api({ op: "next", n: BATCH });
      if (!q.ok) throw new Error("Could not ask for work: " + (q.error || q.status));
      const posts = (q.posts || []).filter((p) => !seen.has(p.id));
      if (!posts.length) break;
      for (const p of posts) {
        if (Date.now() - T0 >= BUDGET) break outer;
        seen.add(p.id);
        try {
          const fields = await doPost(p);
          if (!Object.keys(fields).length) throw new Error("nothing to translate (both languages look wrong)");
          const r = await api({ op: "save", id: p.id, fields, engine: "web" });
          if (!r.ok) throw new Error("save refused: " + r.error);
          done++; consecutiveFail = 0; log(`OK   ${p.slug}  [${Object.keys(fields).join(", ")}]`);
        } catch (e) {
          failed++; consecutiveFail++;
          log(`FAIL ${p.slug}: ${e.message}`);
          await api({ op: "fail", id: p.id, note: String(e.message || e) }).catch(() => {});
          if (consecutiveFail >= 4 && done === 0) { note = "Stopped early: the translators did not answer (" + String(e.message).slice(0, 120) + ")"; aborted = true; break outer; }
        }
      }
    }
  } catch (e) { note = String(e.message || e).slice(0, 300); aborted = true; log("ERROR", note); if (e.fatal) { process.exitCode = 1; return; } }

  const engine = `google ${stats.google} / mymemory ${stats.mymemory}` + (blocked429 ? ` / waits ${blocked429}` : "");
  if (!note && !done && !failed) note = "Nothing waiting.";
  log(`Done: ${done} translated, ${failed} failed. ${engine}. ${note}`);
  // one line in the run log (not for the idle "nothing waiting" runs, to keep the log meaningful: only every run that did something or failed)
  if (done || failed || aborted) await api({ op: "run", worker: "github", engine, done, failed, note, started_at: STARTED }).catch((e) => log("run log failed:", e.message));
  else await api({ op: "run", worker: "github", engine: "", done: 0, failed: 0, note, started_at: STARTED }).catch(() => {});
  if (failed && !done) process.exitCode = 1;
}
main();
