#!/usr/bin/env node
/* Reads the public issue list and says which issues still need a PDF / page pictures. Prints GitHub outputs: todo=true|false, prune=true|false. */
const fs = require("fs");
const { rpc, todoFrom } = require("./common.cjs");
(async () => {
  const list = await rpc("epaper_list", {});
  const todo = todoFrom(list);
  const prune = (list || []).some((r) => r.lock && (r.pdf || r.imgs));
  console.log(`issues=${(list || []).length} todo=${todo.join(",") || "-"} prune=${prune}`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `todo=${todo.length ? "true" : "false"}\nprune=${prune}\n`);
})().catch((e) => { console.error("SYNC FAILED:", e.message); process.exit(1); });
