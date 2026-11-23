import { eq, inArray } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import {
  getActiveProducts,
  getCollectionBySlug,
  getCollectionCoverImages,
  getListingDetails,
  getPrintSummaries,
  getProductBySlug,
  getProductsInCollection,
  getShopTaxonomy,
  getSitemapEntries,
  searchProducts,
} from "./queries";
import { PRINT_ORDER } from "./shop";
import {
  collections,
  createTestDb,
  databaseUrl,
  images,
  productCollections,
  products,
  stockHolds,
  tag,
  variants,
  type TestTx,
} from "./test-db";

describe.skipIf(!databaseUrl)("catalog queries (integration)", () => {
  const { pool, inRollback } = createTestDb();
  afterAll(() => pool.end());

  type Seed = {
    status?: "draft" | "active" | "archived";
    variants: {
      color: string;
      size: string;
      priceCents: number;
      compareAtCents?: number;
      stock: number;
      active?: boolean;
    }[];
  };

  async function insertProduct(tx: TestTx, id: string, seed: Seed) {
    const [product] = await tx
      .insert(products)
      .values({ slug: `test-${id}`, name: `Test ${id}`, status: seed.status ?? "active" })
      .returning();
    const rows = await tx
      .insert(variants)
      .values(
        seed.variants.map((v, i) => ({
          productId: product.id,
          sku: `TEST-${id}-${i}`,
          position: i,
          ...v,
        })),
      )
      .returning();
    return { product, variants: rows };
  }

  const imageValues = (productId: number, variantId: number | null, position: number) => ({
    productId,
    variantId,
    alt: "alt",
    url400: "/x-400.webp",
    url800: "/x-800.webp",
    url1600: "/x-1600.webp",
    width: 1600,
    height: 2000,
    position,
  });

  it("returns only active products, with price and sold-out state", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      await insertProduct(tx, `${id}-live`, {
        variants: [
          { color: "Black", size: "S", priceCents: 2800, stock: 0 },
          { color: "Black", size: "M", priceCents: 3200, stock: 1 },
        ],
      });
      await insertProduct(tx, `${id}-soldout`, {
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 0 }],
      });
      await insertProduct(tx, `${id}-draft`, {
        status: "draft",
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 5 }],
      });
      await insertProduct(tx, `${id}-archived`, {
        status: "archived",
        variants: [{ color: "Black", size: "S", priceCents: 1000, stock: 5 }],
      });

      const list = (await getActiveProducts({}, tx)).filter((p) =>
        p.slug.startsWith(`test-${id}`),
      );
      expect(list.map((p) => p.slug).sort()).toEqual([
        `test-${id}-live`,
        `test-${id}-soldout`,
      ]);
      const live = list.find((p) => p.slug.endsWith("-live"))!;
      expect(live.prices.sort()).toEqual([2800, 3200]);
      expect(live.soldOut).toBe(false);
      expect(list.find((p) => p.slug.endsWith("-soldout"))!.soldOut).toBe(true);
    });
  });

  it("ignores inactive variants and treats fully held stock as sold out", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const { variants: rows } = await insertProduct(tx, id, {
        variants: [
          { color: "Black", size: "S", priceCents: 1000, stock: 2 },
          { color: "Black", size: "M", priceCents: 9000, stock: 9, active: false },
        ],
      });
      await tx.insert(stockHolds).values({
        variantId: rows[0].id,
        quantity: 2,
        expiresAt: new Date(Date.now() + 60_000),
      });

      const card = (await getActiveProducts({}, tx)).find((p) => p.slug === `test-${id}`)!;
      expect(card.prices).toEqual([1000]);
      expect(card.soldOut).toBe(true);

      const detail = (await getProductBySlug(`test-${id}`, tx))!;
      expect(detail.variants).toHaveLength(1);
      expect(detail.variants[0].available).toBe(0);
    });
  });

  it("returns product detail with ordered images and per-variant availability", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const { product, variants: rows } = await insertProduct(tx, id, {
        variants: [
          { color: "Black", size: "S", priceCents: 1000, stock: 4 },
          { color: "White", size: "S", priceCents: 1000, stock: 0 },
        ],
      });
      await tx
        .insert(images)
        .values([
          imageValues(product.id, rows[1].id, 1),
          imageValues(product.id, null, 0),
        ]);

      const detail = (await getProductBySlug(`test-${id}`, tx))!;
      expect(detail.name).toBe(`Test ${id}`);
      expect(detail.variants.map((v) => [v.color, v.available])).toEqual([
        ["Black", 4],
        ["White", 0],
      ]);
      expect(detail.images.map((i) => i.variantId)).toEqual([null, rows[1].id]);
    });
  });

  it("returns null for unknown, draft and archived products", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      await insertProduct(tx, `${id}-d`, { status: "draft", variants: v });
      await insertProduct(tx, `${id}-a`, { status: "archived", variants: v });
      expect(await getProductBySlug(`test-${id}-d`, tx)).toBeNull();
      expect(await getProductBySlug(`test-${id}-a`, tx)).toBeNull();
      expect(await getProductBySlug(`test-${id}-missing`, tx)).toBeNull();
    });
  });

  it("lists collections and their active products in position order", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      const first = await insertProduct(tx, `${id}-1`, { variants: v });
      const second = await insertProduct(tx, `${id}-2`, { variants: v });
      const draft = await insertProduct(tx, `${id}-3`, { status: "draft", variants: v });
      const [collection] = await tx
        .insert(collections)
        .values({ slug: `test-${id}`, name: `Collection ${id}` })
        .returning();
      await tx.insert(productCollections).values([
        { productId: first.product.id, collectionId: collection.id, position: 2 },
        { productId: second.product.id, collectionId: collection.id, position: 1 },
        { productId: draft.product.id, collectionId: collection.id, position: 0 },
      ]);

      expect((await getCollectionBySlug(`test-${id}`, tx))?.id).toBe(collection.id);
      expect(await getCollectionBySlug(`test-${id}-nope`, tx)).toBeNull();

      const list = await getProductsInCollection(collection.id, tx);
      expect(list.map((p) => p.slug)).toEqual([`test-${id}-2`, `test-${id}-1`]);
    });
  });

  it("picks each collection's cover: the first photo of its first active product that has one", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      const draft = await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
      const noPhoto = await insertProduct(tx, `${id}-bare`, { variants: v });
      const first = await insertProduct(tx, `${id}-1`, { variants: v });
      const second = await insertProduct(tx, `${id}-2`, { variants: v });
      const [withPhotos, empty] = await tx
        .insert(collections)
        .values([
          { slug: `test-${id}-a`, name: `A ${id}` },
          { slug: `test-${id}-b`, name: `B ${id}` },
        ])
        .returning();
      await tx.insert(productCollections).values([
        { productId: draft.product.id, collectionId: withPhotos.id, position: 0 },
        { productId: noPhoto.product.id, collectionId: withPhotos.id, position: 1 },
        { productId: first.product.id, collectionId: withPhotos.id, position: 2 },
        { productId: second.product.id, collectionId: withPhotos.id, position: 3 },
        { productId: noPhoto.product.id, collectionId: empty.id, position: 0 },
      ]);
      const inserted = await tx
        .insert(images)
        .values([
          imageValues(draft.product.id, null, 0),
          imageValues(first.product.id, null, 1),
          imageValues(first.product.id, null, 0),
          imageValues(second.product.id, null, 0),
        ])
        .returning();

      const covers = await getCollectionCoverImages([withPhotos.id, empty.id], tx);
      expect(covers.get(withPhotos.id)?.id).toBe(inserted[2].id);
      expect(covers.has(empty.id)).toBe(false);
      expect(await getCollectionCoverImages([], tx)).toEqual(new Map());
    });
  });

  it("searches active products by name or description, matching text literally", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      const byName = await insertProduct(tx, `${id}-name`, { variants: v });
      const byDescription = await insertProduct(tx, `${id}-desc`, { variants: v });
      const draft = await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
      await tx.update(products).set({ name: `Zqxv Flannel ${id}` }).where(eq(products.id, byName.product.id));
      await tx
        .update(products)
        .set({ description: `Made of zqxv flannel ${id}`, name: `Plain ${id}` })
        .where(eq(products.id, byDescription.product.id));
      await tx.update(products).set({ name: `Zqxv draft ${id}` }).where(eq(products.id, draft.product.id));

      const found = await searchProducts(`  ZQXV flannel ${id} `, tx);
      // Case-insensitive, trimmed, the name match first, drafts never.
      expect(found.map((p) => p.slug)).toEqual([`test-${id}-name`, `test-${id}-desc`]);

      // Wildcards are literal, and very short text is ignored.
      expect(await searchProducts("%", tx)).toEqual([]);
      expect(await searchProducts("z", tx)).toEqual([]);
      expect(await searchProducts(`zqxv_flannel ${id}`, tx)).toEqual([]);
      expect(await searchProducts(`zqxv%${id}`, tx)).toEqual([]);
    });
  });

  it("returns sizes in variant order and the description for listings", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const { product } = await insertProduct(tx, id, {
        variants: [
          { color: "Black", size: "M", priceCents: 1000, stock: 1 },
          { color: "Black", size: "L", priceCents: 1000, stock: 1 },
          { color: "White", size: "M", priceCents: 1000, stock: 1 },
          { color: "White", size: "XL", priceCents: 1000, stock: 1, active: false },
        ],
      });
      const details = await getListingDetails([product.id], tx);
      expect(details.get(product.id)?.sizes).toEqual(["M", "L"]);
      expect((await getListingDetails([], tx)).size).toBe(0);
    });
  });

  describe("shop taxonomy and print summaries", () => {
    // Uses the real print and audience slugs, which may already exist in a seeded database, so
    // everything is looked up by product id and each test rolls back.
    async function seedShop(tx: TestTx) {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 4000, stock: 1 }];
      const pricey = await insertProduct(tx, `${id}-pricey`, {
        variants: [{ color: "Black", size: "S", priceCents: 6000, stock: 1 }],
      });
      const cheap = await insertProduct(tx, `${id}-cheap`, { variants: v });
      const draft = await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
      const slugs = ["blossom", "women", "men"];
      const existing = await tx.select().from(collections).where(inArray(collections.slug, slugs));
      const missing = slugs.filter((s) => !existing.some((c) => c.slug === s));
      const inserted = missing.length
        ? await tx
            .insert(collections)
            .values(missing.map((slug) => ({ slug, name: slug, kind: slug === "blossom" ? ("print" as const) : ("cut" as const) })))
            .returning()
        : [];
      const bySlug = new Map([...existing, ...inserted].map((c) => [c.slug, c.id]));
      const link = (productId: number, slug: string) =>
        ({ productId, collectionId: bySlug.get(slug)! });
      await tx.insert(productCollections).values([
        link(pricey.product.id, "blossom"),
        link(pricey.product.id, "women"),
        link(cheap.product.id, "blossom"),
        link(cheap.product.id, "men"),
        link(draft.product.id, "blossom"),
        link(draft.product.id, "women"),
      ]);
      return { pricey: pricey.product, cheap: cheap.product, draft: draft.product };
    }

    it("maps active products to their prints and audiences", async () => {
      await inRollback(async (tx) => {
        const { pricey, cheap, draft } = await seedShop(tx);
        const taxonomy = await getShopTaxonomy(tx);
        expect(taxonomy.collections.has("blossom")).toBe(true);
        expect(taxonomy.productPrints.get(pricey.id)).toEqual(["blossom"]);
        expect(taxonomy.productAudiences.get(pricey.id)).toEqual(["women"]);
        expect(taxonomy.productAudiences.get(cheap.id)).toEqual(["men"]);
        // Drafts are left out entirely.
        expect(taxonomy.productPrints.has(draft.id)).toBe(false);
        expect(taxonomy.productAudiences.has(draft.id)).toBe(false);
      });
    });

    it("reads prints from the database: any collection of kind print, hidden until it has an active product", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const v = [{ color: "Black", size: "S", priceCents: 3500, stock: 1 }];
        const live = await insertProduct(tx, `${id}-live`, { variants: v });
        const draft = await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
        const [newPrint, emptyPrint, group] = await tx
          .insert(collections)
          .values([
            { slug: `print-${id}`, name: `Print ${id}`, kind: "print" },
            { slug: `empty-${id}`, name: `Empty ${id}`, kind: "print" },
            { slug: `group-${id}`, name: `Group ${id}`, kind: "other" },
          ])
          .returning();
        await tx.insert(productCollections).values([
          { productId: live.product.id, collectionId: newPrint.id },
          { productId: live.product.id, collectionId: group.id },
          { productId: draft.product.id, collectionId: emptyPrint.id },
        ]);

        const taxonomy = await getShopTaxonomy(tx);
        // A print added in the admin shows up with no code change; plain groups never do.
        expect(taxonomy.printSlugs).toContain(`print-${id}`);
        expect(taxonomy.printSlugs).toContain(`empty-${id}`);
        expect(taxonomy.printSlugs).not.toContain(`group-${id}`);
        expect(taxonomy.printSlugs.indexOf(`print-${id}`)).toBeLessThan(taxonomy.printSlugs.indexOf(`empty-${id}`));
        expect(taxonomy.productPrints.get(live.product.id)).toEqual([`print-${id}`]);
        // The owner's order comes first (whichever of those exist here); other prints follow.
        const listed = PRINT_ORDER.filter((slug) => taxonomy.printSlugs.includes(slug));
        expect(taxonomy.printSlugs.slice(0, listed.length)).toEqual(listed);

        // A print whose only product is a draft stays off the home page.
        const slugs = (await getPrintSummaries(tx)).map((p) => p.slug);
        expect(slugs).toContain(`print-${id}`);
        expect(slugs).not.toContain(`empty-${id}`);
      });
    });

    it("leaves Dog products out of a print's From price, and keeps the sale with its original price", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const sale = await insertProduct(tx, `${id}-set`, {
          variants: [{ color: "Pine", size: "M", priceCents: 9180, compareAtCents: 10800, stock: 1 }],
        });
        const bandana = await insertProduct(tx, `${id}-bandana`, {
          variants: [{ color: "Pine", size: "S", priceCents: 1530, stock: 1 }],
        });
        const [print] = await tx
          .insert(collections)
          .values({ slug: `from-${id}`, name: `From ${id}`, kind: "print" })
          .returning();
        const cuts = await tx.select().from(collections).where(inArray(collections.slug, ["women", "dog"]));
        const cut = (slug: string) => cuts.find((c) => c.slug === slug)!.id;
        await tx.insert(productCollections).values([
          { productId: sale.product.id, collectionId: print.id },
          { productId: sale.product.id, collectionId: cut("women") },
          { productId: bandana.product.id, collectionId: print.id },
          { productId: bandana.product.id, collectionId: cut("dog") },
        ]);

        const summary = (await getPrintSummaries(tx)).find((p) => p.slug === `from-${id}`)!;
        // Not $15.30, the bandana's price.
        expect(summary.from).toEqual({ priceCents: 9180, compareAtCents: 10800 });
      });
    });

    it("gives each cut's slides that cut's own lowest price: sale kept, drafts ignored, Dog shows the bandana price", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const mk = (name: string, priceCents: number, extra: Partial<Seed> & { compareAtCents?: number } = {}) =>
          insertProduct(tx, `${id}-${name}`, {
            status: extra.status,
            variants: [{ color: "Pine", size: "M", priceCents, compareAtCents: extra.compareAtCents, stock: 1 }],
          });
        const women = await mk("women", 9180, { compareAtCents: 10800 });
        const womenDraft = await mk("women-draft", 2000, { status: "draft" });
        const men = await mk("men", 5000);
        const dog = await mk("dog", 1530, { compareAtCents: 1800 });
        const [print] = await tx
          .insert(collections)
          .values({ slug: `cut-${id}`, name: `Cut ${id}`, kind: "print" })
          .returning();
        const cuts = await tx.select().from(collections).where(inArray(collections.slug, ["women", "men", "dog"]));
        const cut = (slug: string) => cuts.find((c) => c.slug === slug)!.id;
        const photo = (productId: number, name: string) => ({
          ...imageValues(productId, null, 0),
          url800: `/${id}-${name}-800.webp`,
        });
        await tx.insert(images).values([photo(women.product.id, "w"), photo(men.product.id, "m"), photo(dog.product.id, "d")]);
        await tx.insert(productCollections).values([
          { productId: women.product.id, collectionId: print.id },
          { productId: women.product.id, collectionId: cut("women") },
          { productId: womenDraft.product.id, collectionId: print.id },
          { productId: womenDraft.product.id, collectionId: cut("women") },
          { productId: men.product.id, collectionId: print.id },
          { productId: men.product.id, collectionId: cut("men") },
          { productId: dog.product.id, collectionId: print.id },
          { productId: dog.product.id, collectionId: cut("dog") },
        ]);

        const summary = (await getPrintSummaries(tx)).find((p) => p.slug === `cut-${id}`)!;
        const byCut = new Map(summary.slides.map((s) => [s.audience?.slug, s.from]));
        // The cheaper draft is not counted; the sale keeps its original price.
        expect(byCut.get("women")).toEqual({ priceCents: 9180, compareAtCents: 10800 });
        expect(byCut.get("men")).toEqual({ priceCents: 5000, compareAtCents: null });
        expect(byCut.get("dog")).toEqual({ priceCents: 1530, compareAtCents: 1800 });
        // The print-wide From still leaves Dog out.
        expect(summary.from).toEqual({ priceCents: 5000, compareAtCents: null });
      });
    });

    it("keeps the print-wide From price on a slide that has no cut", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const plain = await insertProduct(tx, `${id}-plain`, {
          variants: [{ color: "Pine", size: "M", priceCents: 4200, stock: 1 }],
        });
        const [print] = await tx
          .insert(collections)
          .values({ slug: `nocut-${id}`, name: `No cut ${id}`, kind: "print" })
          .returning();
        await tx.insert(images).values(imageValues(plain.product.id, null, 0));
        await tx.insert(productCollections).values({ productId: plain.product.id, collectionId: print.id });
        const summary = (await getPrintSummaries(tx)).find((p) => p.slug === `nocut-${id}`)!;
        expect(summary.slides).toHaveLength(1);
        expect(summary.slides[0].audience).toBeNull();
        expect(summary.slides[0].from).toEqual({ priceCents: 4200, compareAtCents: null });
      });
    });

    it("has no From price for a print that is only Dog products", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const bandana = await insertProduct(tx, `${id}-bandana`, {
          variants: [{ color: "Pine", size: "S", priceCents: 1530, stock: 1 }],
        });
        const [print] = await tx
          .insert(collections)
          .values({ slug: `dogs-${id}`, name: `Dogs ${id}`, kind: "print" })
          .returning();
        const [dog] = await tx.select().from(collections).where(eq(collections.slug, "dog"));
        await tx.insert(productCollections).values([
          { productId: bandana.product.id, collectionId: print.id },
          { productId: bandana.product.id, collectionId: dog.id },
        ]);
        const summary = (await getPrintSummaries(tx)).find((p) => p.slug === `dogs-${id}`)!;
        expect(summary.from).toBeNull();
      });
    });

    describe("carousel slides", () => {
      const photo = (productId: number, name: string, position: number) => ({
        ...imageValues(productId, null, position),
        url400: `/${name}-400.webp`,
        url800: `/${name}-800.webp`,
        url1600: `/${name}-1600.webp`,
      });
      const v = [{ color: "Pine", size: "M", priceCents: 5000, stock: 1 }];

      async function setup(tx: TestTx, id: string, cutSlugs: string[]) {
        const [print] = await tx
          .insert(collections)
          .values({ slug: `car-${id}`, name: `Car ${id}`, kind: "print" })
          .returning();
        const cuts = await tx.select().from(collections).where(inArray(collections.slug, cutSlugs));
        return { print, cutId: (slug: string) => cuts.find((c) => c.slug === slug)!.id };
      }

      it("lists each audience's photos in header order, by position, without repeats", async () => {
        await inRollback(async (tx) => {
          const id = tag();
          const { print, cutId } = await setup(tx, id, ["women", "kids"]);
          const kids = await insertProduct(tx, `${id}-kids`, { variants: v });
          const women = await insertProduct(tx, `${id}-women`, { variants: v });
          const women2 = await insertProduct(tx, `${id}-women2`, { variants: v });
          await tx.insert(images).values([
            photo(kids.product.id, `${id}-k1`, 0),
            photo(women.product.id, `${id}-w1`, 0),
            photo(women.product.id, `${id}-w2`, 1),
            // The same file on a second product is shown once.
            photo(women2.product.id, `${id}-w1`, 0),
            photo(women2.product.id, `${id}-w3`, 1),
          ]);
          await tx.insert(productCollections).values([
            { productId: kids.product.id, collectionId: print.id },
            { productId: kids.product.id, collectionId: cutId("kids") },
            { productId: women.product.id, collectionId: print.id },
            { productId: women.product.id, collectionId: cutId("women") },
            { productId: women2.product.id, collectionId: print.id },
            { productId: women2.product.id, collectionId: cutId("women") },
          ]);

          const { slides } = (await getPrintSummaries(tx)).find((p) => p.slug === `car-${id}`)!;
          // Women come before Kids even though the Kids product was added first; first photos
          // of each product come before second photos.
          expect(slides.map((s) => [s.audience?.slug, s.image.url800])).toEqual([
            ["women", `/${id}-w1-800.webp`],
            ["women", `/${id}-w2-800.webp`],
            ["women", `/${id}-w3-800.webp`],
            ["kids", `/${id}-k1-800.webp`],
          ]);
          expect(slides[0].audience).toEqual({ slug: "women", label: "Women" });
        });
      });

      it("leaves out other prints, other audiences, drafts and products in the print but not the audience", async () => {
        await inRollback(async (tx) => {
          const id = tag();
          const { print, cutId } = await setup(tx, id, ["women", "men"]);
          const [other] = await tx
            .insert(collections)
            .values({ slug: `other-${id}`, name: `Other ${id}`, kind: "print" })
            .returning();
          const live = await insertProduct(tx, `${id}-live`, { variants: v });
          const draft = await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
          const elsewhere = await insertProduct(tx, `${id}-elsewhere`, { variants: v });
          await tx.insert(images).values([
            photo(live.product.id, `${id}-live`, 0),
            photo(draft.product.id, `${id}-draft`, 0),
            photo(elsewhere.product.id, `${id}-elsewhere`, 0),
          ]);
          await tx.insert(productCollections).values([
            { productId: live.product.id, collectionId: print.id },
            { productId: live.product.id, collectionId: cutId("women") },
            { productId: draft.product.id, collectionId: print.id },
            { productId: draft.product.id, collectionId: cutId("men") },
            { productId: elsewhere.product.id, collectionId: other.id },
            { productId: elsewhere.product.id, collectionId: cutId("men") },
          ]);
          const { slides } = (await getPrintSummaries(tx)).find((p) => p.slug === `car-${id}`)!;
          expect(slides.map((s) => s.image.url800)).toEqual([`/${id}-live-800.webp`]);
        });
      });

      it("keeps at most 4 photos per audience and 16 per print", async () => {
        await inRollback(async (tx) => {
          const id = tag();
          const slugs = ["women", "men", "kids", "baby", "dog"];
          const { print, cutId } = await setup(tx, id, slugs);
          for (const slug of slugs) {
            const p = await insertProduct(tx, `${id}-${slug}`, { variants: v });
            await tx.insert(images).values(
              [0, 1, 2, 3, 4, 5].map((n) => photo(p.product.id, `${id}-${slug}-${n}`, n)),
            );
            await tx.insert(productCollections).values([
              { productId: p.product.id, collectionId: print.id },
              { productId: p.product.id, collectionId: cutId(slug) },
            ]);
          }
          const { slides } = (await getPrintSummaries(tx)).find((p) => p.slug === `car-${id}`)!;
          expect(slides).toHaveLength(16);
          for (const slug of ["women", "men", "kids", "baby"]) {
            expect(slides.filter((s) => s.audience?.slug === slug)).toHaveLength(4);
          }
          // The fifth audience is cut off by the print-wide limit.
          expect(slides.some((s) => s.audience?.slug === "dog")).toBe(false);
        });
      });

      it("uses the first photo with no audience when the print's products are in no audience, and has none without photos", async () => {
        await inRollback(async (tx) => {
          const id = tag();
          const { print } = await setup(tx, id, ["women"]);
          const [bare] = await tx
            .insert(collections)
            .values({ slug: `bare-${id}`, name: `Bare ${id}`, kind: "print" })
            .returning();
          const withPhoto = await insertProduct(tx, `${id}-photo`, { variants: v });
          const noPhoto = await insertProduct(tx, `${id}-nophoto`, { variants: v });
          await tx.insert(images).values(photo(withPhoto.product.id, `${id}-only`, 0));
          await tx.insert(productCollections).values([
            { productId: withPhoto.product.id, collectionId: print.id },
            { productId: noPhoto.product.id, collectionId: bare.id },
          ]);
          const all = await getPrintSummaries(tx);
          const loose = all.find((p) => p.slug === `car-${id}`)!;
          expect(loose.slides).toHaveLength(1);
          expect(loose.slides[0].audience).toBeNull();
          expect(loose.slides[0].image.url800).toBe(`/${id}-only-800.webp`);
          expect(all.find((p) => p.slug === `bare-${id}`)!.slides).toEqual([]);
        });
      });
    });

    it("summarises a print with its lowest price and audiences", async () => {
      await inRollback(async (tx) => {
        await seedShop(tx);
        const blossom = (await getPrintSummaries(tx)).find((p) => p.slug === "blossom")!;
        expect(blossom.from!.priceCents).toBeLessThanOrEqual(4000);
        const audiences = blossom.audiences.map((a) => a.slug);
        expect(audiences).toContain("women");
        expect(audiences).toContain("men");
        // Header order: women before men.
        expect(audiences.indexOf("women")).toBeLessThan(audiences.indexOf("men"));
      });
    });
  });

  describe("getPrintSummaries batching", () => {
    const photo = (productId: number, name: string, position: number) => ({
      ...imageValues(productId, null, position),
      url400: `/${name}-400.webp`,
      url800: `/${name}-800.webp`,
      url1600: `/${name}-1600.webp`,
    });

    async function makePrint(tx: TestTx, id: string, n: number) {
      const [print] = await tx
        .insert(collections)
        .values({ slug: `batch${n}-${id}`, name: `Batch ${n} ${id}`, kind: "print" })
        .returning();
      return print;
    }

    async function cutIds(tx: TestTx) {
      const cuts = await tx
        .select()
        .from(collections)
        .where(inArray(collections.slug, ["women", "men", "kids", "baby", "dog"]));
      return (slug: string) => cuts.find((c) => c.slug === slug)!.id;
    }

    /** Wraps a transaction so every `select` (one database query each) is counted. */
    function counting(tx: TestTx) {
      const counter = { queries: 0 };
      const wrapped = new Proxy(tx, {
        get(target, prop, receiver) {
          if (prop === "select") {
            return (...args: unknown[]) => {
              counter.queries += 1;
              return (target.select as (...a: unknown[]) => unknown)(...args);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      }) as TestTx;
      return { wrapped, counter };
    }

    /** The result with the random per-run tag and image row ids replaced, so it can be pinned. */
    const normalise = (value: unknown, id: string) =>
      JSON.parse(JSON.stringify(value).replaceAll(id, "T").replace(/"id":\d+/g, '"id":0'));

    it("returns the same summaries for overlapping prints, sales, sold-out stock and many photos", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const cut = await cutIds(tx);
        const [p1, p2, p3] = [await makePrint(tx, id, 1), await makePrint(tx, id, 2), await makePrint(tx, id, 3)];
        const member = (productId: number, printId: number, audience: string | null) => [
          { productId, collectionId: printId },
          ...(audience ? [{ productId, collectionId: cut(audience) }] : []),
        ];

        // In prints 1 and 2, women and men, one sale variant, one cheaper but inactive variant.
        const shared = await insertProduct(tx, `${id}-shared`, {
          variants: [
            { color: "Pine", size: "S", priceCents: 5000, stock: 2 },
            { color: "Pine", size: "M", priceCents: 4000, compareAtCents: 6000, stock: 2 },
            { color: "Pine", size: "L", priceCents: 100, stock: 2, active: false },
          ],
        });
        // Women, sold out (still counted in From).
        const soldOut = await insertProduct(tx, `${id}-soldout`, {
          variants: [{ color: "Pine", size: "S", priceCents: 3500, stock: 0 }],
        });
        const bandana = await insertProduct(tx, `${id}-bandana`, {
          variants: [{ color: "Pine", size: "S", priceCents: 1500, stock: 3 }],
        });
        const kids = await insertProduct(tx, `${id}-kids`, {
          variants: [{ color: "Pine", size: "4", priceCents: 3000, stock: 3 }],
        });
        await tx.insert(images).values([
          ...[0, 1, 2, 3, 4].map((n) => photo(shared.product.id, `${id}-sh${n}`, n)),
          photo(soldOut.product.id, `${id}-so0`, 0),
          photo(soldOut.product.id, `${id}-so1`, 1),
          photo(bandana.product.id, `${id}-bd0`, 0),
          ...[0, 1, 2].map((n) => photo(kids.product.id, `${id}-kd${n}`, n)),
        ]);
        await tx.insert(productCollections).values([
          ...member(shared.product.id, p1.id, "women"),
          { productId: shared.product.id, collectionId: p2.id },
          { productId: shared.product.id, collectionId: cut("men") },
          ...member(soldOut.product.id, p1.id, "women"),
          ...member(bandana.product.id, p1.id, "dog"),
          ...member(kids.product.id, p2.id, "kids"),
        ]);

        // Print 3: five audiences with six photos each, so the per-audience and per-print caps apply.
        for (const slug of ["women", "men", "kids", "baby", "dog"]) {
          const prod = await insertProduct(tx, `${id}-c-${slug}`, {
            variants: [{ color: "Pine", size: "M", priceCents: slug === "dog" ? 1200 : 4800, stock: 1 }],
          });
          await tx.insert(images).values([0, 1, 2, 3, 4, 5].map((n) => photo(prod.product.id, `${id}-c-${slug}-${n}`, n)));
          await tx.insert(productCollections).values(member(prod.product.id, p3.id, slug));
        }

        const mine = (await getPrintSummaries(tx)).filter((s) => s.slug.endsWith(id));
        expect(mine.map((s) => s.slug)).toEqual([`batch1-${id}`, `batch2-${id}`, `batch3-${id}`]);
        expect(normalise(mine, id)).toMatchInlineSnapshot(`
          [
            {
              "audiences": [
                {
                  "label": "Women",
                  "slug": "women",
                },
                {
                  "label": "Men",
                  "slug": "men",
                },
                {
                  "label": "Dog",
                  "slug": "dog",
                },
              ],
              "description": "",
              "from": {
                "compareAtCents": null,
                "priceCents": 3500,
              },
              "image": {
                "alt": "alt",
                "height": 2000,
                "id": 0,
                "url1600": "/T-sh0-1600.webp",
                "url400": "/T-sh0-400.webp",
                "url800": "/T-sh0-800.webp",
                "variantId": null,
                "videoUrl": null,
                "width": 1600,
              },
              "name": "Batch 1 T",
              "slides": [
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3500,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh0-1600.webp",
                    "url400": "/T-sh0-400.webp",
                    "url800": "/T-sh0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3500,
                  },
                  "href": "/products/test-T-soldout",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-so0-1600.webp",
                    "url400": "/T-so0-400.webp",
                    "url800": "/T-so0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3500,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh1-1600.webp",
                    "url400": "/T-sh1-400.webp",
                    "url800": "/T-sh1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3500,
                  },
                  "href": "/products/test-T-soldout",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-so1-1600.webp",
                    "url400": "/T-so1-400.webp",
                    "url800": "/T-so1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh0-1600.webp",
                    "url400": "/T-sh0-400.webp",
                    "url800": "/T-sh0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh1-1600.webp",
                    "url400": "/T-sh1-400.webp",
                    "url800": "/T-sh1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh2-1600.webp",
                    "url400": "/T-sh2-400.webp",
                    "url800": "/T-sh2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh3-1600.webp",
                    "url400": "/T-sh3-400.webp",
                    "url800": "/T-sh3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Dog",
                    "slug": "dog",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 1500,
                  },
                  "href": "/products/test-T-bandana",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-bd0-1600.webp",
                    "url400": "/T-bd0-400.webp",
                    "url800": "/T-bd0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
              ],
              "slug": "batch1-T",
            },
            {
              "audiences": [
                {
                  "label": "Women",
                  "slug": "women",
                },
                {
                  "label": "Men",
                  "slug": "men",
                },
                {
                  "label": "Kids",
                  "slug": "kids",
                },
              ],
              "description": "",
              "from": {
                "compareAtCents": null,
                "priceCents": 3000,
              },
              "image": {
                "alt": "alt",
                "height": 2000,
                "id": 0,
                "url1600": "/T-sh0-1600.webp",
                "url400": "/T-sh0-400.webp",
                "url800": "/T-sh0-800.webp",
                "variantId": null,
                "videoUrl": null,
                "width": 1600,
              },
              "name": "Batch 2 T",
              "slides": [
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh0-1600.webp",
                    "url400": "/T-sh0-400.webp",
                    "url800": "/T-sh0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh1-1600.webp",
                    "url400": "/T-sh1-400.webp",
                    "url800": "/T-sh1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh2-1600.webp",
                    "url400": "/T-sh2-400.webp",
                    "url800": "/T-sh2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh3-1600.webp",
                    "url400": "/T-sh3-400.webp",
                    "url800": "/T-sh3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh0-1600.webp",
                    "url400": "/T-sh0-400.webp",
                    "url800": "/T-sh0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh1-1600.webp",
                    "url400": "/T-sh1-400.webp",
                    "url800": "/T-sh1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh2-1600.webp",
                    "url400": "/T-sh2-400.webp",
                    "url800": "/T-sh2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": 6000,
                    "priceCents": 4000,
                  },
                  "href": "/products/test-T-shared",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-sh3-1600.webp",
                    "url400": "/T-sh3-400.webp",
                    "url800": "/T-sh3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3000,
                  },
                  "href": "/products/test-T-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-kd0-1600.webp",
                    "url400": "/T-kd0-400.webp",
                    "url800": "/T-kd0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3000,
                  },
                  "href": "/products/test-T-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-kd1-1600.webp",
                    "url400": "/T-kd1-400.webp",
                    "url800": "/T-kd1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 3000,
                  },
                  "href": "/products/test-T-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-kd2-1600.webp",
                    "url400": "/T-kd2-400.webp",
                    "url800": "/T-kd2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
              ],
              "slug": "batch2-T",
            },
            {
              "audiences": [
                {
                  "label": "Women",
                  "slug": "women",
                },
                {
                  "label": "Men",
                  "slug": "men",
                },
                {
                  "label": "Kids",
                  "slug": "kids",
                },
                {
                  "label": "Baby",
                  "slug": "baby",
                },
                {
                  "label": "Dog",
                  "slug": "dog",
                },
              ],
              "description": "",
              "from": {
                "compareAtCents": null,
                "priceCents": 4800,
              },
              "image": {
                "alt": "alt",
                "height": 2000,
                "id": 0,
                "url1600": "/T-c-women-0-1600.webp",
                "url400": "/T-c-women-0-400.webp",
                "url800": "/T-c-women-0-800.webp",
                "variantId": null,
                "videoUrl": null,
                "width": 1600,
              },
              "name": "Batch 3 T",
              "slides": [
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-women",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-women-0-1600.webp",
                    "url400": "/T-c-women-0-400.webp",
                    "url800": "/T-c-women-0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-women",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-women-1-1600.webp",
                    "url400": "/T-c-women-1-400.webp",
                    "url800": "/T-c-women-1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-women",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-women-2-1600.webp",
                    "url400": "/T-c-women-2-400.webp",
                    "url800": "/T-c-women-2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Women",
                    "slug": "women",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-women",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-women-3-1600.webp",
                    "url400": "/T-c-women-3-400.webp",
                    "url800": "/T-c-women-3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-men",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-men-0-1600.webp",
                    "url400": "/T-c-men-0-400.webp",
                    "url800": "/T-c-men-0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-men",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-men-1-1600.webp",
                    "url400": "/T-c-men-1-400.webp",
                    "url800": "/T-c-men-1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-men",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-men-2-1600.webp",
                    "url400": "/T-c-men-2-400.webp",
                    "url800": "/T-c-men-2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Men",
                    "slug": "men",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-men",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-men-3-1600.webp",
                    "url400": "/T-c-men-3-400.webp",
                    "url800": "/T-c-men-3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-kids-0-1600.webp",
                    "url400": "/T-c-kids-0-400.webp",
                    "url800": "/T-c-kids-0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-kids-1-1600.webp",
                    "url400": "/T-c-kids-1-400.webp",
                    "url800": "/T-c-kids-1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-kids-2-1600.webp",
                    "url400": "/T-c-kids-2-400.webp",
                    "url800": "/T-c-kids-2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Kids",
                    "slug": "kids",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-kids",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-kids-3-1600.webp",
                    "url400": "/T-c-kids-3-400.webp",
                    "url800": "/T-c-kids-3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Baby",
                    "slug": "baby",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-baby",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-baby-0-1600.webp",
                    "url400": "/T-c-baby-0-400.webp",
                    "url800": "/T-c-baby-0-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Baby",
                    "slug": "baby",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-baby",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-baby-1-1600.webp",
                    "url400": "/T-c-baby-1-400.webp",
                    "url800": "/T-c-baby-1-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Baby",
                    "slug": "baby",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-baby",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-baby-2-1600.webp",
                    "url400": "/T-c-baby-2-400.webp",
                    "url800": "/T-c-baby-2-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
                {
                  "audience": {
                    "label": "Baby",
                    "slug": "baby",
                  },
                  "from": {
                    "compareAtCents": null,
                    "priceCents": 4800,
                  },
                  "href": "/products/test-T-c-baby",
                  "image": {
                    "alt": "alt",
                    "height": 2000,
                    "id": 0,
                    "url1600": "/T-c-baby-3-1600.webp",
                    "url400": "/T-c-baby-3-400.webp",
                    "url800": "/T-c-baby-3-800.webp",
                    "variantId": null,
                    "videoUrl": null,
                    "width": 1600,
                  },
                },
              ],
              "slug": "batch3-T",
            },
          ]
        `);
      });
    });

    it("runs the same number of queries for one print as for three", async () => {
      await inRollback(async (tx) => {
        const id = tag();
        const cut = await cutIds(tx);
        const addPrint = async (n: number) => {
          const print = await makePrint(tx, id, n);
          const prod = await insertProduct(tx, `${id}-q${n}`, {
            variants: [{ color: "Pine", size: "M", priceCents: 4000, stock: 1 }],
          });
          await tx.insert(images).values(photo(prod.product.id, `${id}-q${n}`, 0));
          await tx.insert(productCollections).values([
            { productId: prod.product.id, collectionId: print.id },
            { productId: prod.product.id, collectionId: cut("women") },
          ]);
        };

        await addPrint(1);
        const one = counting(tx);
        const onePrint = (await getPrintSummaries(one.wrapped)).filter((s) => s.slug.endsWith(id));
        await addPrint(2);
        await addPrint(3);
        const three = counting(tx);
        const threePrints = (await getPrintSummaries(three.wrapped)).filter((s) => s.slug.endsWith(id));

        expect(onePrint).toHaveLength(1);
        expect(threePrints).toHaveLength(3);
        expect(three.counter.queries).toBe(one.counter.queries);
      });
    });
  });

  it("includes only active products in sitemap entries", async () => {
    await inRollback(async (tx) => {
      const id = tag();
      const v = [{ color: "Black", size: "S", priceCents: 1000, stock: 1 }];
      await insertProduct(tx, `${id}-live`, { variants: v });
      await insertProduct(tx, `${id}-draft`, { status: "draft", variants: v });
      const entries = await getSitemapEntries(tx);
      const slugs = entries.products.map((p) => p.slug);
      expect(slugs).toContain(`test-${id}-live`);
      expect(slugs).not.toContain(`test-${id}-draft`);
    });
  });
});
