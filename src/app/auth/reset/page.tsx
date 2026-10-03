import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto max-w-md py-12">
      <h1 className="text-2xl font-semibold text-neutral-900">Reset your password</h1>
      <p className="mt-2 text-neutral-700">
        Enter your email, the 8-digit code we sent you, and a new password. The code works once
        and expires after 15 minutes.
      </p>
      <ResetForm />
    </div>
  );
}
