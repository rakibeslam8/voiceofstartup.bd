/* Shared helpers for the e-paper file job (sync.cjs, build.cjs). Reads the public site settings from js/config.js and calls the PUBLIC database
   functions with the public anon key (the same data any visitor can read). No secrets here: the upload token comes from the environment. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.resolve(__dirname, "..", "..");
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), sandbox);
const C = sandbox.window.VOSB;
const SB_URL = (C.supabase.url || "").replace(/\/+$/, ""), SB_KEY = C.supabase.anonKey;
async function rpc(name, args) {
  const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { apikey: SB_KEY, Authorization: "Bearer " + SB_KEY, "Content-Type": "application/json" }, body: JSON.stringify(args || {}) });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
}
/* issues that still need their files: live, free window (not locked), and no PDF / fewer than 8 pictures / files older than the last edit */
function todoFrom(list) {
  return (list || []).filter((r) => !r.lock && (!r.pdf || (r.imgs || 0) < 8 || (r.made || 0) < (r.ver || 0))).map((r) => r.d).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
}
module.exports = { ROOT, C, SB_URL, SB_KEY, rpc, todoFrom };
