import { learnTopics } from "@/content/learn/topics";
import { practiceQuestions } from "@/content/learn/practice-questions";

/**
 * Quizzes landing page — pure data derivation (P6).
 *
 * The page reuses the existing practice-question bank and the
 * existing practice_attempts rows; nothing here fetches or renders.
 * Keeping the derivation pure means it is unit-testable without
 * rendering the page (this repo has no page-render test pattern).
 */

export interface QuizTopicSummary {
  slug: string;
  title: string;
  description: string;
  category: string;
  /** Questions in the bank for this topic (3 per topic, 18 total). */
  questionCount: number;
}

/** One quiz topic per Learn topic, with its question count from the real bank. */
export function getQuizTopics(): QuizTopicSummary[] {
  return learnTopics.map((topic) => ({
    slug: topic.slug,
    title: topic.title,
    description: topic.description,
    category: topic.category,
    questionCount: practiceQuestions.filter(
      (question) => question.topicSlug === topic.slug
    ).length,
  }));
}

export function getTotalQuestionCount(): number {
  return practiceQuestions.length;
}

export interface PracticeAttemptInput {
  topicSlug: string;
  correct: boolean;
}

export interface PerTopicPracticeStats {
  attempted: number;
  correct: number;
  /** Whole-percent accuracy, or null when nothing was attempted. */
  accuracy: number | null;
}

/**
 * Aggregates raw practice_attempts rows per topic. Attempts for a
 * slug with no Learn topic are ignored — a removed topic must not
 * break the page. Topics with no attempts are absent from the
 * result; the page reads that as "not attempted yet".
 */
export function aggregatePracticeAttemptsByTopic(
  attempts: PracticeAttemptInput[]
): Record<string, PerTopicPracticeStats> {
  const knownSlugs = new Set(learnTopics.map((topic) => topic.slug));
  const byTopic: Record<string, PerTopicPracticeStats> = {};
  for (const attempt of attempts) {
    if (!knownSlugs.has(attempt.topicSlug)) continue;
    const stats = (byTopic[attempt.topicSlug] ??= {
      attempted: 0,
      correct: 0,
      accuracy: null,
    });
    stats.attempted += 1;
    if (attempt.correct) stats.correct += 1;
  }
  for (const stats of Object.values(byTopic)) {
    stats.accuracy =
      stats.attempted === 0 ? null : Math.round((stats.correct / stats.attempted) * 100);
  }
  return byTopic;
}
