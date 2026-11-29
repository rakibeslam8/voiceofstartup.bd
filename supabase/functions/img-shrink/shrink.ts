// Makes a picture lighter: longest side at most MAX_SIDE pixels (1600), quality 85, no camera/metadata.
// Uses ImageMagick (WebAssembly). Always safe to fail: callers keep the original bytes when this returns null.
import { ImageMagick, initializeImageMagick, MagickFormat, MagickGeometry } from "npm:@imagemagick/magick-wasm@0.0.30";

const MAX_SIDE = 1600, QUALITY = 85;
let ready: Promise<void> | null = null;
const init = () => (ready ??= (async () => {
  const wasm = await Deno.readFile(new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.30")));
  await initializeImageMagick(wasm);
})());

export type Shrunk = { bytes: Uint8Array; type: string; ext: string; w: number; h: number };

// mode "webp": always write WebP (new pictures). mode "same": keep the file type of the input (old files keep their address).
// `as` forces the output type (used when a picture is re-made from the publisher's original but must keep our file name).
export async function shrink(bytes: Uint8Array, type: string, mode: "webp" | "same", as?: string): Promise<Shrunk | null> {
  if (type === "image/gif") return null;                       // may be animated: leave as it is
  await init();
  let fmt = MagickFormat.WebP, outType = "image/webp", ext = "webp";
  const want = as || (mode === "same" ? type : "image/webp");
  if (want === "image/jpeg") { fmt = MagickFormat.Jpeg; outType = "image/jpeg"; ext = "jpg"; }
  else if (want === "image/png") { fmt = MagickFormat.Png; outType = "image/png"; ext = "png"; }
  else if (want !== "image/webp") return null;
  let out: Uint8Array | null = null, w = 0, h = 0;
  ImageMagick.read(bytes, (img) => {
    img.autoOrient();
    if (Math.max(img.width, img.height) > MAX_SIDE) img.resize(new MagickGeometry(MAX_SIDE, MAX_SIDE));
    img.strip();
    img.quality = QUALITY;
    w = img.width; h = img.height;
    img.write(fmt, (d) => { out = new Uint8Array(d); });       // copy: the buffer is only valid inside the callback
  });
  if (!out || (out as Uint8Array).length < 1200) return null;
  return { bytes: out, type: outType, ext, w, h };
}

// pixel size of a picture
export async function dims(bytes: Uint8Array): Promise<{ w: number; h: number }> {
  await init(); let w = 0, h = 0;
  ImageMagick.read(bytes, (img) => { w = img.width; h = img.height; });
  return { w, h };
}

// tiny 16x16 grey fingerprint: two files of the same picture (even re-compressed or resized) have nearly the same fingerprint
export async function fingerprint(bytes: Uint8Array): Promise<number[]> {
  await init(); const out: number[] = [];
  ImageMagick.read(bytes, (img) => {
    const g = new MagickGeometry(16, 16); g.ignoreAspectRatio = true; img.resize(g);
    img.getPixels((px) => { const a = px.toByteArray(0, 0, 16, 16, "RGB") || []; for (let i = 0; i + 2 < a.length; i += 3) out.push(0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]); });
  });
  return out;
}
// size AND fingerprint with ONE decode of the picture (less memory than calling dims() and fingerprint() separately)
export async function look(bytes: Uint8Array): Promise<{ w: number; h: number; fp: number[] }> {
  await init(); const fp: number[] = []; let w = 0, h = 0;
  ImageMagick.read(bytes, (img) => {
    img.autoOrient(); w = img.width; h = img.height;
    const g = new MagickGeometry(16, 16); g.ignoreAspectRatio = true; img.resize(g);
    img.getPixels((px) => { const a = px.toByteArray(0, 0, 16, 16, "RGB") || []; for (let i = 0; i + 2 < a.length; i += 3) fp.push(0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2]); });
  });
  return { w, h, fp };
}
export const sameLook = (a: number[], b: number[]) => a.length === 256 && b.length === 256 && a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / 256 < 14;
