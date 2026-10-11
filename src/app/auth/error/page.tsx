import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Sign-in problem",
  robots: { index: false, follow: false },
};

export default function AuthErrorPage() {
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <h1 className="heading-serif text-3xl">We couldn&apos;t sign you in</h1>
      <p className="mt-4 text-ink-600">
        Something went wrong while signing in. Nothing was changed. Please try again.
      </p>
      {/* /auth/login is the sign-in entry page; a plain link so it isn't prefetched (it can redirect on to /auth/login/start, which goes off-site). */}
      <a href="/auth/login" className="btn-primary mt-6 inline-block">
        Try again
      </a>
    </div>
  );
}
