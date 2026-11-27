import { ExchangeIcon } from "@/components/icons";
import { freeShippingForAllActive } from "@/lib/black-friday";
import { formatPriceShort } from "@/lib/catalog/format";
import { STORE_CONFIG } from "@/lib/store-config";
import { TruckIcon } from "./icons";

/** Two quiet reassurance lines under the Add to cart button. */
export function Assurances() {
  const threshold = formatPriceShort(STORE_CONFIG.freeShippingThresholdCents);
  return (
    <ul className="mt-8 space-y-3 text-small text-moss">
      <li className="flex items-center gap-3">
        <TruckIcon className="shrink-0 text-sage" />
        {freeShippingForAllActive()
          ? "Free standard shipping on every order through Sunday"
          : `Free standard shipping from ${threshold}`}
      </li>
      <li className="flex items-center gap-3">
        <ExchangeIcon size={22} className="shrink-0 text-sage" />
        Easy exchanges for store credit
      </li>
    </ul>
  );
}
