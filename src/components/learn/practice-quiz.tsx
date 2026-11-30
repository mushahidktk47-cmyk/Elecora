"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { recordPracticeAttempt } from "@/lib/student/actions";

/**
 * Practice quiz for one Learn topic (Stage 2, Workflow 2).
 *
 * The questions come from the deterministic bank in
 * src/content/learn/practice-questions.ts — the correct answer is
 * the one the bank verified against the topic's own formulas.
 * Answering records a real practice_attempts row (signed-in users
 * only; guests can still practice, but nothing is recorded), and
 * the running score shown is the score of this session only.
 */

export interface PracticeQuestionView {
  id: string;
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
}

export function PracticeQuiz({
  topicSlug,
  topicTitle,
  questions,
  isSignedIn,
}: {
  topicSlug: string;
  topicTitle: string;
  questions: PracticeQuestionView[];
  isSignedIn: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answered, setAnswered] = useState<Record<string, boolean>>({});
  const [finished, setFinished] = useState(false);
  const [, startTransition] = useTransition();

  if (questions.length === 0) {
    return <p className="text-sm text-muted-foreground">No practice questions for this topic yet.</p>;
  }

  const question = questions[Math.min(index, questions.length - 1)];
  const correctCount = Object.values(answered).filter(Boolean).length;

  function answer(optionIndex: number) {
    if (selected !== null) return;
    const correct = optionIndex === question.correctIndex;
    setSelected(optionIndex);
    setAnswered((prev) => ({ ...prev, [question.id]: correct }));
    if (isSignedIn) {
      // Only the picked option is sent — the server recomputes
      // correctness from the question bank (see
      // verifyPracticeAnswer), so a forged request cannot fake a
      // correct answer.
      startTransition(async () => {
        await recordPracticeAttempt({ topicSlug, questionId: question.id, selectedIndex: optionIndex });
      });
    }
  }

  function next() {
    if (index + 1 >= questions.length) {
      setFinished(true);
      return;
    }
    setIndex((i) => i + 1);
    setSelected(null);
  }

  function restart() {
    setIndex(0);
    setSelected(null);
    setAnswered({});
    setFinished(false);
  }

  if (finished) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-lg font-semibold">
          You scored {correctCount} out of {questions.length} on {topicTitle}.
        </p>
        <p className="text-sm text-muted-foreground">
          {isSignedIn
            ? "Your answers are recorded — see your accuracy in the Student Hub."
            : "Sign in to record your practice and track accuracy in the Student Hub."}
        </p>
        <div>
          <Button type="button" onClick={restart}>
            Practice again
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Question {index + 1} of {questions.length} · {correctCount} correct so far
      </p>
      <p className="font-medium leading-relaxed">{question.question}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {question.options.map((option, optionIndex) => {
          const isCorrect = selected !== null && optionIndex === question.correctIndex;
          const isWrongPick = selected === optionIndex && optionIndex !== question.correctIndex;
          return (
            <Button
              key={option}
              type="button"
              variant={isCorrect ? "default" : isWrongPick ? "destructive" : "outline"}
              disabled={selected !== null}
              onClick={() => answer(optionIndex)}
              className="h-auto justify-start whitespace-normal py-3 text-left"
            >
              {option}
            </Button>
          );
        })}
      </div>
      {selected !== null ? (
        <div className="flex flex-col gap-3 rounded-md border p-4">
          <p className="text-sm font-medium">
            {selected === question.correctIndex ? "Correct." : "Not quite — the correct answer is highlighted above."}
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">{question.explanation}</p>
          <div>
            <Button type="button" onClick={next}>
              {index + 1 >= questions.length ? "See my score" : "Next question"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
