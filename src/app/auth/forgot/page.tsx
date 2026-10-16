import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = {
  title: "Forgot your password?",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <div className="container-page py-16 sm:py-24">
      <div className="mx-auto max-w-[440px]">
        <h1 className="heading-serif text-[36px] sm:text-[44px]">Forgot your password?</h1>
        <p className="mt-4 text-body text-stone">
          Enter your email and we will send you a code to set a new one. Signed in with Google? You do not
          have a password: use &ldquo;Continue with Google&rdquo; instead.
        </p>
        <ForgotForm />
      </div>
    </div>
  );
}
