#!/usr/bin/env node
/* Voice of Startup Bangladesh — pictures & files backup (run by .github/workflows/backup.yml).
 * Asks the backup-export function for signed links to every uploaded file, downloads them, packs them into ONE zip,
 * encrypts it (AES-256-GCM; the key is wrapped with the owner's RSA public key) and writes:
 *     out/vosb-files-<date>.enc        encrypted zip (binary: ciphertext + 16-byte tag)
 *     out/vosb-files-<date>.meta.json  { kid, created, count, bytes, wrapped_key, iv }
 * Only the owner's private key file can open it (the /restore page does that in the browser).
 * Env: FN_URL, BACKUP_TOKEN, OUT_DIR (default "out"). Exit code 1 on any problem (a missing file fails the run: no silent gaps). */
import fs from "node:fs";
import path from "node:path";
import { webcrypto as crypto } from "node:crypto";

const FN_URL = process.env.FN_URL, TOKEN = process.env.BACKUP_TOKEN, OUT = process.env.OUT_DIR || "out";
if (!FN_URL || !TOKEN) { console.error("FN_URL and BACKUP_TOKEN are required"); process.exit(1); }

/* ---- minimal "store" zip writer (no compression; images are already compressed) ---- */
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function zip(entries) { // entries: [{ name, data:Uint8Array }]
  const parts = [], central = []; let offset = 0;
  const now = new Date(), dosTime = (now.getUTCHours() << 11) | (now.getUTCMinutes() << 5) | (now.getUTCSeconds() >> 1), dosDate = ((now.getUTCFullYear() - 1980) << 9) | ((now.getUTCMonth() + 1) << 5) | now.getUTCDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8"), crc = crc32(e.data), size = e.data.length;
    if (size >= 0xffffffff) throw new Error("File too large for this zip writer: " + e.name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8); lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(size, 18); lh.writeUInt32LE(size, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, name, Buffer.from(e.data.buffer, e.data.byteOffset, e.data.length));
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(dosTime, 12); ch.writeUInt16LE(dosDate, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(size, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    central.push(ch, name); offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0), end = Buffer.alloc(22);
  if (entries.length >= 0xffff || offset + cdSize >= 0xffffffff) throw new Error("Too many / too large files for this zip writer");
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cdSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

async function main() {
  const r = await fetch(FN_URL, { method: "POST", headers: { "x-backup-token": TOKEN, "content-type": "application/json" }, body: JSON.stringify({ files: true }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error("File list failed: HTTP " + r.status + " " + (j.error || ""));
  const list = j.files; console.log("Files to save:", list.length);
  const entries = new Array(list.length); let next = 0, done = 0, bytes = 0;
  async function worker() {
    for (;;) {
      const i = next++; if (i >= list.length) return;
      const f = list[i]; let data;
      for (let a = 1; a <= 3; a++) {
        try { const res = await fetch(f.u); if (!res.ok) throw new Error("HTTP " + res.status); data = new Uint8Array(await res.arrayBuffer()); break; }
        catch (e) { if (a === 3) throw new Error(`Could not download ${f.b}/${f.n}: ${e.message}`); await new Promise((s) => setTimeout(s, 1500 * a)); }
      }
      entries[i] = { name: `${f.b}/${f.n}`, data }; bytes += data.length; if (++done % 100 === 0) console.log(`  ${done}/${list.length}`);
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  const archive = zip(entries);
  console.log(`Zip: ${list.length} files, ${(archive.length / 1048576).toFixed(1)} MB`);
  if (archive.length > 95 * 1048576) throw new Error("Archive is over 95 MB — GitHub's 100 MB file limit. Time to split the archive per bucket.");

  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, archive));
  const pub = await crypto.subtle.importKey("jwk", j.public_key, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, new Uint8Array(await crypto.subtle.exportKey("raw", aes))));
  const stamp = new Date().toISOString().slice(0, 10);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `vosb-files-${stamp}.enc`), ct);
  fs.writeFileSync(path.join(OUT, `vosb-files-${stamp}.meta.json`), JSON.stringify({ v: 1, format: "vosb-files-enc", kid: j.kid, created: new Date().toISOString(), count: list.length, bytes: ct.length, wrapped_key: Buffer.from(wrapped).toString("base64"), iv: Buffer.from(iv).toString("base64") }));
  console.log("Saved", `vosb-files-${stamp}.enc`);
}
main().catch((e) => { console.error("FILES BACKUP FAILED:", e.message); process.exit(1); });
