"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { ChevronDown, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { AuthNav } from "@/components/shared/auth-nav";
import { Logo } from "@/components/shared/logo";
import { Container } from "@/components/marketing/container";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { cn } from "@/lib/utils";

const baseNavLinks = [
  { label: "Calculators", href: "/calculators" },
  { label: "Verified Blocks", href: "/blocks" },
  { label: "Learn", href: "/learn" },
  { label: "Quizzes", href: "/quizzes" },
];

/**
 * Secondary signed-in surfaces (notes, collections, favourites,
 * tasks, assignments, GPA) live under "More" — reachable, but not
 * competing with the core product in the main navigation
 * (small-polish decision, 30 Dec 2026). Routes are unchanged.
 */
const moreLinks = [
  { label: "Workspace", href: "/workspace" },
  { label: "Student Hub", href: "/student" },
];

/**
 * Public site navbar. The mobile menu is a plain collapsible panel
 * (useState + aria-expanded) rather than a Dialog/Sheet component —
 * kept dependency-free since a full modal isn't needed for a simple
 * link list. Revisit if the mobile nav grows more complex.
 */
export function Navbar({ isSignedIn }: { isSignedIn: boolean }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const pathname = usePathname();

  // The AI Tutor link exists only while the Copilot feature flag is
  // on (src/lib/ai/feature-flag.ts); while disabled, no nav surface
  // promises a hidden feature.
  const navLinks = isCopilotEnabled()
    ? [...baseNavLinks, { label: "AI Tutor", href: "/tutor" }]
    : baseNavLinks;

  const links = isSignedIn
    ? [{ label: "Dashboard", href: "/dashboard" }, ...navLinks]
    : navLinks;

  const linkClass = (href: string) =>
    cn(
      "relative py-1 text-sm font-medium transition-colors hover:text-foreground",
      pathname === href || pathname?.startsWith(`${href}/`)
        ? "text-foreground after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:bg-accent"
        : "text-muted-foreground",
    );

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
      <Container className="flex h-16 items-center justify-between">
        <Link href="/" aria-label="Elecora home">
          <Logo />
        </Link>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Main">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={linkClass(link.href)}>
              {link.label}
            </Link>
          ))}
          {isSignedIn ? (
            <div className="relative">
              <button
                type="button"
                aria-expanded={moreOpen}
                aria-controls="more-nav"
                onClick={() => setMoreOpen((open) => !open)}
                className="flex items-center gap-1 py-1 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                More
                <ChevronDown
                  className={cn("size-3.5 transition-transform", moreOpen && "rotate-180")}
                  aria-hidden="true"
                />
              </button>
              {moreOpen ? (
                <div
                  id="more-nav"
                  className="absolute right-0 top-full mt-2 flex w-44 flex-col rounded-lg border border-border bg-background p-1.5 shadow-md"
                >
                  {moreLinks.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      onClick={() => setMoreOpen(false)}
                      className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      {link.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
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
                className="rounded-md px-2 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setMobileOpen(false)}
              >
                {link.label}
              </Link>
            ))}
            {isSignedIn ? (
              <>
                <p className="px-2 pt-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  More
                </p>
                {moreLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    className="rounded-md px-2 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                    onClick={() => setMobileOpen(false)}
                  >
                    {link.label}
                  </Link>
                ))}
              </>
            ) : null}
            <div className="mt-2 flex flex-col gap-2 border-t border-border pt-3">
              <AuthNav isSignedIn={isSignedIn} onNavigate={() => setMobileOpen(false)} />
            </div>
          </Container>
        </nav>
      ) : null}
    </header>
  );
}
