"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";

/**
 * The page frame in prelaunch mode (the layout renders it instead of the site header and footer,
 * which read the database). The home page fills the screen on its own. Every other page, the
 * policies, gets a minimal top bar with the wordmark, so there is always a way back to `/`.
 */
export function PrelaunchShell({ children }: { children: ReactNode }) {
  const isHome = usePathname() === "/";

  if (isHome) {
    return (
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col focus:outline-none">
        {children}
      </main>
    );
  }

  return (
    <>
      <header className="border-b border-line px-6 py-4 sm:px-8">
        <Link href="/" aria-label="Mon Mon, home" className="inline-block">
          <Logo />
        </Link>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 focus:outline-none sm:px-6 sm:py-16"
      >
        {children}
      </main>
    </>
  );
}

export function PrelaunchFooter() {
  return (
    <footer className="border-t border-line px-6 py-4 text-center text-small text-stone sm:px-8 sm:py-5">
      &copy; 2026 Mon Mon LLC
    </footer>
  );
}
