import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = {
  title: "Forgot your password?",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <div className="mx-auto max-w-md py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Forgot your password?</h1>
      <p className="mt-2 text-neutral-700">
        Enter your email and we will send you a code to set a new one. Signed in with Google? You
        do not have a password: use &ldquo;Continue with Google&rdquo; instead.
      </p>
      <ForgotForm />
    </div>
  );
}
