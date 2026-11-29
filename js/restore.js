/* Voice of Startup Bangladesh — /restore : open an encrypted weekly backup without logging in. Needs the private key file made in Admin → Backup. */
(function () {
  "use strict";
  var BASE = "https://raw.githubusercontent.com/rakibeslam8/voiceofstartup.bd/backups/";
  var app = document.getElementById("rs-app"), BK = window.VOSB_BK;
  var key = null, list = null, fl = [], listErr = "", opened = null;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) { try { return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }) + " (BD)"; } catch (e) { return iso || ""; } }
  function size(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(b / 1024)) + " KB"; }
  function note(msg, kind) { var n = document.getElementById("rs-note"); if (n) n.innerHTML = msg ? '<p class="msg ' + (kind || "info") + '" role="status">' + esc(msg) + "</p>" : ""; }

  async function loadList() {
    try {
      var r = await fetch(BASE + "index.json?t=" + Date.now());
      if (!r.ok) throw new Error(r.status === 404 ? "No backup has been saved yet." : "HTTP " + r.status);
      var ix = await r.json(); list = ix.backups || []; fl = ix.files || [];
    } catch (e) { list = []; fl = []; listErr = (/load failed|failed to fetch|networkerror/i.test(e.message || "") ? "Could not reach GitHub (" + e.message + "). Check the internet connection and press “Try again”." : e.message) || "Could not load the list."; }
  }
  function readText(file) { return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(String(fr.result)); }; fr.onerror = function () { rej(new Error("Could not read the file.")); }; fr.readAsText(file); }); }

  function draw() {
    if (opened) return drawResult();
    app.innerHTML = '<div id="rs-note"></div>' +
      '<section class="card"><h2>1 · Your key file</h2><p class="muted">The file you downloaded when you pressed “Create backup key” (named like <b>vosb-backup-KEY-…json</b>). Without it nobody — not even us — can open a backup.</p>' +
      '<input type="file" id="rs-key" accept=".json,application/json" aria-label="Backup key file">' + (key ? '<p class="msg ok">Key loaded · ID ' + esc(key.kid) + "</p>" : "") + "</section>" +
      '<section class="card"><h2>2 · Choose a backup</h2>' + (list === null ? "<p>Loading the list…</p>" : list.length ? '<div class="tw"><table><thead><tr><th>Saved</th><th class="n">Rows</th><th class="n">Size</th><th></th></tr></thead><tbody>' +
        list.map(function (b, i) { return "<tr><td>" + esc(when(b.created)) + (b.skipped && b.skipped.length ? ' <span class="muted">· skipped: ' + esc(b.skipped.join(", ")) + "</span>" : "") + '</td><td class="n">' + Number(b.rows || 0).toLocaleString("en-IN") + '</td><td class="n">' + size(b.bytes || 0) + '</td><td><div class="row row0"><button class="b b-orange b-sm" data-open="' + i + '"' + (key ? "" : " disabled") + '>Open</button><a class="b b-sm" href="' + esc(BASE + b.file) + '" download>Encrypted file</a></div></td></tr>'; }).join("") + "</tbody></table></div>"
        : '<p class="msg info">' + esc(listErr || "No backups found yet.") + '</p><button class="b b-sm" id="rs-retry">Try again</button>') +
      '<p class="muted">Or open an encrypted file you saved earlier:</p><input type="file" id="rs-file" accept=".json,application/json" aria-label="Encrypted backup file"' + (key ? "" : " disabled") + ">" + (key ? "" : '<p class="muted">Load your key file first.</p>') + "</section>" +
      (fl.length ? '<section class="card"><h2>3 · Pictures &amp; files</h2><p class="muted">Article pictures, company logos, documents and profile photos — one copy per week, locked with the same key. A big copy is split into parts (each part is its own ZIP — download every part).</p><div class="tw"><table><thead><tr><th>Saved</th><th class="n">Files</th><th class="n">Size</th><th></th></tr></thead><tbody>' +
        fl.map(function (f, i) { return "<tr><td>" + esc(when(f.created)) + (f.of > 1 ? ' <span class="muted">· part ' + f.part + " of " + f.of + "</span>" : "") + '</td><td class="n">' + Number(f.count || 0).toLocaleString("en-IN") + '</td><td class="n">' + size(f.bytes || 0) + '</td><td><div class="row row0"><button class="b b-orange b-sm" data-zip="' + i + '"' + (key ? "" : " disabled") + '>Unlock &amp; download ZIP</button><a class="b b-sm" href="' + esc(BASE + f.file) + '" download>Encrypted file</a></div></td></tr>'; }).join("") + "</tbody></table></div></section>" : "");
    document.getElementById("rs-key").onchange = async function (e) {
      var f = e.target.files[0]; if (!f) return;
      try { key = BK.parseKeyFile(await readText(f)); draw(); note("Key loaded.", "ok"); } catch (er) { key = null; note(er.message, "err"); }
    };
    Array.prototype.forEach.call(app.querySelectorAll("[data-zip]"), function (b) {
      b.onclick = async function () {
        var item = fl[Number(b.dataset.zip)]; b.disabled = true; note("Downloading " + size(item.bytes || 0) + " … then unlocking (this can take a minute).");
        try {
          var mr = await fetch(BASE + item.meta + "?t=" + Date.now()); if (!mr.ok) throw new Error("Download failed (HTTP " + mr.status + ").");
          var er = await fetch(BASE + item.file + "?t=" + Date.now()); if (!er.ok) throw new Error("Download failed (HTTP " + er.status + ").");
          var zip = await BK.decryptFiles(await mr.json(), await er.arrayBuffer(), key);
          BK.save("vosb-pictures-and-files-" + String(item.created).slice(0, 10) + (item.of > 1 ? "-part" + item.part + "of" + item.of : "") + ".zip", zip, "application/zip"); note("ZIP downloaded ✓ — open it on your computer; folders are the storage buckets (post-images, company-logos, company-docs, avatars).", "ok");
        } catch (er) { note(er.message || String(er), "err"); }
        b.disabled = false;
      };
    });
    var rt = document.getElementById("rs-retry"); if (rt) rt.onclick = function () { list = null; listErr = ""; draw(); loadList().then(function () { if (!opened) draw(); }); };
    var ff = document.getElementById("rs-file");
    if (ff) ff.onchange = async function (e) { var f = e.target.files[0]; if (!f) return; try { await openEnv(JSON.parse(await readText(f))); } catch (er) { note(er.message || "That file could not be read.", "err"); } };
    Array.prototype.forEach.call(app.querySelectorAll("[data-open]"), function (b) {
      b.onclick = async function () {
        var item = list[Number(b.dataset.open)]; b.disabled = true; note("Downloading…");
        try { var r = await fetch(BASE + item.file + "?t=" + Date.now()); if (!r.ok) throw new Error("Download failed (HTTP " + r.status + ")."); await openEnv(await r.json()); }
        catch (er) { note(er.message || String(er), "err"); b.disabled = false; }
      };
    });
  }
  async function openEnv(env) {
    note("Unlocking… (a few seconds)");
    opened = await BK.decrypt(env, key); draw();
  }
  function drawResult() {
    var d = opened.data || {}, names = Object.keys(d).sort(), total = names.reduce(function (s, k) { return s + d[k].length; }, 0), bad = Object.keys(opened.errors || {});
    app.innerHTML = '<div id="rs-note"></div><section class="card"><h2>Backup opened ✓</h2><p>Saved <b>' + esc(when(opened.created)) + "</b> · " + total.toLocaleString("en-IN") + " rows in " + names.length + " tables.</p>" +
      (bad.length ? '<p class="msg err">These tables could not be read: ' + esc(bad.join(", ")) + "</p>" : "") +
      '<div class="row"><button class="b b-orange" id="rs-all">⬇ Download everything (JSON)</button><button class="b" id="rs-back">← Open another</button></div>' +
      '<div class="row">' + (opened.schema_sql ? '<button class="b b-sm" id="rs-sql">⬇ Database structure (schema.sql)</button>' : "") + (opened.secrets ? '<button class="b b-sm" id="rs-sec">⬇ Secrets (JSON) — keep private</button>' : "") + "</div>" +
      '<p class="muted">Member accounts are in <b>auth_users</b> / <b>auth_identities</b> (passwords are kept only as one-way scrambled codes — nobody can read them). Pictures and files are a separate ZIP (go back and use “Pictures &amp; files”). <b>Database structure</b> = the SQL that recreates tables, security rules, functions and scheduled jobs; <b>Secrets</b> = push keys, cron secrets and e-mail keys. Keep every downloaded file private: they hold personal details and payment records.</p></section>' +
      '<section class="card"><h2>Tables</h2><div class="tw"><table><thead><tr><th>Table</th><th class="n">Rows</th><th></th></tr></thead><tbody>' +
      names.map(function (k) { return "<tr><td>" + esc(k) + '</td><td class="n">' + d[k].length.toLocaleString("en-IN") + '</td><td>' + (d[k].length ? '<button class="b b-sm" data-csv="' + esc(k) + '">CSV</button>' : "") + "</td></tr>"; }).join("") + "</tbody></table></div></section>";
    document.getElementById("rs-all").onclick = function () { BK.save("vosb-backup-" + String(opened.created).slice(0, 10) + ".json", JSON.stringify(opened), "application/json"); };
    var q = document.getElementById("rs-sql"); if (q) q.onclick = function () { BK.save("vosb-schema-" + String(opened.created).slice(0, 10) + ".sql", opened.schema_sql, "text/plain"); };
    var sc = document.getElementById("rs-sec"); if (sc) sc.onclick = function () { if (confirm("This file contains passwords and keys (push keys, e-mail keys, cron secrets). Download it only on your own device and keep it private. Continue?")) BK.save("vosb-secrets-" + String(opened.created).slice(0, 10) + ".json", JSON.stringify(opened.secrets, null, 1), "application/json"); };
    document.getElementById("rs-back").onclick = function () { opened = null; draw(); };
    Array.prototype.forEach.call(app.querySelectorAll("[data-csv]"), function (b) { b.onclick = function () { BK.save(b.dataset.csv + "-" + String(opened.created).slice(0, 10) + ".csv", BK.toCSV(d[b.dataset.csv]), "text/csv"); }; });
  }

  if (!BK || !window.crypto || !crypto.subtle) { app.innerHTML = '<p class="msg err">This browser cannot open backups. Use a current Chrome, Edge, Firefox or Safari (and an https:// address).</p>'; return; }
  draw(); loadList().then(function () { if (!opened) draw(); });
})();
