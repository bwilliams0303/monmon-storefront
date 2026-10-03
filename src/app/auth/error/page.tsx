import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign-in problem",
  robots: { index: false, follow: false },
};

export default function AuthErrorPage() {
  return (
    <div className="mx-auto max-w-xl py-12 text-center">
      <h1 className="text-2xl font-semibold text-neutral-900">We couldn&apos;t sign you in</h1>
      <p className="mt-2 text-neutral-700">
        Something went wrong while signing in. Nothing was changed. Please try again.
      </p>
      {/* /auth/login is the sign-in entry page; a plain link so it isn't prefetched (it can redirect on to /auth/login/start, which goes off-site). */}
      <a
        href="/auth/login"
        className="mt-6 inline-block rounded-md bg-neutral-900 px-6 py-3 text-sm font-medium text-white hover:bg-neutral-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
      >
        Try again
      </a>
    </div>
  );
}
