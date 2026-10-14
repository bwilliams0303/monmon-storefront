// Helpers for the fulfilment PDF tests (not imported by app code).
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, PDFRef, StandardFonts } from "pdf-lib";

/** A tiny PDF with `pageCount` pages of the given size (default 4x6 inches). */
export async function makePdf(pageCount = 1, size: [number, number] = [288, 432], text = "label") {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < pageCount; i++) {
    const page = doc.addPage(size);
    page.drawText(`${text} ${i + 1}`, { x: 20, y: 400, size: 12, font });
  }
  return doc.save();
}

/** The text drawn on each page (pdf-lib writes strings as hex in Tj operators). */
export async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const contents = page.node.get(PDFName.of("Contents"));
    const refs = contents instanceof PDFArray ? contents.asArray() : [contents];
    let out = "";
    for (const ref of refs) {
      const stream = ref instanceof PDFRef ? doc.context.lookup(ref) : ref;
      if (!(stream instanceof PDFRawStream)) continue;
      const raw = Buffer.from(stream.getContents());
      const filter = stream.dict.get(PDFName.of("Filter"));
      const data = filter ? inflateSync(raw) : raw;
      for (const match of data.toString("latin1").matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
        out += Buffer.from(match[1], "hex").toString("latin1") + "\n";
      }
    }
    return out;
  });
}

export async function pageSizes(bytes: Uint8Array): Promise<[number, number][]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((page) => {
    const { width, height } = page.getSize();
    return [Math.round(width), Math.round(height)];
  });
}
