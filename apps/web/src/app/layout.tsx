import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { HealthIndicator } from "@/components/health/HealthIndicator";

import "./globals.css";

export const metadata: Metadata = {
  title: "Signet",
  description:
    "Eight specialist DevOps agents coordinated by a supervisor, with human approval before any mutating action.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body>
        <header className="sticky top-0 z-40 border-b border-border bg-obsidian-950/80 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-5 sm:px-8">
            <Link href="/" className="flex items-center gap-3">
              <span
                aria-hidden="true"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/50 bg-primary/10 font-mono text-sm font-bold text-primary shadow-[0_0_20px_rgba(34,211,238,0.35)]"
              >
                ⬡
              </span>
              <span className="leading-tight">
                <span className="block text-sm font-semibold">
                  Signet
                </span>
                <span className="block font-mono text-[11px] text-muted-foreground">
                  supervisor · 8 specialists · approval gate
                </span>
              </span>
            </Link>
            <nav
              aria-label="Primary"
              className="ml-6 hidden items-center gap-5 text-sm text-muted-foreground md:flex"
            >
              <Link href="/" className="transition-colors hover:text-foreground">
                Console
              </Link>
              <Link
                href="/agents/incident_response"
                className="transition-colors hover:text-foreground"
              >
                Incident response
              </Link>
              <Link
                href="/agents/security_scanning"
                className="transition-colors hover:text-foreground"
              >
                Security
              </Link>
            </nav>
            <HealthIndicator className="ml-auto" />
          </div>
        </header>
        <main>{children}</main>
        <footer className="border-t border-border py-8">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 font-mono text-xs text-muted-foreground sm:px-8">
            <span>signet</span>
            <span aria-hidden="true">·</span>
            <span>next.js + fastapi + mongodb + redis</span>
            <span aria-hidden="true">·</span>
            <span>llm_mode=replay by default</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
