import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageTitleBand } from "@/components/page-title-band";
import { devAuthEnabled } from "@/lib/auth/dev";
import { startSignInUrl } from "./links";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function SignInPage(props: PageProps<"/auth/login">) {
  const search = await props.searchParams;
  const returnTo = first(search.returnTo);

  // Admin sign-in skips the chooser. The local dev override still shows it, so a local sign-out
  // looks like one: either button signs the dev user back in (/auth/login/start).
  if (first(search.provider) === "google") redirect(startSignInUrl(returnTo, "google"));

  return (
    <>
      <PageTitleBand title="Sign in" intro="Welcome back. Sign in to see your orders and store credit." />
      <div className="container-page pb-20 pt-4 sm:pb-28">
      <div className="max-w-[440px]">

        {devAuthEnabled() ? (
          <p role="note" className="mt-6 border-l-2 border-sage bg-oat p-4 text-small text-moss">
            Local development: either button signs you in as the dev user, without the sign-in service.
          </p>
        ) : null}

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

        {/* New accounts are made on the Cognito form, which we can't edit, so the agreement sits here. */}
        <p className="mt-6 text-center text-small text-stone">
          New here? Either option creates your account. By creating an account you agree to our{" "}
          <Link href="/policies/terms" className="underline underline-offset-2">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/policies/privacy" className="underline underline-offset-2">
            Privacy Policy
          </Link>
          , and you&apos;ll get our emails and offers. Unsubscribe any time.
        </p>

        <p className="mt-6 text-center">
          <Link href="/auth/forgot" className="link-caps inline-flex min-h-11 items-center">
            Forgot password?
          </Link>
        </p>
      </div>
      </div>
    </>
  );
}
