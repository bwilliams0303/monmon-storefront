import type { Metadata } from "next";
import { ProductGrid } from "@/components/product-grid";
import { getActiveProducts } from "@/lib/catalog/queries";
import { SITE_NAME } from "@/lib/site";

const TITLE = "All products";
const DESCRIPTION = `Shop everything from ${SITE_NAME}.`;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/collections/all" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/collections/all" },
};

export default async function AllProductsPage() {
  const products = await getActiveProducts();

  return (
    <>
      <h1 className="heading-serif mb-12 text-4xl">
        {TITLE}
      </h1>
      <ProductGrid products={products} />
    </>
  );
}
