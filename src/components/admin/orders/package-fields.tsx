import type { PackagePreset } from "@/lib/db/schema";

const input =
  "mt-1 block w-full rounded-md border border-neutral-400 bg-white px-3 py-2 text-base";

function Field({
  label,
  name,
  defaultValue,
  numeric,
}: {
  label: string;
  name: string;
  defaultValue?: string | number;
  numeric?: boolean;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-neutral-900">
        {label}
        <input
          name={name}
          required
          defaultValue={defaultValue}
          inputMode={numeric ? "decimal" : undefined}
          maxLength={numeric ? 8 : 60}
          className={input}
        />
      </label>
    </div>
  );
}

/** The inputs shared by the "add" and "edit" package forms (server component). */
export function PackageFields({ preset }: { preset?: PackagePreset }) {
  return (
    <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
      <div className="col-span-2 sm:col-span-5">
        <Field label="Name (for example, Small box)" name="name" defaultValue={preset?.name} />
      </div>
      <Field label="Length (in)" name="lengthIn" defaultValue={preset?.lengthIn} numeric />
      <Field label="Width (in)" name="widthIn" defaultValue={preset?.widthIn} numeric />
      <Field label="Height (in)" name="heightIn" defaultValue={preset?.heightIn} numeric />
      <Field label="Weight (oz)" name="weightOz" defaultValue={preset?.weightOz} numeric />
      <label className="flex items-end gap-2 pb-2 text-sm text-neutral-900">
        <input type="checkbox" name="isDefault" defaultChecked={preset?.isDefault} className="size-4" />
        Default
      </label>
    </div>
  );
}
