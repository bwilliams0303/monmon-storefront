import type { CollectionKind } from "@/lib/db";
import { Field } from "./action-form";
import { inputClass } from "./styles";

type Option = { id: number; name: string; selected: boolean };

/**
 * The Print and Cut selects of a product form. A product has one of each. If an older product is
 * in more than one, the select starts on "Keep as it is" with a short warning, and nothing changes
 * until the admin picks one. The server reads "keep" as "leave these alone".
 */
export function PrintCutFields({
  collections,
}: {
  /** Every collection (with its kind); only prints and cuts are used here. */
  collections: { id: number; name: string; kind: CollectionKind; selected: boolean }[];
}) {
  const prints = collections.filter((c) => c.kind === "print");
  const cuts = collections.filter((c) => c.kind === "cut");
  return (
    <>
      <KindSelect
        name="printId"
        label="Print"
        hint="The fabric pattern, like Alpine Deer."
        noun="print"
        options={prints}
      />
      <KindSelect
        name="cutId"
        label="Cut"
        hint="Who it's made for, like Men or Baby."
        noun="cut"
        options={cuts}
      />
    </>
  );
}

function KindSelect({
  name,
  label,
  hint,
  noun,
  options,
}: {
  name: string;
  label: string;
  hint: string;
  noun: string;
  options: Option[];
}) {
  const current = options.filter((o) => o.selected);
  const several = current.length > 1;
  return (
    <div>
      <Field label={label} name={name} hint={hint}>
        <select
          name={name}
          defaultValue={several ? "keep" : current.length === 1 ? String(current[0].id) : ""}
          className={inputClass}
        >
          {several ? <option value="keep">Keep as it is ({current.map((o) => o.name).join(" and ")})</option> : null}
          <option value="">None</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </Field>
      {several ? (
        <p className="mt-1 rounded-md bg-amber-100 px-3 py-2 text-sm text-amber-900">
          This product is in {current.length} {noun}s ({current.map((o) => o.name).join(", ")}), but a
          product should have just one. Pick one above to fix it, or leave it as it is.
        </p>
      ) : null}
    </div>
  );
}
