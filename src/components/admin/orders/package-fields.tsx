import type { PackagePreset } from "@/lib/db/schema";

const input =
  "mt-1 block w-full rounded-md border border-line bg-cream-100 px-3 py-2 text-base";

function Field({
  label,
  name,
  defaultValue,
  numeric,
  required = true,
  hint,
  hintId,
}: {
  label: string;
  name: string;
  defaultValue?: string | number | null;
  numeric?: boolean;
  required?: boolean;
  hint?: string;
  /** Unique on the page, since the packages page shows one form per package. */
  hintId?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-ink-900">
        {label}
        <input
          name={name}
          required={required}
          defaultValue={defaultValue ?? undefined}
          inputMode={numeric ? "decimal" : undefined}
          maxLength={numeric ? 8 : 60}
          aria-describedby={hint ? hintId : undefined}
          className={input}
        />
      </label>
      {hint ? (
        <p id={hintId} className="mt-1 text-xs text-ink-600">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** The inputs shared by the "add" and "edit" package forms (server component). */
export function PackageFields({ preset }: { preset?: PackagePreset }) {
  const hintId = (name: string) => `package-${preset?.id ?? "new"}-${name}-hint`;
  return (
    <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
      <div className="col-span-2 sm:col-span-5">
        <Field label="Name (for example, Small box)" name="name" defaultValue={preset?.name} />
      </div>
      <Field label="Inside length (in)" name="lengthIn" defaultValue={preset?.lengthIn} numeric />
      <Field label="Inside width (in)" name="widthIn" defaultValue={preset?.widthIn} numeric />
      <Field label="Inside height (in)" name="heightIn" defaultValue={preset?.heightIn} numeric />
      <Field
        label="Empty weight (oz)"
        name="weightOz"
        defaultValue={preset?.weightOz}
        numeric
        hint="What the empty package weighs."
        hintId={hintId("weightOz")}
      />
      <Field
        label="Holds up to (oz)"
        name="maxContentsOz"
        defaultValue={preset?.maxContentsOz}
        numeric
        required={false}
        hint="Optional. The most the items inside may weigh. Leave blank for no weight limit."
        hintId={hintId("maxContentsOz")}
      />
    </div>
  );
}
