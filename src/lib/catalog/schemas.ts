import { z } from "zod";

/** Route params and search params come from the client: validate before use. */
export const slugSchema = z
  .string()
  .max(200)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/** Returns the slug, or null when it is malformed (treat as not found). */
export function parseSlug(value: string): string | null {
  const result = slugSchema.safeParse(value);
  return result.success ? result.data : null;
}

const option = z.string().trim().min(1).max(100).optional().catch(undefined);

export const productSearchParamsSchema = z.object({
  color: option,
  size: option,
});

export type ProductSearchParams = z.infer<typeof productSearchParamsSchema>;

/** Invalid or repeated params are dropped rather than failing the page. */
export function parseProductSearchParams(raw: unknown): ProductSearchParams {
  return productSearchParamsSchema.parse(
    typeof raw === "object" && raw !== null ? raw : {},
  );
}
