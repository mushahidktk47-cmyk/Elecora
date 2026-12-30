import { cn } from "@/lib/utils";

interface FormulaDisplayProps {
  /** The formula, e.g. "V = I × R" */
  formula: string;
  /** Optional short label above the formula, e.g. "Ohm's Law" */
  label?: string;
  className?: string;
}

/**
 * Displays an electrical engineering formula in monospace, so variables
 * and operators line up cleanly (unlike a proportional font where
 * "V" and "I" have different widths). The formula is a designed
 * element, not a caption — it is the most EE thing on the page.
 */
export function FormulaDisplay({ formula, label, className }: FormulaDisplayProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label ? (
        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </span>
      ) : null}
      <span className="font-mono text-2xl font-medium tracking-tight">{formula}</span>
    </div>
  );
}
