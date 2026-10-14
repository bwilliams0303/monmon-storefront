import { getDb } from "@/lib/db";
import { loadEmailJpeg } from "@/lib/images/email-jpeg";

// JPEG copies of product pictures, for emails only (the site keeps the WebP). Public on purpose:
// an inbox loads these without a session, and they are the same pictures the shop shows.

const IMMUTABLE = "public, max-age=31536000, immutable";

export async function GET(_request: Request, ctx: RouteContext<"/email-images/[file]">) {
  const { file } = await ctx.params;
  const result = await loadEmailJpeg(getDb(), file);
  if (result.status !== 200) {
    // Never cached, so an image that is still being uploaded or a brief CDN hiccup heals itself.
    return new Response(result.status === 404 ? "Not found" : "Image unavailable", {
      status: result.status,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new Response(new Uint8Array(result.body), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": IMMUTABLE },
  });
}
