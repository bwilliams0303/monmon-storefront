import type { PDFFont } from "pdf-lib";

/**
 * pdf-lib's standard fonts only encode WinAnsi, and throw on anything else (emoji, CJK,
 * newlines). Replaces unsupported characters with "?" and collapses whitespace.
 */
export function sanitizeText(value: string, font: PDFFont): string {
  const supported = new Set(font.getCharacterSet());
  let out = "";
  for (const char of value.replace(/\s+/g, " ")) {
    out += supported.has(char.codePointAt(0)!) ? char : "?";
  }
  return out;
}

/** Greedy word wrap to `maxWidth` points. Words wider than a line are split by character. */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const width = (s: string) => font.widthOfTextAtSize(s, size);
  const lines: string[] = [];
  let line = "";
  const push = () => {
    if (line) lines.push(line);
    line = "";
  };
  for (const word of text.split(" ").filter(Boolean)) {
    if (width(word) > maxWidth) {
      push();
      let chunk = "";
      for (const char of word) {
        if (width(chunk + char) > maxWidth && chunk) {
          lines.push(chunk);
          chunk = "";
        }
        chunk += char;
      }
      line = chunk;
      continue;
    }
    const candidate = line ? `${line} ${word}` : word;
    if (width(candidate) <= maxWidth) line = candidate;
    else {
      push();
      line = word;
    }
  }
  push();
  return lines.length ? lines : [""];
}
