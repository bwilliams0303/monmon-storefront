import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = {
  title: "Forgot your password?",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-sm py-12">
      <h1 className="heading-serif text-3xl">Forgot your password?</h1>
      <p className="mt-4 text-ink-600">
        Enter your email and we will send you a code to set a new one. Signed in with Google? You
        do not have a password: use &ldquo;Continue with Google&rdquo; instead.
      </p>
      <ForgotForm />
    </div>
  );
}
