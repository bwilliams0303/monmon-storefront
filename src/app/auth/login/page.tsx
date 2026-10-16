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
    <div className="container-page py-16 sm:py-24">
      <div className="mx-auto max-w-[440px]">
        <h1 className="heading-serif text-[36px] sm:text-[44px]">Sign in</h1>

        {first(search.reset) === "success" ? (
          <p role="status" className="mt-6 border-l-2 border-sage bg-oat p-4 text-small text-moss">
            Your password was updated. Sign in with your new password. You will be asked for an emailed code.
          </p>
        ) : null}

        {/* Plain links: /auth/login/start is a route handler that redirects off-site, so it must not be prefetched. */}
        <div className="mt-8 space-y-4">
          <a href={startSignInUrl(returnTo, "google")} className="btn-primary w-full">
            Continue with Google
          </a>
          <a href={startSignInUrl(returnTo)} className="btn-secondary w-full">
            Sign in with email
          </a>
        </div>

        <p className="mt-8 text-center">
          <Link href="/auth/forgot" className="link-caps inline-flex min-h-[44px] items-center">
            Forgot password?
          </Link>
        </p>
      </div>
    </div>
  );
}
