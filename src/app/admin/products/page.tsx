import type { Metadata } from "next";
import Link from "next/link";
import { listProducts, type ProductListRow } from "@/lib/admin/catalog/products";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { ActionForm, SubmitButton } from "@/components/admin/catalog/action-form";
import { ArrowDownIcon, ArrowUpDoubleIcon, ArrowUpIcon } from "@/components/icons";
import { moveProductAction } from "@/lib/admin/catalog/product-actions";
import {
  inputClass,
  linkClass,
  primaryButtonClass,
  secondaryButtonClass,
  statusStyles,
} from "@/components/admin/catalog/styles";

export const metadata: Metadata = { title: "Products" };

const STATUSES = ["draft", "active", "archived"] as const;

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

export default async function AdminProductsPage(props: PageProps<"/admin/products">) {
  await requireAdmin("/admin/products");
  const params = await props.searchParams;
  const q = one(params.q).slice(0, 100);
  const status = STATUSES.find((s) => s === one(params.status));
  const rows = await listProducts(getDb(), { q, status });
  // Moving only makes sense in the full list: "earlier" would mean earlier than hidden products.
  const filtered = Boolean(q || status);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="heading-serif text-3xl">Products</h1>
        <Link href="/admin/products/new" className={primaryButtonClass}>
          Add a product
        </Link>
      </div>

      {one(params.deleted) ? (
        <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-900">
          The product was deleted.
        </p>
      ) : null}

      <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="q" className="block text-sm font-medium text-moss">
            Search by name
          </label>
          <input id="q" name="q" defaultValue={q} className={`${inputClass} mt-1 w-64`} />
        </div>
        <div>
          <label htmlFor="status" className="block text-sm font-medium text-moss">
            Status
          </label>
          <select id="status" name="status" defaultValue={status ?? ""} className={`${inputClass} mt-1`}>
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="active">Live</option>
            <option value="archived">Archived</option>
          </select>
        </div>
        <button type="submit" className={secondaryButtonClass}>
          Search
        </button>
        {q || status ? (
          <Link href="/admin/products" className={`${linkClass} pb-2 text-sm`}>
            Clear
          </Link>
        ) : null}
      </form>

      <p className="mt-4 text-sm text-stone">
        This is the order shoppers see in Shop All. Use the arrows to move a product earlier or later. The double arrow moves it to the top.
        {filtered ? " Clear the search to change the order." : null}
      </p>

      {rows.length === 0 ? (
        <p className="mt-8 text-stone">
          {q || status ? "No products match that search." : "No products yet. Add your first one."}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[56rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-stone">
                <th scope="col" className="py-2 pr-3 font-medium">
                  <span className="sr-only">Photo</span>
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">Place</th>
                <th scope="col" className="py-2 pr-3 font-medium">Name</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Sizes/colors</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Available to buy</th>
                <th scope="col" className="py-2 font-medium">
                  <span className="sr-only">Change the order</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <ProductRow key={row.id} row={row} place={index + 1} total={rows.length} movable={!filtered} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// Arrows only (owner, 2026-11-22). Each button still has its full name for screen readers and as
// a tooltip.
const MOVES = [
  ["top", "Move to top", ArrowUpDoubleIcon],
  ["up", "Move earlier", ArrowUpIcon],
  ["down", "Move later", ArrowDownIcon],
] as const;

/** A square, 44px icon button in the admin's secondary colours. */
const arrowButtonClass =
  "flex h-11 w-11 items-center justify-center rounded-md border border-line bg-cream text-moss hover:bg-oat focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive disabled:opacity-60";

function ProductRow({
  row,
  place,
  total,
  movable,
}: {
  row: ProductListRow;
  place: number;
  total: number;
  movable: boolean;
}) {
  return (
    <tr className="border-b border-line">
      <td className="py-2 pr-3">
        {row.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element -- already-resized WebP from our own storage
          <img src={row.thumbnail.url} alt="" width={48} height={48} className="h-12 w-12 rounded object-cover" />
        ) : (
          <div className="h-12 w-12 rounded bg-oat" aria-hidden />
        )}
      </td>
      <td className="py-2 pr-3 tabular-nums text-stone">
        {movable ? `${place} of ${total}` : null}
      </td>
      <td className="py-2 pr-3">
        <Link href={`/admin/products/${row.id}`} className={linkClass}>
          {row.name}
        </Link>
        {/* Phones and tablets: the table scrolls sideways, so the buttons sit under the name where
            they are always in view. Wide screens show them in the last column instead. */}
        {movable ? <MoveButtons row={row} place={place} total={total} className="mt-2 lg:hidden" /> : null}
      </td>
      <td className="py-2 pr-3">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles[row.status]}`}>
          {row.status === "active" ? "Live" : row.status[0].toUpperCase() + row.status.slice(1)}
        </span>
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">{row.variantCount}</td>
      <td className="py-2 pr-3 text-right tabular-nums">{row.available}</td>
      <td className="py-2">
        {movable ? <MoveButtons row={row} place={place} total={total} className="hidden lg:flex" /> : null}
      </td>
    </tr>
  );
}

function MoveButtons({
  row,
  place,
  total,
  className,
}: {
  row: ProductListRow;
  place: number;
  total: number;
  className: string;
}) {
  return (
    <div className={`flex gap-2 ${className}`}>
      {MOVES.map(([move, label, Icon]) =>
        (move === "down" ? place < total : place > 1) ? (
          <ActionForm key={move} action={moveProductAction} quiet>
            <input type="hidden" name="productId" value={row.id} />
            <input type="hidden" name="move" value={move} />
            <SubmitButton
              className={arrowButtonClass}
              pendingLabel="..."
              ariaLabel={`${label}: ${row.name}`}
              title={label}
            >
              <Icon size={20} />
            </SubmitButton>
          </ActionForm>
        ) : (
          // An empty slot keeps the arrows in the same columns on the first and last rows.
          <span key={move} className="h-11 w-11" aria-hidden="true" />
        ),
      )}
    </div>
  );
}
