import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getQuizTopics, getTotalQuestionCount } from "@/lib/quizzes/quiz-summary";
import { getPracticeStats, getPracticeStatsByTopic } from "@/lib/student/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Quizzes | Elecora",
  description:
    "Multiple-choice practice quizzes for every Elecora lesson, with explanations and your real practice score.",
};

/**
 * Quizzes landing page (P6).
 *
 * Topics and question counts come from the real practice-question
 * bank; each card links to the existing per-topic practice page
 * (/learn/[slug]/practice) and its lesson — practice itself is not
 * rebuilt here. Scores come from the user's own practice_attempts
 * rows. Guests can practise without an account, but nothing is
 * recorded for them, so they see a sign-in prompt instead of stats
 * (same pattern as the Student Hub).
 */
export default async function QuizzesPage() {
  const topics = getQuizTopics();
  const totalQuestions = getTotalQuestionCount();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);

  const practiceStats = isSignedIn ? await getPracticeStats() : null;
  const statsByTopic = isSignedIn ? await getPracticeStatsByTopic() : {};

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Quizzes</h1>
        <p className="text-muted-foreground">
          {totalQuestions} multiple-choice questions across {topics.length} lessons. Each
          answer is explained, and your score is recorded when you are signed in.
        </p>
      </div>

      {isSignedIn && practiceStats ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">
              Your practice accuracy
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-lg font-semibold leading-snug">
              {practiceStats.accuracy === null ? "No attempts yet" : `${practiceStats.accuracy}%`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {practiceStats.total === 0
                ? "Answer practice questions to see your accuracy."
                : `${practiceStats.correct} correct out of ${practiceStats.total} answered.`}{" "}
              <Link href="/student" className="font-medium text-primary hover:underline">
                See details in the Student Hub →
              </Link>
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <p className="text-sm leading-relaxed">
              Sign in to record your quiz scores and track your accuracy per topic. You can
              still practise without an account — your answers just won&apos;t be saved.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/login" className={cn(buttonVariants({ size: "sm" }))}>
                Sign in
              </Link>
              <Link href="/signup" className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Create an account
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {topics.map((topic) => {
          const stats = statsByTopic[topic.slug];
          return (
            <Card key={topic.slug} className="flex flex-col">
              <CardHeader className="gap-2">
                <Badge variant="outline" className="w-fit">
                  {topic.category}
                </Badge>
                <CardTitle className="text-base">{topic.title}</CardTitle>
                <CardDescription>{topic.description}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <p className="text-sm text-muted-foreground">
                  {topic.questionCount} question{topic.questionCount === 1 ? "" : "s"}
                  {isSignedIn
                    ? stats
                      ? ` · ${stats.correct} correct out of ${stats.attempted} answered (${stats.accuracy}%)`
                      : " · Not attempted yet"
                    : ""}
                </p>
                <div className="mt-auto flex flex-wrap gap-2">
                  <Link
                    href={`/learn/${topic.slug}/practice`}
                    className={cn(buttonVariants({ size: "sm" }))}
                  >
                    Start quiz
                  </Link>
                  <Link
                    href={`/learn/${topic.slug}`}
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    Read the lesson
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
