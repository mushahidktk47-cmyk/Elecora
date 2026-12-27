import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { learnTopics, getLearnTopicBySlug } from "@/content/learn/topics";
import { getCalculatorBySlug } from "@/calculations/registry";
import { listCompletedLessons, listFavorites } from "@/lib/workspace/personal";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { MarkCompleteButton, LessonFavoriteButton } from "@/components/learn/lesson-actions";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";

export function generateStaticParams() {
  return learnTopics.map((topic) => ({ slug: topic.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const topic = getLearnTopicBySlug(slug);
  return {
    title: topic ? `${topic.title} | Elecora Learn` : "Learn | Elecora",
    description: topic?.description,
  };
}

/**
 * A single Learn lesson. Server-rendered from the typed topic data
 * in src/content/learn/topics.ts — no CMS, no fetching. Related
 * calculators link to the real calculator pages; the registry test
 * guarantees those slugs exist.
 */
export default async function LearnTopicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const topic = getLearnTopicBySlug(slug);
  if (!topic) notFound();

  const example = topic.workedExample;

  // Stage 2: completed + favorite state for this lesson, only when
  // the visitor is signed in. Guests see the buttons too, but the
  // server actions return "You must be signed in." instead of
  // writing anything.
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);
  const completedSlugs = isSignedIn ? await listCompletedLessons() : [];
  const favorites = isSignedIn ? await listFavorites() : [];
  const isCompleted = completedSlugs.includes(slug);
  const isFavorited = favorites.some((f) => f.itemType === "lesson" && f.itemId === slug);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3">
        <Link
          href="/learn"
          className="w-fit text-sm font-medium text-primary hover:underline"
        >
          ← All lessons
        </Link>
        <Badge variant="outline" className="w-fit">
          {topic.category}
        </Badge>
        <h1 className="text-2xl font-semibold tracking-tight">{topic.title}</h1>
        <p className="text-muted-foreground">{topic.description}</p>
      </div>

      <section className="flex flex-col gap-3">
        {topic.explanation.map((paragraph, index) => (
          <p key={index} className="leading-relaxed">
            {paragraph}
          </p>
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Key formulas</h2>
        {topic.formulas.map((formula) => (
          <Card key={formula.expression}>
            <CardHeader className="gap-3 pb-2">
              <CardTitle className="font-mono text-base font-semibold">
                {formula.expression}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 pt-0">
              {formula.symbols.map((symbol) => (
                <p key={symbol.symbol} className="text-sm text-muted-foreground">
                  <span className="font-mono font-medium text-foreground">
                    {symbol.symbol}
                  </span>
                  {" — "}
                  {symbol.meaning}
                </p>
              ))}
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold tracking-tight">Worked example</h2>
        <Card>
          <CardHeader className="gap-2">
            <CardTitle className="text-base">{example.title}</CardTitle>
            <p className="text-sm leading-relaxed">{example.problem}</p>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">Given</p>
              <ul className="list-disc pl-5 text-sm text-muted-foreground">
                {example.given.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium">Solution</p>
              <ol className="list-decimal pl-5 text-sm leading-relaxed">
                {example.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm font-semibold">
              {example.result}
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Common mistakes</h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed">
          {topic.commonMistakes.map((mistake) => (
            <li key={mistake}>{mistake}</li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Where you will use this</h2>
        <ul className="list-disc space-y-2 pl-5 leading-relaxed">
          {topic.applications.map((application) => (
            <li key={application}>{application}</li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Try it with a calculator</h2>
        <div className="flex flex-wrap gap-2">
          {topic.relatedCalculators.map((calculatorSlug) => {
            const calculator = getCalculatorBySlug(calculatorSlug);
            if (!calculator) return null;
            return (
              <Link
                key={calculatorSlug}
                href={`/calculators/${calculatorSlug}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
              >
                {calculator.name}
              </Link>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Keep learning</h2>
        <div className="flex flex-wrap items-center gap-2">
          <MarkCompleteButton lessonSlug={topic.slug} initialCompleted={isCompleted} />
          <LessonFavoriteButton lessonSlug={topic.slug} initialFavorited={isFavorited} />
          {/* Hidden while the AI Copilot feature flag is off
              (src/lib/ai/feature-flag.ts). */}
          {isCopilotEnabled() ? (
            <Link
              href={`/tutor?mode=tutor&q=${encodeURIComponent(`Explain ${topic.title} to me`)}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              Ask Copilot about this lesson
            </Link>
          ) : null}
          <Link
            href={`/learn/${topic.slug}/practice`}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Practice questions
          </Link>
        </div>
        {!isSignedIn ? (
          <p className="text-sm text-muted-foreground">
            Sign in to save your progress and favorites — your completed lessons count toward
            your Student Hub progress.
          </p>
        ) : null}
      </section>
    </div>
  );
}
