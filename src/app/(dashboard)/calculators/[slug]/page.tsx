import { notFound } from "next/navigation";
import { getCalculatorBySlug } from "@/calculations/registry";
import { calculatorComponents } from "@/components/calculators/registry";
import { CurrentCalculationProvider } from "@/components/calculators/current-calculation-context";
import { SaveToWorkspaceButton } from "@/components/calculators/save-to-workspace-button";
import { createClient } from "@/lib/supabase/server";

interface CalculatorPageProps {
  params: Promise<{ slug: string }>;
}

/**
 * Generic calculator page — one file serves every calculator. It looks
 * up metadata from the framework-free registry (src/calculations/registry.ts)
 * and the matching React component from the UI-side registry
 * (src/components/calculators/registry.tsx), keeping those two concerns
 * separate as intended.
 *
 * CurrentCalculationProvider + SaveToWorkspaceButton are the only
 * Workspace v1a additions here — every calculator gets "Save to
 * Workspace" identically, without any calculator-specific save logic.
 */
export default async function CalculatorPage({ params }: CalculatorPageProps) {
  const { slug } = await params;

  const definition = getCalculatorBySlug(slug);
  const Calculator = calculatorComponents[slug];

  if (!definition || !Calculator) {
    notFound();
  }

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><span className="h-0.5 w-6 bg-accent" aria-hidden="true" />{definition.category}</p>
        <h1 className="text-3xl font-semibold tracking-tight">{definition.name}</h1>
        <p className="max-w-2xl leading-7 text-muted-foreground">{definition.description}</p>
      </div>

      <div className="flex w-full max-w-3xl flex-col gap-6">
      <CurrentCalculationProvider>
        <Calculator />
        <SaveToWorkspaceButton
          calculatorSlug={definition.slug}
          calculatorName={definition.name}
          isAuthenticated={Boolean(claims)}
        />
      </CurrentCalculationProvider>
      </div>
    </div>
  );
}
