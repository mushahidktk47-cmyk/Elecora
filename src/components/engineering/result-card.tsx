import { Check } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { UnitLabel } from "@/components/engineering/unit-label";
import { cn } from "@/lib/utils";

interface ResultCardProps {
  /** What the result represents, e.g. "Current" */
  label: string;
  value: number;
  unit: string;
  /** Which formula produced this result, e.g. "Using V = I × R" */
  formulaUsed?: string;
  className?: string;
}

/**
 * The highlighted output of a calculation. This is the ONE place a
 * numeric engineering answer is shown to the user — it must only ever
 * receive values computed by the deterministic engine in
 * src/calculations/, never a number produced by an AI model.
 * The result number is the focal point of the page: large mono,
 * tabular, with the verified badge and formula as supporting proof.
 */
export function ResultCard({ label, value, unit, formulaUsed, className }: ResultCardProps) {
  return (
    <Card className={cn("border-l-4 border-l-accent bg-card shadow-none", className)}>
      <CardContent className="p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </p>
          <span className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
            <Check className="size-3.5" aria-hidden="true" />
            Verified calculation
          </span>
        </div>
        <UnitLabel
          value={value}
          unit={unit}
          className="mt-3 block font-mono text-4xl font-semibold tabular-nums tracking-tight"
        />
        {formulaUsed ? (
          <p className="mt-3 border-t border-border pt-3 font-mono text-sm text-muted-foreground">
            {formulaUsed}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/**
 * Designed empty state shown before enough values are entered —
 * same panel shape as the result, so the page never looks blank
 * or unfinished while the student is typing.
 */
export function ResultEmptyState({
  message,
  className,
}: {
  message: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-dashed border-border bg-muted/30 p-6",
        className,
      )}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Result
      </p>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
    </div>
  );
}
