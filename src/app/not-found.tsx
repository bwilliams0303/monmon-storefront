import type { Metadata } from "next";
import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div className="container-page flex flex-col items-center py-20 text-center sm:py-28">
      <LemonMark size={56} />
      <h1 className="heading-serif mt-8 page-title">Page not found</h1>
      <p className="mt-4 max-w-md text-lead text-stone">
        We couldn&apos;t find what you were looking for. Let&apos;s get you back on track, or{" "}
        <Link href="/contact" className="link-inline">contact us</Link> if you need a hand.
      </p>
      <Link href="/collections/all" className="btn-primary mt-10">
        Keep shopping
      </Link>
    </div>
  );
}
