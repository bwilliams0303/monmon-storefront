import type { Metadata } from "next";
import { PageTitleBand } from "@/components/page-title-band";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = {
  title: "Forgot your password?",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <>
      <PageTitleBand
        title="Forgot your password?"
        intro="Enter your email and we will send you a code to set a new one. Signed in with Google? You do not have a password: use “Continue with Google” instead."
      />
      <div className="container-page pb-20 pt-10 sm:pb-28">
        <div className="max-w-[440px]">
          <ForgotForm />
        </div>
      </div>
    </>
  );
}
