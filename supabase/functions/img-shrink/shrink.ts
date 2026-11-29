// Makes a picture lighter: longest side at most MAX_SIDE pixels, quality ~76, no camera/metadata.
// Uses ImageMagick (WebAssembly). Always safe to fail: callers keep the original bytes when this returns null.
import { ImageMagick, initializeImageMagick, MagickFormat, MagickGeometry } from "npm:@imagemagick/magick-wasm@0.0.30";

const MAX_SIDE = 1280, QUALITY = 76;
let ready: Promise<void> | null = null;
const init = () => (ready ??= (async () => {
  const wasm = await Deno.readFile(new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.30")));
  await initializeImageMagick(wasm);
})());

export type Shrunk = { bytes: Uint8Array; type: string; ext: string; w: number; h: number };

// mode "webp": always write WebP (new pictures). mode "same": keep the file type (old files keep their address).
export async function shrink(bytes: Uint8Array, type: string, mode: "webp" | "same"): Promise<Shrunk | null> {
  if (type === "image/gif") return null;                       // may be animated: leave as it is
  await init();
  let fmt = MagickFormat.WebP, outType = "image/webp", ext = "webp";
  if (mode === "same") {
    if (type === "image/jpeg") { fmt = MagickFormat.Jpeg; outType = "image/jpeg"; ext = "jpg"; }
    else if (type === "image/png") { fmt = MagickFormat.Png; outType = "image/png"; ext = "png"; }
    else if (type !== "image/webp") return null;
  }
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
