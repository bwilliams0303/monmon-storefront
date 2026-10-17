"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  bulkResolveAttentionAction,
  bulkSetPackageAction,
  type BulkActionResult,
} from "@/lib/admin/orders/actions";
import { BuyLabelsDialog, SetPackageDialog, StatusDialog, type RunBulk } from "./dialogs";
import {
  printUrl,
  summarizeResults,
  type ListRow,
  type Notice,
  type PresetOption,
} from "./helpers";
import { focusRing, secondaryButton } from "./modal";
import { PackageCell } from "./package-cell";
import { FulfillmentPill, PaymentPill } from "./pills";

type Dialog = "package" | "status" | "buy" | null;

const link = `rounded underline hover:text-ink-900 ${focusRing}`;
const menuItem = `block w-full px-4 py-2 text-left text-sm text-ink-900 hover:bg-cream-300 focus-visible:bg-cream-300 focus-visible:outline-none aria-disabled:cursor-not-allowed aria-disabled:text-ink-600 aria-disabled:hover:bg-transparent`;

/**
 * The orders table with checkboxes, the "N selected" bar and its Actions menu.
 * Remounted (via `key`) when the filter or page changes, so a selection never
 * carries over to a different list.
 */
export function OrdersTable({ rows, presets }: { rows: ListRow[]; presets: PresetOption[] }) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, startTransition] = useTransition();

  // Only rows that are still on the page count (a row can leave the list after a change).
  const chosen = rows.filter((row) => selected.has(row.id));
  const allChosen = rows.length > 0 && chosen.length === rows.length;
  const headerBox = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (headerBox.current) headerBox.current.indeterminate = chosen.length > 0 && !allChosen;
  }, [chosen.length, allChosen]);

  const numberOf = (orderId: number) => rows.find((row) => row.id === orderId)?.number ?? `MM-${orderId}`;

  const run: RunBulk = (call: () => Promise<BulkActionResult>) => {
    setNotice(null);
    startTransition(async () => {
      try {
        const response = await call();
        setNotice(
          response.error !== null
            ? { tone: "error", headline: response.error, problems: [] }
            : summarizeResults(response.results, numberOf),
        );
      } catch {
        setNotice({
          tone: "error",
          headline: "Something went wrong. Refresh the page to see what changed, then try again.",
          problems: [],
        });
      }
    });
  };

  const toggle = (id: number) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const chosenIds = chosen.map((row) => row.id);
  const withLabels = chosen.filter((row) => row.hasLabel);

  return (
    <div className="mt-6">
      {notice ? (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`mb-4 rounded-md border p-4 text-sm ${
            notice.tone === "error"
              ? "border-red-700 bg-red-50 text-red-900"
              : "border-green-700 bg-green-50 text-green-950"
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <p className="font-medium">{notice.headline}</p>
            <button type="button" onClick={() => setNotice(null)} className={`rounded underline ${focusRing}`}>
              Dismiss
            </button>
          </div>
          {notice.problems.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {notice.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {chosen.length > 0 ? (
        <div className="sticky top-2 z-20 mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-sage-700 bg-cream-100 px-4 py-3 shadow-md">
          <p className="text-sm font-semibold text-ink-900" aria-live="polite">
            {chosen.length} selected
          </p>
          <ActionsMenu
            disabled={pending}
            hasLabelCount={withLabels.length}
            labelsHref={printUrl("labels", withLabels.map((row) => row.id))}
            slipsHref={printUrl("packing-slips", chosenIds)}
            onChoose={(action) => {
              if (action === "resolve") run(() => bulkResolveAttentionAction(chosenIds));
              else if (action === "recommended") run(() => bulkSetPackageAction(chosenIds, null));
              else setDialog(action);
            }}
          />
          <button type="button" onClick={() => setSelected(new Set())} className={secondaryButton}>
            Clear
          </button>
          {pending ? <span className="text-sm text-ink-600">Working...</span> : null}
        </div>
      ) : (
        <p className="mb-3 text-sm text-ink-600">
          Tick the boxes to pick orders, then use the Actions menu to buy or print labels, change
          package sizes or change statuses.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[64rem] text-left text-sm">
          <thead className="border-b border-line text-ink-600">
            <tr>
              <th scope="col" className="w-10 py-2 pr-2">
                <input
                  ref={headerBox}
                  type="checkbox"
                  aria-label="Select all orders on this page"
                  checked={allChosen}
                  onChange={() =>
                    setSelected(allChosen ? new Set() : new Set(rows.map((row) => row.id)))
                  }
                  className="size-4"
                />
              </th>
              <th scope="col" className="py-2 pr-4 font-medium">Order</th>
              <th scope="col" className="py-2 pr-4 font-medium">Date placed</th>
              <th scope="col" className="py-2 pr-4 font-medium">Customer</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Items</th>
              <th scope="col" className="py-2 pr-4 text-right font-medium">Total</th>
              <th scope="col" className="py-2 pr-4 font-medium">Payment</th>
              <th scope="col" className="py-2 pr-4 font-medium">Fulfillment</th>
              <th scope="col" className="py-2 pr-4 font-medium">Shipping</th>
              <th scope="col" className="py-2 font-medium">Package and weight</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.id} className={selected.has(row.id) ? "bg-cream-300" : undefined}>
                <td className="py-3 pr-2 align-top">
                  <input
                    type="checkbox"
                    aria-label={`Select ${row.number}`}
                    checked={selected.has(row.id)}
                    onChange={() => toggle(row.id)}
                    className="mt-0.5 size-4"
                  />
                </td>
                <td className="py-3 pr-4 align-top font-medium">
                  <Link href={`/admin/orders/${row.id}`} className={link}>
                    {row.number}
                  </Link>
                  {row.needsAttention ? (
                    <span className="mt-1 block w-fit rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-900">
                      Needs attention
                    </span>
                  ) : null}
                </td>
                <td className="whitespace-nowrap py-3 pr-4 align-top text-ink-600">{row.placed}</td>
                <td className="py-3 pr-4 align-top text-ink-900">{row.customer}</td>
                <td className="py-3 pr-4 text-right align-top text-ink-600">{row.items}</td>
                <td className="py-3 pr-4 text-right align-top text-ink-900">{row.total}</td>
                <td className="py-3 pr-4 align-top">
                  <PaymentPill status={row.paymentStatus} />
                </td>
                <td className="py-3 pr-4 align-top">
                  <FulfillmentPill status={row.fulfillmentStatus} />
                  {row.canceledByCustomer ? (
                    <span className="mt-1 block w-fit text-xs text-ink-600">Canceled by customer</span>
                  ) : null}
                  {row.cancelableUntil ? (
                    <span className="mt-1 block w-fit rounded bg-cream-300 px-2 py-0.5 text-xs font-medium text-ink-900">
                      Cancelable until {row.cancelableUntil}
                    </span>
                  ) : null}
                </td>
                <td className="py-3 pr-4 align-top text-ink-600">{row.shipping ?? "Not recorded"}</td>
                <td className="py-3 align-top">
                  <PackageCell row={row} presets={presets} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog === "package" ? (
        <SetPackageDialog rows={chosen} presets={presets} onClose={() => setDialog(null)} run={run} />
      ) : null}
      {dialog === "status" ? (
        <StatusDialog rows={chosen} onClose={() => setDialog(null)} run={run} />
      ) : null}
      {dialog === "buy" ? <BuyLabelsDialog rows={chosen} onClose={() => setDialog(null)} /> : null}
    </div>
  );
}

type MenuChoice = "package" | "recommended" | "status" | "resolve" | "buy";

function ActionsMenu({
  disabled,
  hasLabelCount,
  labelsHref,
  slipsHref,
  onChoose,
}: {
  disabled: boolean;
  hasLabelCount: number;
  labelsHref: string;
  slipsHref: string;
  onChoose: (choice: MenuChoice) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const choose = (choice: MenuChoice) => {
    setOpen(false);
    onChoose(choice);
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        className={`rounded-md bg-sage-700 px-4 py-2 text-sm font-semibold text-cream-100 hover:bg-ink-900 disabled:bg-sage-700/40 ${focusRing}`}
      >
        Actions &#9662;
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Actions for the selected orders"
          className="absolute left-0 top-full z-30 mt-1 w-72 rounded-md border border-line bg-cream-100 py-1 shadow-lg"
        >
          <button type="button" role="menuitem" className={menuItem} onClick={() => choose("buy")}>
            Buy shipping labels...
          </button>
          {hasLabelCount > 0 ? (
            <a
              role="menuitem"
              href={labelsHref}
              target="_blank"
              rel="noopener"
              className={menuItem}
              onClick={() => setOpen(false)}
            >
              Print shipping labels ({hasLabelCount} with labels)
            </a>
          ) : (
            <span role="menuitem" aria-disabled="true" className={menuItem}>
              Print shipping labels (none bought yet)
            </span>
          )}
          <a
            role="menuitem"
            href={slipsHref}
            target="_blank"
            rel="noopener"
            className={menuItem}
            onClick={() => setOpen(false)}
          >
            Print packing slips and pick list
          </a>
          <hr className="my-1 border-line" />
          <button type="button" role="menuitem" className={menuItem} onClick={() => choose("package")}>
            Set package...
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={() => choose("recommended")}>
            Use recommended package
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={() => choose("status")}>
            Change fulfillment status...
          </button>
          <button type="button" role="menuitem" className={menuItem} onClick={() => choose("resolve")}>
            Mark attention resolved
          </button>
        </div>
      ) : null}
    </div>
  );
}
