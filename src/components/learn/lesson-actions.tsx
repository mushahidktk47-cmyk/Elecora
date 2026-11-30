"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  markLessonComplete,
  unmarkLessonComplete,
  addFavorite,
  removeFavorite,
} from "@/lib/workspace/personal";

/**
 * Lesson actions (Stage 2, Workflow 2: lesson to practice).
 *
 * "Mark as complete" writes a real lesson_progress row — the
 * Student Hub counts completed lessons from these rows, never from
 * an estimate. The favorite button saves the lesson to the user's
 * workspace favorites.
 */
export function MarkCompleteButton({
  lessonSlug,
  initialCompleted,
}: {
  lessonSlug: string;
  initialCompleted: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [completed, setCompleted] = useState(initialCompleted);
  const [error, setError] = useState<string | undefined>();

  function toggle() {
    setError(undefined);
    startTransition(async () => {
      const result = completed
        ? await unmarkLessonComplete(lessonSlug)
        : await markLessonComplete(lessonSlug);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setCompleted(!completed);
      router.refresh();
    });
  }

  return (
    <span className="flex flex-col items-start gap-1">
      <Button type="button" variant={completed ? "secondary" : "default"} disabled={isPending} onClick={toggle}>
        {isPending ? "Saving…" : completed ? "✓ Completed — tap to undo" : "Mark as complete"}
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}

export function LessonFavoriteButton({
  lessonSlug,
  initialFavorited,
}: {
  lessonSlug: string;
  initialFavorited: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [favorited, setFavorited] = useState(initialFavorited);
  const [error, setError] = useState<string | undefined>();

  function toggle() {
    setError(undefined);
    startTransition(async () => {
      const result = favorited
        ? await removeFavorite("lesson", lessonSlug)
        : await addFavorite("lesson", lessonSlug);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setFavorited(!favorited);
      router.refresh();
    });
  }

  return (
    <span className="flex flex-col items-start gap-1">
      <Button type="button" variant="outline" disabled={isPending} onClick={toggle}>
        {isPending ? "Saving…" : favorited ? "★ Favorited" : "☆ Favorite this lesson"}
      </Button>
      {error ? <span className="text-xs text-destructive">{error}</span> : null}
    </span>
  );
}
