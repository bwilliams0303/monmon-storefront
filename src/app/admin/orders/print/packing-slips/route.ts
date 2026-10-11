import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { parseOrderIds } from "@/lib/fulfillment/ids";
import { loadOrdersForPrint } from "@/lib/fulfillment/load";
import { SLIP_SIZES, renderPackingSlips, type SlipSize } from "@/lib/fulfillment/packing-slips";
import { pdfResponse, textResponse } from "@/lib/fulfillment/response";
import { SITE_NAME, siteUrl } from "@/lib/site";

// GET handlers are not cached by default; this runs on the Node.js runtime (pdf-lib, DB).

/**
 * GET /admin/orders/print/packing-slips?ids=1,2,3[&size=letter|4x6]
 * One PDF: a pick list for all the orders, then a packing slip per order. Canceled orders are skipped.
 */
export async function GET(request: Request) {
  await requireAdmin();

  const params = new URL(request.url).searchParams;
  const parsed = parseOrderIds(params.get("ids"));
  if (!parsed.ok) return textResponse(parsed.error, 400);

  const sizeParam = params.get("size") ?? "letter";
  if (!(SLIP_SIZES as readonly string[]).includes(sizeParam)) {
    return textResponse(`size must be one of: ${SLIP_SIZES.join(", ")}.`, 400);
  }

  const orders = await loadOrdersForPrint(getDb(), parsed.ids);
  const pdf = await renderPackingSlips(orders, {
    size: sizeParam as SlipSize,
    storeName: SITE_NAME,
    siteUrl: siteUrl(),
  });
  if (!pdf) return textResponse("None of the selected orders can be printed (missing or canceled).", 404);
  return pdfResponse(pdf, "packing-slips.pdf");
}
