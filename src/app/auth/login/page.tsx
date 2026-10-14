import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { devSession } from "@/lib/auth/dev";
import { startSignInUrl } from "./links";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function SignInPage(props: PageProps<"/auth/login">) {
  const search = await props.searchParams;
  const returnTo = first(search.returnTo);

  // Admin sign-in (and the local dev override) skip the chooser.
  if (first(search.provider) === "google" || devSession()) {
    redirect(startSignInUrl(returnTo, first(search.provider) === "google" ? "google" : undefined));
  }

  return (
    <div className="mx-auto max-w-sm py-12">
      <h1 className="heading-serif text-3xl">Sign in</h1>

      {first(search.reset) === "success" ? (
        <p
          role="status"
          className="mt-4 border border-line border-l-sage-700 bg-cream-200 p-4 text-sm text-ink-900"
        >
          Your password was updated. Sign in with your new password. You will be asked for an
          emailed code.
        </p>
      ) : null}

      {/* Plain links: /auth/login/start is a route handler that redirects off-site, so it must not be prefetched. */}
      <div className="mt-6 space-y-4">
        <a href={startSignInUrl(returnTo, "google")} className="btn-primary block w-full text-center">
          Continue with Google
        </a>
        <a href={startSignInUrl(returnTo)} className="btn-secondary block w-full text-center">
          Sign in with email
        </a>
      </div>

      <p className="mt-6 text-center text-sm text-ink-600">
        <Link href="/auth/forgot" className="text-sage-700 underline underline-offset-2 hover:text-ink-900">
          Forgot password?
        </Link>
      </p>
    </div>
  );
}
