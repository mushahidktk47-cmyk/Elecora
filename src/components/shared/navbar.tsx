"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { AuthNav } from "@/components/shared/auth-nav";
import { Container } from "@/components/marketing/container";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";

const baseNavLinks = [
  { label: "Calculators", href: "/calculators" },
  { label: "Verified Blocks", href: "/blocks" },
  { label: "Learn", href: "/learn" },
  { label: "Quizzes", href: "/quizzes" },
];

/**
 * Public site navbar. The mobile menu is a plain collapsible panel
 * (useState + aria-expanded) rather than a Dialog/Sheet component —
 * kept dependency-free since a full modal isn't needed for a simple
 * link list. Revisit if the mobile nav grows more complex.
 */
export function Navbar({ isSignedIn }: { isSignedIn: boolean }) {
  const [mobileOpen, setMobileOpen] = useState(false);

  // The AI Tutor link exists only while the Copilot feature flag is
  // on (src/lib/ai/feature-flag.ts); while disabled, no nav surface
  // promises a hidden feature.
  const navLinks = isCopilotEnabled()
    ? [...baseNavLinks, { label: "AI Tutor", href: "/tutor" }]
    : baseNavLinks;

  // Dashboard, Workspace and Student Hub are signed-in views (they
  // show the user's own saved work), so they only appear in the nav
  // for signed-in users. Guests reach them after signing in.
  const links = isSignedIn
    ? [
        { label: "Dashboard", href: "/dashboard" },
        { label: "Workspace", href: "/workspace" },
        { label: "Student Hub", href: "/student" },
        ...navLinks,
      ]
    : navLinks;

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <Container className="flex h-16 items-center justify-between">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
          <Zap className="size-5 text-primary" aria-hidden="true" />
          Elecora
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Main">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          <ThemeToggle />
          <AuthNav isSignedIn={isSignedIn} />
        </div>

        <div className="flex items-center gap-1 md:hidden">
          <ThemeToggle />
          <Button
            variant="ghost"
            size="icon"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            onClick={() => setMobileOpen((open) => !open)}
          >
            {mobileOpen ? <X /> : <Menu />}
          </Button>
        </div>
      </Container>

      {mobileOpen ? (
        <nav id="mobile-nav" aria-label="Mobile" className="border-t border-border md:hidden">
          <Container className="flex flex-col gap-1 py-3">
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-md px-2 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setMobileOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
              <AuthNav isSignedIn={isSignedIn} onNavigate={() => setMobileOpen(false)} />
            </div>
          </Container>
        </nav>
      ) : null}
    </header>
  );
}
