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
        Softer nights for the whole family.
      </h2>
      <p className="max-w-[560px] text-stone">
        Silky-soft bamboo that breathes while you sleep. Little ones settle in easier, and everyone wakes up
        comfortable.
      </p>
      <Link href="/about" className="link-caps">
        Our story
      </Link>
    </section>
  );
}
