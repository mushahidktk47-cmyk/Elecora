import Link from "next/link";
import { BookOpen, Calculator, ListChecks } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Container } from "@/components/marketing/container";
import { cn } from "@/lib/utils";

const capabilities = [
  {
    icon: BookOpen,
    title: "Learn the concepts",
    description:
      "Clear lessons with formulas and worked examples for core electrical engineering topics.",
  },
  {
    icon: Calculator,
    title: "Calculate with confidence",
    description:
      "Every result comes from verified, deterministic formulas — shown with its working, never guessed.",
  },
  {
    icon: ListChecks,
    title: "Practice and check yourself",
    description:
      "Practice questions and quizzes that mark your answers on the server, so progress is real.",
  },
];

/**
 * Homepage call-to-action shown while the AI Copilot feature flag is
 * off (src/lib/ai/feature-flag.ts), in place of AiTutorCta — the
 * homepage must never promise a hidden feature. Same flat layout as
 * the AI section so the page keeps its shape.
 */
export function LearnCta() {
  return (
    <section className="border-b border-border py-16">
      <Container className="flex flex-col items-center gap-8 text-center">
        <div className="flex flex-col items-center gap-3">
          <BookOpen className="size-8 text-primary" aria-hidden="true" />
          <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Learn electrical engineering step by step
          </h2>
          <p className="max-w-xl text-muted-foreground">
            Lessons explain the idea, calculators do the arithmetic, and
            practice questions check that it stuck.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          {capabilities.map(({ icon: Icon, title, description }) => (
            <div key={title} className="flex flex-col items-center gap-2 text-center">
              <Icon className="size-5 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold">{title}</h3>
              <p className="text-sm text-muted-foreground">{description}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row">
          <Link href="/learn" className={cn(buttonVariants({ size: "lg" }))}>
            Start Learning
          </Link>
          <Link
            href="/quizzes"
            className={cn(buttonVariants({ variant: "outline", size: "lg" }))}
          >
            Try a Quiz
          </Link>
        </div>
      </Container>
    </section>
  );
}
