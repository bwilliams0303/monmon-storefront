import Link from "next/link";
import { FREE_BANDANA_COPY } from "@/lib/cart/free-bandana";

/** The quiet line under a set's purchase controls. The wording lives in FREE_BANDANA_COPY. */
export function FreeBandanaLine() {
  return (
    <p className="mt-6 text-small text-moss">
      <Link href="/collections/dog" className="link-inline-loose">
        {FREE_BANDANA_COPY.line}
      </Link>
    </p>
  );
}

/** The note at the top of the Dog page: the offer, and how it works. */
export function FreeBandanaNote({ tone = "light" }: { tone?: "light" | "dark" }) {
  return (
    <p className={`mt-3 max-w-xl text-small ${tone === "dark" ? "text-on-olive" : "text-moss"}`}>
      {FREE_BANDANA_COPY.line} {FREE_BANDANA_COPY.how}
    </p>
  );
}
