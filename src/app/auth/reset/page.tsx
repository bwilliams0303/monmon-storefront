import type { Metadata } from "next";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <div className="container-page py-16 sm:py-24">
      <div className="mx-auto max-w-[440px]">
        <h1 className="heading-serif text-[36px] sm:text-[44px]">Reset your password</h1>
        <p className="mt-4 text-body text-stone">
          Enter your email, the 8-digit code we sent you, and a new password. The code works once and expires
          after 15 minutes.
        </p>
        <ResetForm />
      </div>
    </div>
  );
}
