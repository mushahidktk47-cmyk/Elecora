import { Hero } from "@/components/marketing/hero";
import { PopularCalculators } from "@/components/marketing/popular-calculators";
import { LearnPreview } from "@/components/marketing/learn-preview";
import { AiTutorCta } from "@/components/marketing/ai-tutor-cta";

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
      <AiTutorCta />
    </>
  );
}
