#!/usr/bin/env node
/* Reads the public issue list and says which issues still need a PDF / page pictures. Prints GitHub outputs: todo=true|false, prune=true|false. */
const fs = require("fs");
const { rpc, todoFrom } = require("./common.cjs");
(async () => {
  const list = await rpc("epaper_list", {});
  let todo = todoFrom(list);
  // with the upload token the job also asks for TODAY'S DRAFT (the PDF is made before the issue goes live at 08:00)
  if (process.env.FN_URL && process.env.BACKUP_TOKEN) {
    const r = await fetch(`${process.env.FN_URL}?a=todo`, { method: "POST", headers: { "x-backup-token": process.env.BACKUP_TOKEN } });
    if (r.ok) todo = (await r.json()).dates || []; else console.error(`todo from the edge function failed: HTTP ${r.status} (using the public list)`);
    const e = await fetch(`${process.env.FN_URL}?a=todo&lang=en`, { method: "POST", headers: { "x-backup-token": process.env.BACKUP_TOKEN } });   // the English edition
    if (e.ok) todo = todo.concat(((await e.json()).dates || []).map((d) => d + " (English)")); else console.error(`English todo failed: HTTP ${e.status}`);
  }
  const prune = (list || []).some((r) => r.lock && (r.pdf || r.imgs));
  console.log(`issues=${(list || []).length} todo=${todo.join(",") || "-"} prune=${prune}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `todo=${todo.length ? "true" : "false"}\nprune=${prune}\n`);
})().catch((e) => { console.error("SYNC FAILED:", e.message); process.exit(1); });
