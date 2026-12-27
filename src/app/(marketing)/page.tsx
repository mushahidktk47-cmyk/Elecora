import { Hero } from "@/components/marketing/hero";
import { PopularCalculators } from "@/components/marketing/popular-calculators";
import { LearnPreview } from "@/components/marketing/learn-preview";
import { AiTutorCta } from "@/components/marketing/ai-tutor-cta";
import { LearnCta } from "@/components/marketing/learn-cta";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";

/**
 * Real Elecora homepage (Phase 3). Navbar/Footer come from the
 * (marketing) route group's layout.tsx, not this file.
 *
 * Content notes:
 * - Popular Calculators and Learn Preview read from the real
 *   registries (calculators, Learn topics) — no fabricated usage
 *   stats, no placeholder data.
 * - The search bar is wired to the real calculator registry.
 */
export default function HomePage() {
  return (
    <>
      <Hero />
      <PopularCalculators />
      <LearnPreview />
      {/* While the AI Copilot feature flag is off, the AI section is
          replaced by a Learn call-to-action — the homepage never
          promises a hidden feature. See src/lib/ai/feature-flag.ts. */}
      {isCopilotEnabled() ? <AiTutorCta /> : <LearnCta />}
    </>
  );
}
