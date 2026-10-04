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

const buttonClass =
  "block w-full rounded-md px-6 py-3 text-center text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900";

export default async function SignInPage(props: PageProps<"/auth/login">) {
  const search = await props.searchParams;
  const returnTo = first(search.returnTo);

  // Admin sign-in (and the local dev override) skip the chooser.
  if (first(search.provider) === "google" || devSession()) {
    redirect(startSignInUrl(returnTo, first(search.provider) === "google" ? "google" : undefined));
  }

  return (
    <div className="mx-auto max-w-sm py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Sign in</h1>

      {first(search.reset) === "success" ? (
        <p role="status" className="mt-4 rounded-md bg-green-50 p-3 text-sm text-green-900">
          Your password was updated. Sign in with your new password. You will be asked for an
          emailed code.
        </p>
      ) : null}

      {/* Plain links: /auth/login/start is a route handler that redirects off-site, so it must not be prefetched. */}
      <div className="mt-6 space-y-3">
        <a
          href={startSignInUrl(returnTo, "google")}
          className={`${buttonClass} bg-neutral-900 text-white hover:bg-neutral-700`}
        >
          Continue with Google
        </a>
        <a
          href={startSignInUrl(returnTo)}
          className={`${buttonClass} border border-neutral-400 bg-white text-neutral-900 hover:bg-neutral-100`}
        >
          Sign in with email
        </a>
      </div>

      <p className="mt-6 text-center text-sm text-neutral-700">
        <Link
          href="/auth/forgot"
          className="font-medium text-neutral-900 underline underline-offset-2 hover:text-neutral-600"
        >
          Forgot password?
        </Link>
      </p>
    </div>
  );
}
