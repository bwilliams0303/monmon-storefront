import type { Metadata } from "next";
import { TOO_MANY_SIGN_INS } from "@/lib/auth/sign-in-limit";

export const metadata: Metadata = {
  title: "Sign-in problem",
  robots: { index: false, follow: false },
};

export default async function AuthErrorPage(props: PageProps<"/auth/error">) {
  const tooMany = (await props.searchParams).reason === TOO_MANY_SIGN_INS;
  return (
    <div className="mx-auto max-w-md py-12 text-center">
      <h1 className="heading-serif text-3xl">We couldn&apos;t sign you in</h1>
      <p className="mt-4 text-ink-600">
        {tooMany
          ? "There have been too many sign-in attempts from your network. Please wait 15 minutes, then try again."
          : "Something went wrong while signing in. Nothing was changed. Please try again."}
      </p>
      {/* /auth/login is the sign-in entry page; a plain link so it isn't prefetched (it can redirect on to /auth/login/start, which goes off-site). */}
      <a href="/auth/login" className="btn-primary mt-6 inline-block">
        Try again
      </a>
    </div>
  );
}
