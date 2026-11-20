// Renders the dog bandana placeholder photo (owner's words, 2026-11-20) at 1600x2000, the 4:5 shape of
// product photos, with the site's fonts and lemon mark, so it sits well inside the photo-print frames.
// Run: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/fw26/placeholder.ts
// Writes scripts/fw26/dog-placeholder.png (committed, so the import never needs a browser).
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "../..");
const asData = (path: string, type: string) =>
  `data:${type};base64,${readFileSync(join(root, path)).toString("base64")}`;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Cormorant; src: url(${asData("src/app/fonts/cormorant-garamond-latin.woff2", "font/woff2")}); font-weight: 300 700; }
@font-face { font-family: Jost; src: url(${asData("src/app/fonts/jost-latin.woff2", "font/woff2")}); font-weight: 300 700; }
html, body { margin: 0; }
body { width: 1600px; height: 2000px; background: #f4eee0; display: grid; place-items: center; }
.card { width: 1180px; text-align: center; color: #49513f; }
img { width: 230px; height: auto; display: block; margin: 0 auto 90px; }
h1 { font-family: Cormorant; font-weight: 500; font-size: 150px; line-height: 1.02; color: #556037; margin: 0; letter-spacing: -0.01em; }
p { font-family: Jost; font-weight: 400; font-size: 62px; line-height: 1.35; margin: 70px 0 0; }
.rule { width: 160px; height: 4px; background: #eed084; margin: 90px auto 0; }
</style></head><body><div class="card">
<img src="${asData("public/brand/lemon-mark-large.png", "image/png")}" alt="">
<h1>Photos in the works!</h1>
<p>It's the same fabric as the rest of the family!</p>
<div class="rule"></div>
</div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 2000 } });
await page.setContent(html, { waitUntil: "load" });
await page.evaluate(() => document.fonts.ready);
const out = join(root, "scripts/fw26/dog-placeholder.png");
await page.screenshot({ path: out });
await browser.close();
console.log(`Wrote ${out}`);
