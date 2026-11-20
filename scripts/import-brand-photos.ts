// Resizes the brand photos listed in scripts/brand-photos.manifest.ts into public/photos (WebP at up
// to three widths) and records them in src/lib/brand-photo-files.json. Run: npm run photos:import
// Idempotent: a photo whose files are already newer than its source is skipped (pass --force to
// redo everything). Needs macOS `sips` for HEIC sources.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { manifest } from "./brand-photos.manifest.ts";
import { photoBase, photoPath, widthsFor } from "../src/lib/photo-files.ts";

const root = resolve(import.meta.dirname, "..");
const publicDir = join(root, "public");
const jsonPath = join(root, "src/lib/brand-photo-files.json");
const force = process.argv.includes("--force");
const tmp = mkdtempSync(join(tmpdir(), "brand-photos-"));

const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);

/** HEIC to a temporary JPEG (sharp's prebuilt binary may not decode HEIC); anything else as is. */
function decodable(source: string): string {
  if (!/\.heic$/i.test(source)) return source;
  const out = join(tmp, `${Math.random().toString(36).slice(2)}.jpg`);
  execFileSync("sips", ["-s", "format", "jpeg", source, "--out", out], { stdio: "ignore" });
  return out;
}

try {
  const records = [];
  for (const entry of manifest) {
    const source = expand(entry.sourcePath);
    if (!existsSync(source)) throw new Error(`Missing source file: ${entry.sourcePath}`);

    // Dimensions after EXIF rotation. sharp reports the stored size and an orientation code;
    // orientations 5 to 8 swap the sides.
    const input = decodable(source);
    const meta = await sharp(input).metadata();
    const swapped = (meta.orientation ?? 1) >= 5;
    const fullWidth = (swapped ? meta.height : meta.width) ?? 0;
    const fullHeight = (swapped ? meta.width : meta.height) ?? 0;
    if (!fullWidth || !fullHeight) throw new Error(`Cannot read the size of ${entry.sourcePath}`);

    const widths = widthsFor(fullWidth);
    const outputs = widths.map((w) => join(publicDir, photoPath(entry.slot, entry.index, w)));
    const upToDate =
      !force && outputs.every((f) => existsSync(f) && statSync(f).mtimeMs >= statSync(source).mtimeMs);

    if (!upToDate) {
      mkdirSync(publicDir + "/photos", { recursive: true });
      for (const [i, w] of widths.entries()) {
        await sharp(input)
          .rotate() // apply EXIF orientation
          // Adobe RGB and Display P3 sources carry an ICC profile; this converts the pixels into
          // sRGB with it. No withMetadata(), so the output has no EXIF and no profile (sRGB is
          // what browsers assume).
          .toColourspace("srgb")
          .resize({ width: w, withoutEnlargement: true })
          .webp({ quality: 80 })
          .toFile(outputs[i]);
      }
      console.log(`wrote ${entry.slot}-${entry.index} at ${widths.join(", ")}`);
    } else {
      console.log(`kept  ${entry.slot}-${entry.index}`);
    }

    records.push({
      slot: entry.slot,
      index: entry.index,
      base: photoBase(entry.slot, entry.index),
      widths,
      width: widths[0],
      height: Math.round((fullHeight * widths[0]) / fullWidth),
      alt: entry.alt,
      ...(entry.focus ? { focus: entry.focus } : {}),
    });
  }
  records.sort((a, b) => a.slot.localeCompare(b.slot) || a.index - b.index);
  writeFileSync(jsonPath, JSON.stringify(records, null, 2) + "\n");
  console.log(`Recorded ${records.length} photos in src/lib/brand-photo-files.json`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
