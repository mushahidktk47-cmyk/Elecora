"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  createCourse,
  updateCourse,
  deleteCourse,
  createAssignment,
  setAssignmentDone,
  deleteAssignment,
  createStudyTask,
  setStudyTaskDone,
  deleteStudyTask,
  createFlashcard,
  deleteFlashcard,
  clearPracticeHistory,
} from "@/lib/student/actions";

function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs text-destructive">{message}</p>;
}

export function CourseForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [semester, setSemester] = useState("");
  const [academicYear, setAcademicYear] = useState("");
  const [error, setError] = useState<string | undefined>();

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="course-name">Course name</Label>
          <Input
            id="course-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Circuit Analysis"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="course-code">Course code (optional)</Label>
          <Input
            id="course-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="e.g. ESE-211"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="course-semester">Semester</Label>
          <Input
            id="course-semester"
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            placeholder="e.g. Fall 2026"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="course-year">Academic year</Label>
          <Input
            id="course-year"
            value={academicYear}
            onChange={(e) => setAcademicYear(e.target.value)}
            placeholder="e.g. 2026–27"
          />
        </div>
      </div>
      <div>
        <Button
          type="button"
          disabled={isPending || name.trim() === "" || semester.trim() === "" || academicYear.trim() === ""}
          onClick={() =>
            startTransition(async () => {
              const result = await createCourse({
                name,
                code: code || undefined,
                semester,
                academicYear,
              });
              if (!result.success) setError(result.error);
              else {
                setName("");
                setCode("");
                setSemester("");
                setAcademicYear("");
                router.refresh();
              }
            })
          }
        >
          {isPending ? "Adding…" : "Add course"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function DeleteCourseButton({ courseId }: { courseId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          await deleteCourse(courseId);
          router.refresh();
        })
      }
    >
      Delete
    </Button>
  );
}

/**
 * One course card with inline editing. The Edit button opens the
 * same four fields as the create form, prefilled; Save calls the
 * existing updateCourse action. Deleting a course also removes
 * its assignments, study tasks, flashcards and notes (see
 * deleteCourse) — the confirm step is the button itself, as with
 * the other delete buttons on this page.
 */
export function CourseCard({
  course,
  assignmentCount,
  taskCount,
}: {
  course: { id: string; name: string; code: string | null; semester: string; academicYear: string };
  assignmentCount: number;
  taskCount: number;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(course.name);
  const [code, setCode] = useState(course.code ?? "");
  const [semester, setSemester] = useState(course.semester);
  const [academicYear, setAcademicYear] = useState(course.academicYear);
  const [error, setError] = useState<string | undefined>();

  function cancel() {
    setEditing(false);
    setName(course.name);
    setCode(course.code ?? "");
    setSemester(course.semester);
    setAcademicYear(course.academicYear);
    setError(undefined);
  }

  if (editing) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`edit-course-name-${course.id}`}>Course name</Label>
              <Input
                id={`edit-course-name-${course.id}`}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`edit-course-code-${course.id}`}>Course code (optional)</Label>
              <Input
                id={`edit-course-code-${course.id}`}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`edit-course-semester-${course.id}`}>Semester</Label>
              <Input
                id={`edit-course-semester-${course.id}`}
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`edit-course-year-${course.id}`}>Academic year</Label>
              <Input
                id={`edit-course-year-${course.id}`}
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={
                isPending || name.trim() === "" || semester.trim() === "" || academicYear.trim() === ""
              }
              onClick={() =>
                startTransition(async () => {
                  const result = await updateCourse(course.id, {
                    name,
                    code: code || undefined,
                    semester,
                    academicYear,
                  });
                  if (!result.success) setError(result.error);
                  else {
                    setEditing(false);
                    router.refresh();
                  }
                })
              }
            >
              {isPending ? "Saving…" : "Save changes"}
            </Button>
            <Button type="button" variant="outline" disabled={isPending} onClick={cancel}>
              Cancel
            </Button>
          </div>
          <FormError message={error} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="gap-2 pb-2">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base">{course.name}</CardTitle>
          <span className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteCourseButton courseId={course.id} />
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {course.code ? <Badge variant="outline">{course.code}</Badge> : null}
          <Badge variant="secondary">{course.semester}</Badge>
          <Badge variant="outline">{course.academicYear}</Badge>
        </div>
      </CardHeader>
      <CardContent className="pt-0 text-sm text-muted-foreground">
        {assignmentCount} assignment{assignmentCount === 1 ? "" : "s"} · {taskCount} study task
        {taskCount === 1 ? "" : "s"}
      </CardContent>
    </Card>
  );
}

export function AssignmentForm({ courses }: { courses: { id: string; name: string }[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | undefined>();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="assignment-title">Assignment</Label>
        <Input
          id="assignment-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Lab 5 report — RC circuits"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="assignment-course">Course (optional)</Label>
          <select
            id="assignment-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
          >
            <option value="">No course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="assignment-due">Due date (optional)</Label>
          <Input
            id="assignment-due"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </div>
      <div>
        <Button
          type="button"
          disabled={isPending || title.trim() === ""}
          onClick={() =>
            startTransition(async () => {
              const result = await createAssignment({
                title,
                courseId: courseId === "" ? undefined : courseId,
                dueDate: dueDate === "" ? undefined : dueDate,
              });
              if (!result.success) setError(result.error);
              else {
                setTitle("");
                setCourseId("");
                setDueDate("");
                router.refresh();
              }
            })
          }
        >
          {isPending ? "Adding…" : "Add assignment"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function AssignmentRow({
  id,
  title,
  courseName,
  dueDate,
  done,
}: {
  id: string;
  title: string;
  courseName: string | null;
  dueDate: string | null;
  done: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <div className="flex items-center justify-between gap-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={done}
          disabled={isPending}
          onChange={() =>
            startTransition(async () => {
              await setAssignmentDone(id, !done);
              router.refresh();
            })
          }
          className="size-4 accent-primary"
        />
        <span className={done ? "text-muted-foreground line-through" : "font-medium"}>{title}</span>
      </label>
      <span className="flex shrink-0 items-center gap-2">
        {courseName ? <span className="text-xs text-muted-foreground">{courseName}</span> : null}
        {dueDate ? <span className="text-xs text-muted-foreground">due {dueDate}</span> : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              await deleteAssignment(id);
              router.refresh();
            })
          }
        >
          Delete
        </Button>
      </span>
    </div>
  );
}

export function StudyTaskForm({ courses }: { courses: { id: string; name: string }[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState<string | undefined>();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="task-title">Study task</Label>
        <Input
          id="task-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Revise Thevenin examples, ch. 4"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="task-course">Course (optional)</Label>
          <select
            id="task-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
          >
            <option value="">No course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="task-due">Due date (optional)</Label>
          <Input
            id="task-due"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </div>
      </div>
      <div>
        <Button
          type="button"
          disabled={isPending || title.trim() === ""}
          onClick={() =>
            startTransition(async () => {
              const result = await createStudyTask({
                title,
                courseId: courseId === "" ? undefined : courseId,
                dueDate: dueDate === "" ? undefined : dueDate,
              });
              if (!result.success) setError(result.error);
              else {
                setTitle("");
                setCourseId("");
                setDueDate("");
                router.refresh();
              }
            })
          }
        >
          {isPending ? "Adding…" : "Add task"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function StudyTaskRow({
  id,
  title,
  courseName,
  dueDate,
  done,
}: {
  id: string;
  title: string;
  courseName: string | null;
  dueDate: string | null;
  done: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <div className="flex items-center justify-between gap-2">
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={done}
          disabled={isPending}
          onChange={() =>
            startTransition(async () => {
              await setStudyTaskDone(id, !done);
              router.refresh();
            })
          }
          className="size-4 accent-primary"
        />
        <span className={done ? "text-muted-foreground line-through" : "font-medium"}>{title}</span>
      </label>
      <span className="flex shrink-0 items-center gap-2">
        {courseName ? <span className="text-xs text-muted-foreground">{courseName}</span> : null}
        {dueDate ? <span className="text-xs text-muted-foreground">due {dueDate}</span> : null}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isPending}
          onClick={() =>
            startTransition(async () => {
              await deleteStudyTask(id);
              router.refresh();
            })
          }
        >
          Delete
        </Button>
      </span>
    </div>
  );
}

export function FlashcardForm({
  courses,
  lessonSlug,
}: {
  courses: { id: string; name: string }[];
  lessonSlug?: string;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState<string | undefined>();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-front">Front (question or term)</Label>
        <Input
          id="card-front"
          value={front}
          onChange={(e) => setFront(e.target.value)}
          placeholder="e.g. What is the time constant of an RC circuit?"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-back">Back (answer)</Label>
        <Input
          id="card-back"
          value={back}
          onChange={(e) => setBack(e.target.value)}
          placeholder="e.g. τ = R × C"
        />
      </div>
      {courses.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="card-course">Course (optional)</Label>
          <select
            id="card-course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
          >
            <option value="">No course</option>
            {courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div>
        <Button
          type="button"
          disabled={isPending || front.trim() === "" || back.trim() === ""}
          onClick={() =>
            startTransition(async () => {
              const result = await createFlashcard({
                front,
                back,
                courseId: courseId === "" ? undefined : courseId,
                lessonSlug,
              });
              if (!result.success) setError(result.error);
              else {
                setFront("");
                setBack("");
                setCourseId("");
                router.refresh();
              }
            })
          }
        >
          {isPending ? "Adding…" : "Add flashcard"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function DeleteFlashcardButton({ flashcardId }: { flashcardId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={isPending}
      onClick={() =>
        startTransition(async () => {
          await deleteFlashcard(flashcardId);
          router.refresh();
        })
      }
    >
      Delete
    </Button>
  );
}

/**
 * Two-click clear, following the DeleteBlockButton pattern.
 * Clearing removes the user's recorded practice answers only —
 * completed lessons are kept.
 */
export function ClearPracticeHistoryButton() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | undefined>();

  if (confirming) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium">Clear practice history?</p>
        <p className="text-xs text-muted-foreground">
          This clears your practice answers only. Your completed lessons are kept.
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={isPending}
            onClick={() =>
              startTransition(async () => {
                const result = await clearPracticeHistory();
                if (result.success) {
                  setConfirming(false);
                  router.refresh();
                } else {
                  setError(result.error);
                  setConfirming(false);
                }
              })
            }
          >
            {isPending ? "Clearing…" : "Yes, clear it"}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </div>
        <FormError message={error} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" variant="outline" size="sm" onClick={() => setConfirming(true)}>
          Clear practice history
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

/** Practice mode: flip through the user's own cards one at a time. */
export function FlashcardPractice({
  cards,
}: {
  cards: { id: string; front: string; back: string }[];
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);

  if (cards.length === 0) {
    return <p className="text-sm text-muted-foreground">No flashcards yet — add one above to start practicing.</p>;
  }

  const card = cards[Math.min(index, cards.length - 1)];

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        className="rounded-md border bg-muted/50 px-4 py-8 text-center text-sm leading-relaxed hover:border-primary/50"
        aria-label={flipped ? "Show front of card" : "Show back of card"}
      >
        <span className="mb-1 block text-xs font-medium text-muted-foreground">
          {flipped ? "Answer — tap to hide" : "Question — tap to reveal"}
        </span>
        {flipped ? card.back : card.front}
      </button>
      <div className="flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={index === 0}
          onClick={() => {
            setIndex((i) => Math.max(0, i - 1));
            setFlipped(false);
          }}
        >
          ← Previous
        </Button>
        <p className="text-xs text-muted-foreground">
          Card {index + 1} of {cards.length}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={index >= cards.length - 1}
          onClick={() => {
            setIndex((i) => Math.min(cards.length - 1, i + 1));
            setFlipped(false);
          }}
        >
          Next →
        </Button>
      </div>
    </div>
  );
}
