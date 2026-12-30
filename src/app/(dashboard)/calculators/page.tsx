import { Container } from "@/components/marketing/container";
import { CalculatorPreviewCard } from "@/components/marketing/calculator-preview-card";
import { calculatorRegistry } from "@/calculations/registry";

export default function CalculatorsPage() {
  return (
    <Container className="flex flex-col gap-8 py-12">
      <div className="flex flex-col gap-2">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          <span className="h-0.5 w-6 bg-accent" aria-hidden="true" />
          Engineering toolbox
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Calculators</h1>
        <p className="max-w-2xl leading-7 text-muted-foreground">
          Ten deterministic calculators. Enter your values, see the formula
          used, and save the verified result to your workspace.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {calculatorRegistry.map((calculator) => (
          <CalculatorPreviewCard key={calculator.slug} calculator={calculator} />
        ))}
      </div>
    </Container>
  );
}
