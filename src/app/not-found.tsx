import Link from "next/link";
import { LemonMark } from "@/components/brand/lemon-mark";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center py-16 text-center">
      <LemonMark size={56} />
      <h1 className="heading-serif mt-6 text-4xl">Page not found</h1>
      <p className="mt-3 text-ink-600">
        We couldn&apos;t find what you were looking for. Let&apos;s get you back on track.
      </p>
      <Link href="/collections/all" className="btn-primary mt-8">
        Keep shopping
      </Link>
    </div>
  );
}
