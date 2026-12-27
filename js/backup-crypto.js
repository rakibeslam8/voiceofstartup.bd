/* Voice of Startup Bangladesh — backup crypto helpers (used by Admin → Backup and by /restore).
   Backups are encrypted on the server with a public key. Only the private key file (made once in Admin → Backup and kept by the owner) opens them.
   Format: RSA-OAEP(SHA-256) wraps a random AES-256-GCM key; the data is gzip(JSON) encrypted with that AES key. All of it runs in the browser (WebCrypto). */
(function () {
  "use strict";
  var te = new TextEncoder(), td = new TextDecoder();
  function b64d(s) { var bin = atob(s), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function hex(buf) { return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
  async function kidOf(jwk) { return hex(await crypto.subtle.digest("SHA-256", te.encode(jwk.n))).slice(0, 12); }

  /* new RSA key pair → { kid, publicJwk (safe to store on the server), keyFile (the private key — only for the owner) } */
  async function makeKeyPair() {
    var kp = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["encrypt", "decrypt"]);
    var pub = await crypto.subtle.exportKey("jwk", kp.publicKey), priv = await crypto.subtle.exportKey("jwk", kp.privateKey);
    var kid = await kidOf(pub);
    return { kid: kid, publicJwk: { kty: "RSA", n: pub.n, e: pub.e }, keyFile: { type: "vosb-backup-private-key", v: 1, kid: kid, created: new Date().toISOString(), jwk: priv } };
  }

  function parseKeyFile(text) {
    var k; try { k = JSON.parse(text); } catch (e) { throw new Error("That is not a backup key file."); }
    if (!k || k.type !== "vosb-backup-private-key" || !k.jwk || !k.jwk.d || !k.kid) throw new Error("That is not a backup PRIVATE key file.");
    return k;
  }

  async function gunzip(u8) {
    var ds = new DecompressionStream("gzip"), w = ds.writable.getWriter(); w.write(u8); w.close();
    return new Uint8Array(await new Response(ds.readable).arrayBuffer());
  }

  async function privOf(keyFile) {
    var jwk = { kty: "RSA", n: keyFile.jwk.n, e: keyFile.jwk.e, d: keyFile.jwk.d, p: keyFile.jwk.p, q: keyFile.jwk.q, dp: keyFile.jwk.dp, dq: keyFile.jwk.dq, qi: keyFile.jwk.qi, alg: "RSA-OAEP-256", ext: false, key_ops: ["decrypt"] };
    return crypto.subtle.importKey("jwk", jwk, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["decrypt"]);
  }
  async function unwrapAes(env, keyFile, priv) {
    if (env.kid && keyFile.kid && env.kid !== keyFile.kid) throw new Error("This backup was locked with a different key (" + env.kid + "). Use the key file with that ID — yours is " + keyFile.kid + ".");
    priv = priv || await privOf(keyFile);
    var raw;
    try { raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, b64d(env.wrapped_key)); } catch (e) { throw new Error("The key file could not open this backup. Make sure it is the key you created in Admin → Backup."); }
    return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
  }
  async function openPiece(piece, kid, keyFile, priv) {
    var aes = await unwrapAes({ kid: kid, wrapped_key: piece.wrapped_key }, keyFile, priv), plain;
    try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(piece.iv) }, aes, b64d(piece.data)); } catch (e) { throw new Error("The backup file is damaged (it failed its integrity check)."); }
    return JSON.parse(td.decode(await gunzip(new Uint8Array(plain))));
  }

  /* env = parsed *.enc.json ; keyFile = parsed private key file → backup object { created, counts, errors, data:{table:[rows]} }
     Two shapes: the original single piece (env.data) and, since 27 Dec 2026, env.parts = many small encrypted pieces that are joined here. */
  async function decrypt(env, keyFile) {
    if (!env || env.format !== "vosb-backup-enc") throw new Error("That is not an encrypted VOSB backup file.");
    if (Array.isArray(env.parts)) {
      var priv = await privOf(keyFile);
      var out = { format: "vosb-backup", version: 2, created: env.created, project: env.project || {}, data: {}, counts: env.counts || {}, errors: env.errors || {}, schema_sql: "", secrets: null };
      Object.keys(env.counts || {}).forEach(function (t) { out.data[t] = []; });
      for (var i = 0; i < env.parts.length; i++) {
        var piece = await openPiece(env.parts[i], env.kid, keyFile, priv);
        Object.keys(piece.data || {}).forEach(function (t) { out.data[t] = (out.data[t] || []).concat(piece.data[t]); });
        if (piece.schema_sql !== undefined) out.schema_sql = piece.schema_sql;
        if (piece.secrets) out.secrets = piece.secrets;
        if (piece.meta_errors) Object.keys(piece.meta_errors).forEach(function (k) { out.errors[k] = piece.meta_errors[k]; });
      }
      Object.keys(out.data).forEach(function (t) { out.counts[t] = out.data[t].length; });
      return out;
    }
    return openPiece(env, env.kid, keyFile);
  }
  /* pictures & files: meta = parsed *.meta.json, bytes = ArrayBuffer of the matching *.enc → ArrayBuffer of the .zip */
  async function decryptFiles(meta, bytes, keyFile) {
    if (!meta || meta.format !== "vosb-files-enc") throw new Error("That is not a VOSB pictures-and-files backup.");
    var aes = await unwrapAes(meta, keyFile);
    try { return await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(meta.iv) }, aes, bytes); } catch (e) { throw new Error("The pictures-and-files backup is damaged (it failed its integrity check)."); }
  }

  function csvCell(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") v = JSON.stringify(v);
    v = String(v);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // stop spreadsheet formulas from running
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  function toCSV(rows) {
    var cols = [], seen = {};
    rows.forEach(function (r) { Object.keys(r || {}).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cols.push(k); } }); });
    var lines = [cols.map(csvCell).join(",")];
    rows.forEach(function (r) { lines.push(cols.map(function (c) { return csvCell(r[c]); }).join(",")); });
    return "﻿" + lines.join("\r\n");
  }
  function save(name, text, type) {
    var a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 800);
  }
  window.VOSB_BK = { makeKeyPair: makeKeyPair, parseKeyFile: parseKeyFile, decrypt: decrypt, decryptFiles: decryptFiles, toCSV: toCSV, save: save, kidOf: kidOf };
})();
