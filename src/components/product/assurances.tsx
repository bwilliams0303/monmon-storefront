import { ExchangeIcon } from "@/components/icons";
import { formatPrice } from "@/lib/catalog/format";
import { STORE_CONFIG } from "@/lib/store-config";
import { TruckIcon } from "./icons";

/** Two quiet reassurance lines under the Add to cart button. */
export function Assurances() {
  const threshold = formatPrice(STORE_CONFIG.freeShippingThresholdCents).replace(/\.00$/, "");
  return (
    <ul className="mt-8 space-y-3 text-small text-moss">
      <li className="flex items-center gap-3">
        <TruckIcon className="shrink-0 text-sage" />
        Free standard shipping on orders of {threshold} or more
      </li>
      <li className="flex items-center gap-3">
        <ExchangeIcon size={22} className="shrink-0 text-sage" />
        Easy exchanges for store credit
      </li>
    </ul>
  );
}
