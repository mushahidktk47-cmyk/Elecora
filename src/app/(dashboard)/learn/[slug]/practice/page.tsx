import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getLearnTopicBySlug } from "@/content/learn/topics";
import { getPracticeQuestionsByTopic } from "@/content/learn/practice-questions";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PracticeQuiz } from "@/components/learn/practice-quiz";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const topic = getLearnTopicBySlug(slug);
  return {
    title: topic ? `Practice: ${topic.title} | Elecora Learn` : "Practice | Elecora Learn",
    description: topic
      ? `Practice questions for ${topic.title}, with explanations.`
      : undefined,
  };
}

/**
 * Practice questions for one Learn topic (Stage 2, Workflow 2).
 *
 * Questions come from the deterministic bank — every numeric answer
 * verified against the topic's own formulas. The `verify.recompute`
 * closures never cross to the client; only serializable fields are
 * passed to the quiz component.
 */
export default async function PracticePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const topic = getLearnTopicBySlug(slug);
  if (!topic) notFound();

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(claims);

  const questions = getPracticeQuestionsByTopic(slug).map((q) => ({
    id: q.id,
    question: q.question,
    options: q.options,
    correctIndex: q.correctIndex,
    explanation: q.explanation,
  }));

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-1">
        <Link href={`/learn/${topic.slug}`} className="w-fit text-sm font-medium text-primary hover:underline">
          ← Back to {topic.title}
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Practice: {topic.title}</h1>
        <p className="text-muted-foreground">
          {questions.length} questions. Each answer is explained, and your score is recorded
          when you are signed in.
        </p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Questions</CardTitle>
        </CardHeader>
        <CardContent>
          <PracticeQuiz
            topicSlug={topic.slug}
            topicTitle={topic.title}
            questions={questions}
            isSignedIn={isSignedIn}
          />
        </CardContent>
      </Card>
      {!isSignedIn ? (
        <p className="text-sm text-muted-foreground">
          You can practice without an account, but your answers are only recorded — and counted
          in the Student Hub — when you are signed in.
        </p>
      ) : null}
    </div>
  );
}
