import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { orderNumber } from "@/lib/orders/display";
import { SHOP_TIME_ZONE } from "@/lib/store-config";
import { buildPickList, splitVariantLabel } from "./pick-list";
import { sanitizeText, wrapText } from "./text";
import type { PrintableItem, PrintableOrder } from "./types";

export const SLIP_SIZES = ["letter", "4x6"] as const;
export type SlipSize = (typeof SLIP_SIZES)[number];

export type SlipOptions = {
  size?: SlipSize;
  storeName: string;
  /** Public site origin without a trailing slash, for the returns link in the footer. */
  siteUrl: string;
};

type Geometry = { width: number; height: number; margin: number; base: number };

// Points: 72 per inch.
const GEOMETRY: Record<SlipSize, Geometry> = {
  letter: { width: 612, height: 792, margin: 48, base: 10 },
  "4x6": { width: 288, height: 432, margin: 18, base: 8 },
};

const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.35, 0.35, 0.35);
const RULE = rgb(0.75, 0.75, 0.75);

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: SHOP_TIME_ZONE });

type Fonts = { regular: PDFFont; bold: PDFFont };

/**
 * One row per SKU, quantities added up. An order can have a variant on two lines (a free bandana
 * and the same bandana at the regular price), and the packer needs the total to pick, not two rows.
 */
function mergeBySku(items: readonly PrintableItem[]): PrintableItem[] {
  const bySku = new Map<string, PrintableItem>();
  for (const item of items) {
    const row = bySku.get(item.sku);
    if (row) row.quantity += item.quantity;
    else bySku.set(item.sku, { ...item });
  }
  return [...bySku.values()];
}

/** A top-to-bottom text cursor that starts a new page when the next block does not fit. */
class Writer {
  page!: PDFPage;
  y = 0;
  /** Space kept free at the bottom of every page (the footer on a packing slip). */
  reserved = 0;

  constructor(
    private doc: PDFDocument,
    private fonts: Fonts,
    readonly g: Geometry,
  ) {}

  get contentWidth() {
    return this.g.width - this.g.margin * 2;
  }

  newPage() {
    this.page = this.doc.addPage([this.g.width, this.g.height]);
    this.y = this.g.height - this.g.margin;
  }

  /** Starts a new page unless `height` more points fit above the reserved bottom space. */
  ensure(height: number, onNewPage?: () => void) {
    if (this.y - height < this.g.margin + this.reserved) {
      this.newPage();
      onNewPage?.();
    }
  }

  /** Draws wrapped text at x offset `indent`; returns the number of lines drawn. */
  text(
    value: string,
    options: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; width?: number } = {},
  ): number {
    const { size = this.g.base, bold = false, color = BLACK, indent = 0 } = options;
    const font = bold ? this.fonts.bold : this.fonts.regular;
    const width = options.width ?? this.contentWidth - indent;
    const lines = wrapText(sanitizeText(value, font), font, size, width);
    const leading = size * 1.3;
    for (const line of lines) {
      this.y -= leading;
      this.page.drawText(line, { x: this.g.margin + indent, y: this.y, size, font, color });
    }
    return lines.length;
  }

  gap(points: number) {
    this.y -= points;
  }

  rule() {
    this.page.drawLine({
      start: { x: this.g.margin, y: this.y },
      end: { x: this.g.width - this.g.margin, y: this.y },
      thickness: 0.5,
      color: RULE,
    });
  }

  /** Draws a single unwrapped string at an absolute x on the line just written. */
  textAt(value: string, x: number, y: number, size: number, bold = false, color = BLACK) {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    this.page.drawText(sanitizeText(value, font), { x, y, size, font, color });
  }

  height(value: string, size: number, bold: boolean, width: number): number {
    const font = bold ? this.fonts.bold : this.fonts.regular;
    return wrapText(sanitizeText(value, font), font, size, width).length * size * 1.3;
  }
}

function drawPickList(w: Writer, orders: PrintableOrder[]) {
  const rows = buildPickList(orders);
  const { base } = w.g;
  const units = rows.reduce((sum, row) => sum + row.quantity, 0);
  const qtyWidth = base * 4;

  const header = (continued: boolean) => {
    w.text(continued ? "Pick list (continued)" : "Pick list", { size: base * 1.8, bold: true });
    if (!continued) {
      const orderCount = new Set(rows.flatMap((row) => row.orders)).size;
      w.text(`${orderCount} order${orderCount === 1 ? "" : "s"}, ${units} unit${units === 1 ? "" : "s"}`, {
        color: GREY,
      });
    }
    w.gap(base * 0.8);
  };

  w.newPage();
  header(false);
  for (const row of rows) {
    const itemWidth = w.contentWidth - qtyWidth;
    const detail = `${row.sku} | Orders: ${row.orders.join(", ")}`;
    const title = [row.productName, [row.color, row.size].filter(Boolean).join(" / ")]
      .filter(Boolean)
      .join(" - ");
    const needed =
      w.height(title, base * 1.1, true, itemWidth) + w.height(detail, base * 0.9, false, itemWidth) + base * 1.2;
    w.ensure(needed, () => header(true));

    const top = w.y;
    w.text(title, { size: base * 1.1, bold: true, indent: qtyWidth, width: itemWidth });
    w.textAt(`${row.quantity}`, w.g.margin, top - base * 1.1 * 1.3, base * 1.6, true);
    w.text(detail, { size: base * 0.9, color: GREY, indent: qtyWidth, width: itemWidth });
    w.gap(base * 0.4);
    w.rule();
    w.gap(base * 0.4);
  }
}

function addressLines(order: PrintableOrder): string[] {
  const a = order.shippingAddress;
  if (!a) return [order.customerName ?? "(no shipping address on file)"];
  return [
    a.name ?? order.customerName ?? undefined,
    a.line1,
    a.line2 ?? undefined,
    [a.city, a.state, a.postalCode].filter(Boolean).join(", "),
    a.country,
  ].filter((line): line is string => Boolean(line));
}

function drawSlip(w: Writer, order: PrintableOrder, options: SlipOptions) {
  const { base } = w.g;
  const qtyWidth = base * 4;
  const footer = [
    `Thank you for your order from ${options.storeName}!`,
    `Returns: see our returns policy at ${options.siteUrl}/policies/returns`,
  ];
  const footerHeight = footer.reduce((sum, line) => sum + w.height(line, base * 0.9, false, w.contentWidth), 0) + base * 2;

  w.reserved = footerHeight;
  w.newPage();

  const header = (continued: boolean) => {
    w.text(options.storeName, { size: base * 1.8, bold: true });
    w.text(
      continued ? `Packing slip ${orderNumber(order)} (continued)` : "Packing slip",
      { color: GREY },
    );
    w.gap(base * 0.6);
  };
  header(false);

  w.text(`Order ${orderNumber(order)}`, { size: base * 1.3, bold: true });
  w.text(`Placed ${dateFormat.format(order.createdAt)}`);
  w.gap(base * 0.8);
  w.text("Ship to", { bold: true });
  for (const line of addressLines(order)) w.text(line);
  w.gap(base * 0.8);
  if (order.shippingService === "express") w.text("EXPRESS", { size: base * 1.3, bold: true });
  w.text(`Shipping method: ${order.shippingRateName ?? (order.shippingService === "express" ? "Express shipping" : "Standard shipping")}`);
  w.gap(base * 0.8);
  w.rule();

  const tableHead = () => {
    w.gap(base * 0.3);
    const y = w.y - base * 1.3;
    w.textAt("Qty", w.g.margin, y, base, true, GREY);
    w.textAt("Item", w.g.margin + qtyWidth, y, base, true, GREY);
    w.y = y - base * 0.4;
    w.rule();
    w.gap(base * 0.3);
  };
  tableHead();

  for (const item of mergeBySku(order.items)) {
    const itemWidth = w.contentWidth - qtyWidth;
    const { color, size } = splitVariantLabel(item.variantLabel);
    const variant = [color, size].filter(Boolean).join(" / ");
    const detail = `${variant}${variant ? " | " : ""}SKU ${item.sku}`;
    const needed = w.height(item.productName, base * 1.1, true, itemWidth) + w.height(detail, base, false, itemWidth) + base;
    w.ensure(needed, () => {
      header(true);
      tableHead();
    });
    const top = w.y;
    w.text(item.productName, { size: base * 1.1, bold: true, indent: qtyWidth, width: itemWidth });
    w.textAt(`${item.quantity}`, w.g.margin, top - base * 1.1 * 1.3, base * 1.4, true);
    w.text(detail, { color: GREY, indent: qtyWidth, width: itemWidth });
    w.gap(base * 0.6);
  }

  // Footer sits at the bottom of the slip's last page.
  w.reserved = 0;
  const y = w.g.margin + footerHeight - base;
  w.page.drawLine({
    start: { x: w.g.margin, y: y + base * 0.5 },
    end: { x: w.g.width - w.g.margin, y: y + base * 0.5 },
    thickness: 0.5,
    color: RULE,
  });
  w.y = y;
  for (const line of footer) w.text(line, { size: base * 0.9, color: GREY });
}

/**
 * One PDF: a pick list for all the given orders, then a packing slip per order (no prices).
 * Canceled orders are skipped. Returns null when nothing is left to print.
 */
export async function renderPackingSlips(
  orders: PrintableOrder[],
  options: SlipOptions,
): Promise<Uint8Array | null> {
  const printable = orders.filter((order) => order.fulfillmentStatus !== "canceled");
  if (printable.length === 0) return null;

  const doc = await PDFDocument.create();
  const fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };
  const writer = new Writer(doc, fonts, GEOMETRY[options.size ?? "letter"]);
  drawPickList(writer, printable);
  for (const order of printable) drawSlip(writer, order, options);
  return doc.save();
}
