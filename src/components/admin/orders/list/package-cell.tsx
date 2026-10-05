"use client";

import { useOptimistic, useState, useTransition } from "react";
import { bulkSetPackageAction } from "@/lib/admin/orders/actions";
import { canEditPackage, type ListRow, type PresetOption } from "./helpers";
import { focusRing } from "./modal";

/**
 * The Package column: a select that saves straight away for orders that can still
 * change, plain text for shipped and canceled ones.
 */
export function PackageCell({ row, presets }: { row: ListRow; presets: PresetOption[] }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useOptimistic(row.packagePresetId ?? "");

  if (!canEditPackage(row)) {
    return <span className="text-neutral-700">{row.packageName ?? "None"}</span>;
  }

  const defaultName = presets.find((preset) => preset.isDefault)?.name ?? presets[0]?.name;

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
        className={`w-full min-w-36 rounded-md border border-neutral-400 bg-white px-2 py-1.5 text-sm ${focusRing}`}
      >
        <option value="">Default{defaultName ? ` (${defaultName})` : ""}</option>
        {presets.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {preset.name}
          </option>
        ))}
      </select>
      {pending ? <p className="mt-1 text-xs text-neutral-700">Saving...</p> : null}
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
