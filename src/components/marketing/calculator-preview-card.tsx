import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { calculatorFormulas } from "@/components/marketing/calculator-formulas";

interface CalculatorPreviewCardProps {
  calculator: {
    name: string;
    slug: string;
    description: string;
    category?: string;
  };
}

/**
 * Calculator card: category eyebrow, name, one-line use, and the
 * formula in mono at the foot — the equation is how a student
 * recognises the tool while scanning.
 */
export function CalculatorPreviewCard({ calculator }: CalculatorPreviewCardProps) {
  const formula = calculatorFormulas[calculator.slug];
  return (
    <Link
      href={`/calculators/${calculator.slug}`}
      className="group block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full shadow-none transition-colors group-hover:border-primary/60">
        <CardHeader className="gap-2 p-5">
          {calculator.category ? (
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {calculator.category}
            </p>
          ) : null}
          <CardTitle className="flex items-center justify-between gap-2 text-base">
            {calculator.name}
            <ArrowRight
              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
              aria-hidden="true"
            />
          </CardTitle>
          <CardDescription className="leading-6">{calculator.description}</CardDescription>
          {formula ? (
            <p className="mt-2 border-t border-border pt-3 font-mono text-sm font-medium tracking-tight text-foreground">
              {formula}
            </p>
          ) : null}
        </CardHeader>
      </Card>
    </Link>
  );
}
