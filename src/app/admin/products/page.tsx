import type { Metadata } from "next";
import Link from "next/link";
import { listProducts, type ProductListRow } from "@/lib/admin/catalog/products";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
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
          <label htmlFor="q" className="block text-sm font-medium text-ink-900">
            Search by name
          </label>
          <input id="q" name="q" defaultValue={q} className={`${inputClass} mt-1 w-64`} />
        </div>
        <div>
          <label htmlFor="status" className="block text-sm font-medium text-ink-900">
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

      {rows.length === 0 ? (
        <p className="mt-8 text-ink-600">
          {q || status ? "No products match that search." : "No products yet. Add your first one."}
        </p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-ink-600">
                <th scope="col" className="py-2 pr-3 font-medium">
                  <span className="sr-only">Photo</span>
                </th>
                <th scope="col" className="py-2 pr-3 font-medium">Name</th>
                <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                <th scope="col" className="py-2 pr-3 text-right font-medium">Sizes/colors</th>
                <th scope="col" className="py-2 text-right font-medium">Available to buy</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <ProductRow key={row.id} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProductRow({ row }: { row: ProductListRow }) {
  return (
    <tr className="border-b border-line">
      <td className="py-2 pr-3">
        {row.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element -- already-resized WebP from our own storage
          <img src={row.thumbnail.url} alt="" width={48} height={48} className="h-12 w-12 rounded object-cover" />
        ) : (
          <div className="h-12 w-12 rounded bg-cream-300" aria-hidden />
        )}
      </td>
      <td className="py-2 pr-3">
        <Link href={`/admin/products/${row.id}`} className={linkClass}>
          {row.name}
        </Link>
      </td>
      <td className="py-2 pr-3">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles[row.status]}`}>
          {row.status === "active" ? "Live" : row.status[0].toUpperCase() + row.status.slice(1)}
        </span>
      </td>
      <td className="py-2 pr-3 text-right tabular-nums">{row.variantCount}</td>
      <td className="py-2 text-right tabular-nums">{row.available}</td>
    </tr>
  );
}
