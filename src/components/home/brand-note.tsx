import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";

export function BrandNote() {
  return (
    <section
      aria-labelledby="note-heading"
      className="mx-auto flex max-w-[760px] flex-col items-center gap-[22px] px-4 py-16 text-center sm:px-8 sm:py-[120px]"
    >
      <LemonMark size={56} />
      <h2 id="note-heading" className="heading-serif text-[30px] leading-[1.2] sm:text-4xl">
        For the quiet hours.
      </h2>
      <p className="max-w-[560px] text-stone">
        Cool against the skin, with a soft, fluid drape: viscose from bamboo, made for winding down together.
      </p>
      <Link href="/about" className="link-caps">
        Our story
      </Link>
    </section>
  );
}
