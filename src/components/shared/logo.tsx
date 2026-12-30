import { cn } from "@/lib/utils";

/**
 * Elecora circuit-trace "E" mark (final brand logo, 21 Nov 2026),
 * redrawn as flat vector geometry in the single brand blue so it
 * stays crisp at navbar size and works on light and dark surfaces.
 * No gradient, no shadow — the shape carries the identity.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 56"
      role="img"
      aria-label="Elecora"
      className={cn("h-7 w-auto shrink-0", className)}
      fill="none"
      stroke="#2f6fed"
      strokeWidth="5"
      strokeLinejoin="miter"
      strokeLinecap="square"
    >
      {/* Outer trace: top bar, left spine with node, bottom bar */}
      <path d="M60 5 H24 L11 18 V38 L24 51 H60" />
      {/* Inner E: top and middle bars joined on the left */}
      <path d="M54 16 H31 L23 24 V32 H47" />
      {/* Inner E: bottom bar */}
      <path d="M23 40 L31 46 H54" />
      {/* Trace nodes */}
      <circle cx="11" cy="28" r="4.5" fill="var(--background)" />
      <circle cx="53" cy="32" r="4" fill="var(--background)" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight">Elecora</span>
    </span>
  );
}
