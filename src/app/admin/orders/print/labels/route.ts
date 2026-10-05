import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { parseOrderIds } from "@/lib/fulfillment/ids";
import { downloadLabels, mergeLabelPdfs } from "@/lib/fulfillment/labels";
import { loadOrdersForPrint } from "@/lib/fulfillment/load";
import { pdfResponse, textResponse } from "@/lib/fulfillment/response";
import { reportError } from "@/lib/monitoring";

// GET handlers are not cached by default; this runs on the Node.js runtime (pdf-lib, DB).

/**
 * GET /admin/orders/print/labels?ids=1,2,3
 * One PDF with the purchased shipping labels (one per page) in the requested order.
 * Orders without a label are skipped. A label that cannot be downloaded is listed on a last page.
 */
export async function GET(request: Request) {
  await requireAdmin();

  const parsed = parseOrderIds(new URL(request.url).searchParams.get("ids"));
  if (!parsed.ok) return textResponse(parsed.error, 400);

  const orders = await loadOrdersForPrint(getDb(), parsed.ids);
  const labelled = orders.flatMap((order) => (order.labelUrl ? [{ id: order.id, labelUrl: order.labelUrl }] : []));
  if (labelled.length === 0) {
    return textResponse("None of the selected orders has a shipping label to print. Buy labels first.", 404);
  }

  const downloads = await downloadLabels(labelled, {
    onError: (orderId, error) =>
      reportError(
        new Error(
          `Label download failed for order ${orderId}: ${error instanceof Error ? error.message : "unknown error"}`,
        ),
        { path: "/admin/orders/print/labels", method: "GET", routeType: "route" },
      ),
  });
  return pdfResponse(await mergeLabelPdfs(downloads), "shipping-labels.pdf");
}
