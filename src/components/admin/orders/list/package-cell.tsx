"use client";

import { useOptimistic, useState, useTransition } from "react";
import { bulkSetPackageAction } from "@/lib/admin/orders/actions";
import { SHIPPING_PROBLEM_BADGES, canEditPackage, type ListRow, type PresetOption } from "./helpers";
import { focusRing } from "./modal";

/** What a label would use: "Large poly mailer · 3 lb 9 oz", or a badge saying why that is unknown. */
function Summary({ row }: { row: ListRow }) {
  if (row.problem) {
    return (
      <span
        title={row.problem.message}
        className="mt-1 block w-fit rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-900"
      >
        {SHIPPING_PROBLEM_BADGES[row.problem.kind]}
      </span>
    );
  }
  if (!row.packageName) return <span className="text-ink-600">None</span>;
  return (
    <span className="mt-1 block text-xs text-ink-900">
      {row.packageName}
      {row.weightLabel ? ` · ${row.weightLabel}${row.weightFromScale ? " (scale)" : ""}` : ""}
    </span>
  );
}

/**
 * The Package column: a select that saves straight away for orders that can still
 * change, then the package and weight a label would use. Plain text for shipped and
 * canceled orders.
 */
export function PackageCell({ row, presets }: { row: ListRow; presets: PresetOption[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useOptimistic(row.packagePresetId ?? "");

  if (!canEditPackage(row)) {
    return (
      <span className="text-ink-600">
        <Summary row={row} />
      </span>
    );
  }

  function change(value: string) {
    const next = value === "" ? null : Number(value);
    setError(null);
    startTransition(async () => {
      setShown(value === "" ? "" : Number(value));
      try {
        const response = await bulkSetPackageAction([row.id], next);
        if (response.error !== null) setError(response.error);
        else if (!response.results[0].ok) setError(response.results[0].error);
      } catch {
        setError("Could not save. Try again.");
      }
    });
  }

  return (
    <div>
      <select
        aria-label={`Package for ${row.number}`}
        value={shown}
        disabled={pending}
        onChange={(event) => change(event.target.value)}
        className={`w-full min-w-36 rounded-md border border-line bg-cream-100 px-2 py-1.5 text-sm ${focusRing}`}
      >
        <option value="">Recommended</option>
        {presets.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {preset.name}
          </option>
        ))}
      </select>
      {pending ? <p className="mt-1 text-xs text-ink-600">Saving...</p> : <Summary row={row} />}
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
