import Link from "next/link";
import { ArrowRight, BookOpen, Bot, Check } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { SearchBar } from "@/components/marketing/search-bar";
import { Container } from "@/components/marketing/container";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";
import { calculateOhmsLaw } from "@/calculations/ohms-law";
import { cn } from "@/lib/utils";

/**
 * Hero worked example: 12 V across a 1 kΩ resistor — a realistic
 * lab value (12 mA, 144 mW). The current is computed here by the
 * same deterministic engine the calculators use, never typed in
 * as a marketing number.
 */
function WorkedExample() {
  const voltage = 12;
  const resistanceOhms = 1000;
  const result = calculateOhmsLaw({ voltage, resistance: resistanceOhms });
  const currentAmps = result.success ? result.data.value : 0;
  const currentMa = Number((currentAmps * 1000).toPrecision(12));
  const powerMw = Number((voltage * currentAmps * 1000).toPrecision(12));

  return (
    <div className="w-full rounded-xl border border-border bg-card p-6 text-left">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Worked example · Ohm&apos;s Law
        </p>
        <span className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-accent-foreground">
          <Check className="size-3.5" aria-hidden="true" />
          Verified calculation
        </span>
      </div>

      <p className="mt-5 font-mono text-base text-muted-foreground">
        V = 12 V&nbsp;&nbsp;·&nbsp;&nbsp;R = 1 kΩ
      </p>
      <p className="mt-2 font-mono text-lg tracking-tight">I = V / R = 12 / 1000</p>
      <p className="mt-4 font-mono text-4xl font-semibold tabular-nums tracking-tight">
        {currentMa} mA
      </p>
      <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
        Power dissipated:{" "}
        <span className="font-mono font-medium tabular-nums text-foreground">
          {powerMw} mW
        </span>{" "}
        — safe for a standard lab resistor.
      </p>
    </div>
  );
}

export function Hero() {
  // While the AI Copilot feature flag is off, the hero makes no AI
  // claim and the second button goes to Learn instead of the hidden
  // tutor. See src/lib/ai/feature-flag.ts.
  const copilotEnabled = isCopilotEnabled();

  return (
    <section className="border-b border-border">
      <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-14">
        <div className="flex flex-col items-start gap-6">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            <span className="h-0.5 w-6 bg-accent" aria-hidden="true" />
            Electrical engineering, verified
          </p>
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight sm:text-5xl sm:leading-[1.1]">
            Learn and calculate electrical engineering, all in one place
          </h1>
          <p className="max-w-xl text-base leading-7 text-muted-foreground sm:text-lg sm:leading-8">
            {copilotEnabled
              ? "Calculators, formulas, and an AI tutor built for electrical engineering students — with every numeric answer computed by verified, deterministic formulas, not guessed by AI."
              : "Calculators, formulas, and clear lessons built for electrical engineering students — with every numeric answer computed by a verified formula, shown step by step."}
          </p>

          <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link
              href="/calculators"
              className={cn(buttonVariants({ size: "lg" }), "w-full sm:w-auto")}
            >
              Explore Calculators
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
            {copilotEnabled ? (
              <Link
                href="/tutor"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "w-full sm:w-auto",
                )}
              >
                <Bot className="size-4" aria-hidden="true" />
                Ask AI Tutor
              </Link>
            ) : (
              <Link
                href="/learn"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "w-full sm:w-auto",
                )}
              >
                <BookOpen className="size-4" aria-hidden="true" />
                Browse Lessons
              </Link>
            )}
          </div>

          <SearchBar className="w-full max-w-xl" />
        </div>

        <WorkedExample />
      </Container>
    </section>
  );
}
