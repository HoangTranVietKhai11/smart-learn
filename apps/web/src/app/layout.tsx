import type { Metadata } from "next";
import Link from "next/link";

import "./globals.css";

export const metadata: Metadata = {
  title: "SmartLearn AI",
  description: "AI-powered learning platform for YouTube-based study workflows."
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="font-sans antialiased">
        <div className="shell">
          <header className="mb-6 flex flex-col gap-4 rounded-[24px] border border-white/10 bg-slate-950/70 px-4 py-4 backdrop-blur-xl sm:mb-8 sm:flex-row sm:items-center sm:justify-between sm:rounded-[28px] sm:px-5">
            <Link href="/" className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-400/15 shadow-glow sm:h-11 sm:w-11">
                <span className="text-base font-semibold text-emerald-300 sm:text-lg">SL</span>
              </div>
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-300 sm:text-xs sm:tracking-[0.24em]">
                  SmartLearn
                </p>
                <p className="text-xs text-slate-300 sm:text-sm">AI study workspace for YouTube learning</p>
              </div>
            </Link>

            <nav className="grid grid-cols-3 gap-2 text-sm text-slate-300 sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
              <Link href="/" className="pill justify-center">
                Home
              </Link>
              <Link href="/dashboard" className="pill justify-center">
                Dashboard
              </Link>
              <Link href="/review" className="pill justify-center">
                Review
              </Link>
            </nav>
          </header>

          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
