"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  bulkSetFulfillmentAction,
  bulkSetPackageAction,
  buyLabelForOrderAction,
  type BulkActionResult,
} from "@/lib/admin/orders/actions";
import {
  labelEligibility,
  printUrl,
  type ListRow,
  type PresetOption,
} from "./helpers";
import { Modal, focusRing, primaryButton, secondaryButton } from "./modal";
import { NewTabNote } from "@/components/new-tab-note";

export type RunBulk = (call: () => Promise<BulkActionResult>) => void;

const optionBox =
  "flex cursor-pointer items-start gap-3 rounded-md border border-line p-3 has-[:checked]:border-sage-700 has-[:checked]:bg-cream-300";

function countLabel(n: number) {
  return `${n} ${n === 1 ? "order" : "orders"}`;
}

export function SetPackageDialog({
  rows,
  presets,
  onClose,
  run,
}: {
  rows: ListRow[];
  presets: PresetOption[];
  onClose: () => void;
  run: RunBulk;
}) {
  const [choice, setChoice] = useState<string>("");
  const defaultPreset = presets.find((preset) => preset.isDefault) ?? presets[0];

  return (
    <Modal title="Set package" onClose={onClose}>
      <p className="mt-2 text-sm text-ink-600">
        Choose the package size for {countLabel(rows.length)}. Orders that already shipped are
        skipped. The shipping label is bought with this package.
      </p>
      <fieldset className="mt-4 space-y-2">
        <legend className="sr-only">Package</legend>
        <label className={optionBox}>
          <input
            type="radio"
            name="package"
            value=""
            checked={choice === ""}
            onChange={() => setChoice("")}
            className="mt-1"
          />
          <span>
            <span className="block text-sm font-medium">Default</span>
            <span className="block text-sm text-ink-600">
              {defaultPreset ? `Use the default package (${defaultPreset.name}).` : "No packages set up yet."}
            </span>
          </span>
        </label>
        {presets.map((preset) => (
          <label key={preset.id} className={optionBox}>
            <input
              type="radio"
              name="package"
              value={preset.id}
              checked={choice === String(preset.id)}
              onChange={() => setChoice(String(preset.id))}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium">{preset.name}</span>
              <span className="block text-sm text-ink-600">{preset.description}</span>
            </span>
          </label>
        ))}
      </fieldset>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className={secondaryButton}>
          Cancel
        </button>
        <button
          type="button"
          className={primaryButton}
          onClick={() => {
            const packageId = choice === "" ? null : Number(choice);
            const ids = rows.map((row) => row.id);
            onClose();
            run(() => bulkSetPackageAction(ids, packageId));
          }}
        >
          Set package
        </button>
      </div>
    </Modal>
  );
}

const STATUS_CHOICES = [
  {
    value: "unfulfilled",
    label: "Unfulfilled",
    help: "Ready to ship. Puts it back in the To ship list.",
  },
  {
    value: "on_hold",
    label: "On hold",
    help: "Pause the order. No label can be bought until you take it off hold.",
  },
  {
    value: "shipped",
    label: "Shipped (no label)",
    help: "For local pickup or hand delivery.",
  },
] as const;

export function StatusDialog({
  rows,
  onClose,
  run,
}: {
  rows: ListRow[];
  onClose: () => void;
  run: RunBulk;
}) {
  const [choice, setChoice] = useState<(typeof STATUS_CHOICES)[number]["value"]>("on_hold");

  return (
    <Modal title="Change fulfillment status" onClose={onClose}>
      <p className="mt-2 text-sm text-ink-600">
        Set the status of {countLabel(rows.length)}. Orders that cannot move to that status (for
        example a shipped order that cannot be put on hold) are skipped and listed afterwards.
      </p>
      <fieldset className="mt-4 space-y-2">
        <legend className="sr-only">New status</legend>
        {STATUS_CHOICES.map((status) => (
          <label key={status.value} className={optionBox}>
            <input
              type="radio"
              name="status"
              value={status.value}
              checked={choice === status.value}
              onChange={() => setChoice(status.value)}
              className="mt-1"
            />
            <span>
              <span className="block text-sm font-medium">{status.label}</span>
              <span className="block text-sm text-ink-600">{status.help}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {choice === "shipped" ? (
        <p className="mt-3 rounded-md border border-amber-600 bg-amber-50 p-3 text-sm text-amber-950">
          &quot;Shipped (no label)&quot; does not buy postage and does not email the customer. It only
          marks the order as shipped. To ship with a label, use Buy shipping labels instead.
        </p>
      ) : null}
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onClose} className={secondaryButton}>
          Cancel
        </button>
        <button
          type="button"
          className={primaryButton}
          onClick={() => {
            const ids = rows.map((row) => row.id);
            onClose();
            run(() => bulkSetFulfillmentAction(ids, choice));
          }}
        >
          Change status
        </button>
      </div>
    </Modal>
  );
}

type Outcome = { ok: boolean; text: string };

/**
 * Confirm, then buy one label per request, one after another. Each purchase is
 * independent and safe to repeat, so a failure (or leaving the page) never leaves
 * an order half done and never buys a second label.
 */
export function BuyLabelsDialog({
  rows: currentRows,
  onClose,
}: {
  rows: ListRow[];
  onClose: () => void;
}) {
  const router = useRouter();
  // Frozen when the dialog opens: the list refreshes behind it as orders ship, and the
  // results shown here must keep describing the orders that were selected.
  const [rows] = useState(currentRows);
  const checked = rows.map((row) => ({ row, check: labelEligibility(row) }));
  const eligible = checked.flatMap((c) => (c.check.ok ? [c.row] : []));
  const skipped = checked.flatMap((c) => (c.check.ok ? [] : [{ row: c.row, reason: c.check.reason }]));

  const [phase, setPhase] = useState<"confirm" | "running" | "done">("confirm");
  const [position, setPosition] = useState(0);
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [stopped, setStopped] = useState(false);
  const started = useRef(false);
  const stopRequested = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function start() {
    if (started.current) return;
    started.current = true;
    setPhase("running");
    let attempted = 0;
    for (const row of eligible) {
      if (stopRequested.current || !alive.current) break;
      attempted += 1;
      setPosition(attempted);
      let outcome: Outcome;
      try {
        const result = await buyLabelForOrderAction(row.id);
        outcome = result.ok
          ? { ok: true, text: "Label bought." }
          : { ok: false, text: result.error };
        if (result.ok && result.message.includes("could not be sent")) {
          outcome = { ok: true, text: "Label bought, but the shipped email could not be sent." };
        }
      } catch {
        outcome = {
          ok: false,
          text: "The request failed. Refresh the page to see whether this label was bought before trying again.",
        };
      }
      if (alive.current) setOutcomes((previous) => ({ ...previous, [row.id]: outcome }));
    }
    if (!alive.current) return;
    setStopped(attempted < eligible.length);
    setPhase("done");
    router.refresh();
  }

  const done = Object.keys(outcomes).length;
  const bought = eligible.filter((row) => outcomes[row.id]?.ok);
  const failed = eligible.filter((row) => outcomes[row.id] && !outcomes[row.id].ok);
  const notTried = eligible.filter((row) => !outcomes[row.id]);

  return (
    <Modal title="Buy shipping labels" onClose={onClose} locked={phase === "running"}>
      {phase === "confirm" ? (
        <>
          {eligible.length === 0 ? (
            <p className="mt-3 text-sm text-ink-900">
              None of the selected orders can have a label bought right now.
            </p>
          ) : (
            <p className="mt-3 text-sm text-ink-900">
              <strong>{countLabel(eligible.length)}</strong> will get a label, using the package shown.
              Postage is charged to your Shippo account and each customer is emailed their tracking link.
            </p>
          )}

          {eligible.length > 0 ? (
            <ul aria-label="Labels to buy" className="mt-3 divide-y divide-line rounded-md border border-line text-sm">
              {eligible.map((row) => (
                <li key={row.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
                  <span className="font-medium">
                    {row.number} <span className="font-normal text-ink-600">{row.customer}</span>
                  </span>
                  <span className="text-ink-900">{row.packageName}</span>
                </li>
              ))}
            </ul>
          ) : null}

          {skipped.length > 0 ? (
            <>
              <h3 className="mt-4 text-sm font-semibold">
                Will be skipped ({skipped.length})
              </h3>
              <ul className="mt-2 divide-y divide-line rounded-md border border-line bg-cream-300 text-sm">
                {skipped.map(({ row, reason }) => (
                  <li key={row.id} className="px-3 py-2">
                    <span className="font-medium">{row.number}</span>{" "}
                    <span className="text-ink-900">{reason}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <div className="mt-6 flex justify-end gap-3">
            <button type="button" onClick={onClose} className={secondaryButton}>
              Cancel
            </button>
            {eligible.length > 0 ? (
              <button type="button" onClick={start} className={primaryButton}>
                Buy {eligible.length} {eligible.length === 1 ? "label" : "labels"}
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <p role="status" className="mt-3 text-sm font-medium text-ink-900">
            {phase === "running"
              ? `Buying ${position} of ${eligible.length}...`
              : stopped
                ? `Stopped. ${bought.length} bought, ${failed.length} failed, ${notTried.length} not tried.`
                : `Done. ${bought.length} bought${failed.length ? `, ${failed.length} failed` : ""}.`}
          </p>
          <progress
            aria-label="Label purchase progress"
            value={done}
            max={eligible.length}
            className="mt-2 h-3 w-full accent-sage-700"
          />
          <ul className="mt-3 divide-y divide-line rounded-md border border-line text-sm">
            {eligible.map((row) => {
              const outcome = outcomes[row.id];
              return (
                <li key={row.id} className="flex flex-wrap justify-between gap-x-4 px-3 py-2">
                  <span className="font-medium">{row.number}</span>
                  <span
                    className={
                      outcome ? (outcome.ok ? "text-green-800" : "font-medium text-red-700") : "text-ink-600"
                    }
                  >
                    {outcome ? outcome.text : phase === "running" ? "Waiting" : "Not tried"}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-sm text-ink-600">
            {phase === "running"
              ? "Keep this page open until it finishes. If it closes, labels already bought stay bought and nothing is bought twice."
              : failed.length > 0
                ? "Read the message beside each failed order, fix the problem, then select those orders and try again."
                : ""}
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            {phase === "running" ? (
              <button
                type="button"
                className={secondaryButton}
                onClick={() => {
                  stopRequested.current = true;
                }}
              >
                Stop after this label
              </button>
            ) : (
              <>
                {bought.length > 0 ? (
                  <>
                    <a
                      href={printUrl("labels", bought.map((row) => row.id))}
                      target="_blank"
                      rel="noopener"
                      className={`${primaryButton} inline-block`}
                    >
                      Print {bought.length} {bought.length === 1 ? "label" : "labels"}
                      <NewTabNote />
                    </a>
                    <a
                      href={printUrl("packing-slips", bought.map((row) => row.id))}
                      target="_blank"
                      rel="noopener"
                      className={`${secondaryButton} inline-block`}
                    >
                      Print packing slips
                      <NewTabNote />
                    </a>
                  </>
                ) : null}
                <button type="button" onClick={onClose} className={`${secondaryButton} ${focusRing}`}>
                  Close
                </button>
              </>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}
