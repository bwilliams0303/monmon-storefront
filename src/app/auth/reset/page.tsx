import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto max-w-sm py-12">
      <h1 className="heading-serif text-3xl">Reset your password</h1>
      <p className="mt-4 text-ink-600">
        Enter your email, the 8-digit code we sent you, and a new password. The code works once
        and expires after 15 minutes.
      </p>
      <ResetForm />
    </div>
  );
}
