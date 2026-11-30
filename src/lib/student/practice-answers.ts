import { getLearnTopicBySlug } from "@/content/learn/topics";
import { practiceQuestions } from "@/content/learn/practice-questions";

/**
 * Check a practice answer against the question bank.
 *
 * Plain module (NOT "use server"): the server action in
 * src/lib/student/actions.ts calls this, and the unit test in
 * src/lib/student/__tests__/actions.test.ts imports it directly.
 * It has to live outside actions.ts because a "use server" file
 * may only export async functions — a sync export breaks the
 * production build ("Server Actions must be async functions").
 *
 * The client only sends which option was picked — correctness is
 * recomputed here from the bank's own correctIndex, so a forged
 * request cannot record a correct answer it never earned.
 */
export function verifyPracticeAnswer(
  topicSlug: string,
  questionId: string,
  selectedIndex: number
): { ok: true; correct: boolean } | { ok: false; error: string } {
  if (!getLearnTopicBySlug(topicSlug)) {
    return { ok: false, error: "That topic could not be found." };
  }
  const question = practiceQuestions.find(
    (q) => q.topicSlug === topicSlug && q.id === questionId
  );
  if (!question) {
    return { ok: false, error: "That question could not be found." };
  }
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 3) {
    return { ok: false, error: "That answer could not be found." };
  }
  return { ok: true, correct: selectedIndex === question.correctIndex };
}
