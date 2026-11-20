import type { Metadata } from "next";
import { PageTitleBand } from "@/components/page-title-band";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <>
      <PageTitleBand
        title="Reset your password"
        intro="Enter your email, the 8-digit code we sent you, and a new password. The code works once and expires after 15 minutes."
      />
      <div className="container-page pb-20 pt-10 sm:pb-28">
        <div className="max-w-[440px]">
          <ResetForm />
        </div>
      </div>
    </>
  );
}
