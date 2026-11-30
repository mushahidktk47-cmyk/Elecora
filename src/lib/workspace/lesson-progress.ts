import { learnTopics } from "@/content/learn/topics";

/**
 * Pure helper for lesson progress. Kept in its own module — NOT in
 * a "use server" file, because Next.js requires every export of a
 * server-action file to be an async function, and this is a plain
 * synchronous calculation.
 */
export function lessonProgressSummary(completedSlugs: string[]): {
  completed: number;
  total: number;
} {
  return { completed: completedSlugs.length, total: learnTopics.length };
}
