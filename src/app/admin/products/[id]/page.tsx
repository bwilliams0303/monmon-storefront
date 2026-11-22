import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/admin/catalog/action-form";
import { ImagesSection } from "@/components/admin/catalog/images-section";
import { ProductForm } from "@/components/admin/catalog/product-form";
import { cardClass, linkClass, statusStyles } from "@/components/admin/catalog/styles";
import { VariantsSection } from "@/components/admin/catalog/variants-section";
import { idSchema } from "@/lib/admin/catalog/parse";
import { deleteProductAction } from "@/lib/admin/catalog/product-actions";
import { getProductForAdmin } from "@/lib/admin/catalog/products";
import { requireAdmin } from "@/lib/auth/dal";
import { getDb } from "@/lib/db";
import { listVideoUploads } from "@/lib/videos/service";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage(props: PageProps<"/admin/products/[id]">) {
  const { id: rawId } = await props.params;
  await requireAdmin(`/admin/products/${encodeURIComponent(rawId)}`);

  const id = idSchema.safeParse(rawId);
  if (!id.success) notFound();
  const detail = await getProductForAdmin(getDb(), id.data);
  if (!detail) notFound();

  const { product } = detail;
  const created = (await props.searchParams).created;
  const pendingVideos = (await listVideoUploads(product.id)).map((v) => ({
    id: v.id,
    fileName: v.fileName,
    status: v.status,
    error: v.error,
  }));
  const canDelete = product.status === "draft" && !detail.hasOrders;

  return (
    <div className="max-w-3xl space-y-10">
      <header>
        <Link href="/admin/products" className={`${linkClass} text-sm`}>
          Back to products
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <h1 className="heading-serif text-3xl">{product.name}</h1>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusStyles[product.status]}`}>
            {product.status === "active" ? "Live" : product.status[0].toUpperCase() + product.status.slice(1)}
          </span>
        </div>
        {product.status === "active" ? (
          <p className="mt-1 text-sm">
            <Link href={`/products/${product.slug}`} className={linkClass}>
              View in the store
            </Link>
          </p>
        ) : null}
        {created ? (
          <p role="status" className="mt-4 rounded-md bg-green-100 px-4 py-3 text-sm text-green-900">
            Draft created. Next: add sizes and colors, add photos, then set the status to Live.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="details-heading">
        <h2 id="details-heading" className="mb-3 text-lg font-semibold text-moss">
          Details
        </h2>
        <ProductForm detail={detail} />
      </section>

      <section aria-labelledby="variants-heading">
        <h2 id="variants-heading" className="mb-1 text-lg font-semibold text-moss">
          Sizes, colors and stock
        </h2>
        <p className="mb-3 text-sm text-stone">
          &quot;On hand&quot; is what you have on the shelf. Items in someone&apos;s checkout are held for
          15 minutes, and &quot;Available&quot; is what is left to buy. After a return, add the item back
          here by raising &quot;On hand&quot;.
        </p>
        <VariantsSection productId={product.id} variants={detail.variants} />
      </section>

      <section aria-labelledby="photos-heading">
        <h2 id="photos-heading" className="mb-3 text-lg font-semibold text-moss">
          Photos and videos
        </h2>
        <ImagesSection
          productId={product.id}
          images={detail.images}
          variants={detail.variants}
          pendingVideos={pendingVideos}
        />
      </section>

      <section aria-labelledby="remove-heading" className={cardClass}>
        <h2 id="remove-heading" className="mb-2 text-lg font-semibold text-moss">
          Remove this product
        </h2>
        {canDelete ? (
          <ActionForm action={deleteProductAction}>
            <p className="mb-3 text-sm text-stone">
              This draft has never been ordered, so it can be deleted for good, along with its photos.
            </p>
            <input type="hidden" name="productId" value={product.id} />
            <SubmitButton
              variant="danger"
              pendingLabel="Deleting..."
              confirm={`Delete "${product.name}" for good? This can't be undone.`}
            >
              Delete this draft
            </SubmitButton>
          </ActionForm>
        ) : (
          <p className="text-sm text-stone">
            {detail.hasOrders
              ? "This product has been ordered, so it can't be deleted (your order history needs it). To stop selling it, set the status to Archived."
              : "To stop selling a live product, set its status to Archived. Only drafts can be deleted."}
          </p>
        )}
      </section>
    </div>
  );
}
