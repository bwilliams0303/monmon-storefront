import { ProductImage } from "@/components/product-image";
import { addBandanaAction, removeFromCartAction } from "@/lib/cart/actions";
import { FREE_BANDANA_COPY } from "@/lib/cart/free-bandana";
import type { BandanaOption } from "@/lib/cart/free-bandana-data";
import { formatPrice } from "@/lib/catalog/format";

/** What the cart says about the free bandana offer above the items. Every piece is optional. */
export type FreeBandanaView = {
  /** The cart has earned the bandana but has none: invite them to choose a print. */
  invite: BandanaOption[];
  /** One set in the cart: a quiet hint about the second. */
  oneMoreSet: boolean;
  /** A bandana that was free and no longer is, because the cart fell below two sets. */
  lost: { variantId: number; priceCents: number; quantity: number } | null;
};

/**
 * The cart's free bandana messages (rules in free-bandana.ts). Plain forms with server actions, so
 * they work without JavaScript, and every button is at least 44px tall.
 */
export function FreeBandanaMessages({ view }: { view: FreeBandanaView }) {
  const { invite, oneMoreSet, lost } = view;
  if (invite.length === 0 && !oneMoreSet && !lost) return null;
  return (
    <div className="mb-8 space-y-4">
      {lost ? (
        <div role="status" className="bg-lemon-soft p-4 text-small text-moss group-aria-busy/bandana:text-stone">
          <p>
            Your cart no longer has two sets, so your bandana is no longer free. It is now{" "}
            {formatPrice(lost.priceCents)}
            {lost.quantity > 1 ? " each" : ""}.
          </p>
          <form action={removeFromCartAction} className="mt-2">
            <input type="hidden" name="variantId" value={lost.variantId} />
            <button type="submit" className="btn-secondary min-h-11">
              Remove bandana
            </button>
          </form>
        </div>
      ) : null}

      {invite.length > 0 ? (
        <section aria-labelledby="free-bandana-heading" className="card border-t-2 border-t-olive">
          <h2 id="free-bandana-heading" className="heading-serif text-h4">
            {FREE_BANDANA_COPY.earned}
          </h2>
          <p className="mt-1 text-stone">{FREE_BANDANA_COPY.choosePrint}</p>
          <ul className="mt-4 flex flex-wrap gap-3">
            {invite.map((option) => (
              <li key={option.variantId}>
                <form action={addBandanaAction}>
                  <input type="hidden" name="variantId" value={option.variantId} />
                  <button type="submit" className="btn-secondary min-h-12 gap-3 px-4">
                    {option.image ? (
                      <ProductImage
                        image={option.image}
                        sizes="40px"
                        alt="" // the button text names the print
                        className="size-10 object-cover"
                      />
                    ) : null}
                    Add {option.print} bandana
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {oneMoreSet ? <p className="text-small text-moss group-aria-busy/bandana:text-stone">{FREE_BANDANA_COPY.oneMoreSet}</p> : null}
    </div>
  );
}
