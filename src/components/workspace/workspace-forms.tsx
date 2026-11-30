"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  createCollection,
  deleteCollection,
  removeCollectionItem,
  addCollectionItem,
  createNote,
  updateNote,
  deleteNote,
  removeFavorite,
  linkCalculationToCourse,
  unlinkCalculationFromCourse,
} from "@/lib/workspace/personal";
import type { FavoriteItemType, CollectionItemType } from "@/lib/workspace/item-types";

/** Small inline error line shared by the forms below. */
function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs text-destructive">{message}</p>;
}

export function CollectionForm() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | undefined>();

  function handleCreate() {
    setError(undefined);
    startTransition(async () => {
      const result = await createCollection(name, description || undefined);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setName("");
      setDescription("");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="collection-name">Collection name</Label>
        <Input
          id="collection-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Motor project, Exam revision"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="collection-description">Description (optional)</Label>
        <Input
          id="collection-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What is this collection for?"
        />
      </div>
      <div>
        <Button type="button" onClick={handleCreate} disabled={isPending || name.trim() === ""}>
          {isPending ? "Creating…" : "Create collection"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function NoteForm({
  lessonSlug,
  courses,
}: {
  lessonSlug?: string;
  courses: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState<string | undefined>();

  function handleCreate() {
    setError(undefined);
    startTransition(async () => {
      const result = await createNote({
        title,
        body,
        lessonSlug,
        courseId: courseId === "" ? undefined : courseId,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setTitle("");
      setBody("");
      setCourseId("");
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="note-title">Note title</Label>
        <Input
          id="note-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Why the fridge dims the lights"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="note-body">Note</Label>
        <textarea
          id="note-body"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          placeholder="Write the note in your own words…"
          className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground"
        />
      </div>
      {courses.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="note-course">Link to a course (optional)</Label>
          <select
            id="note-course"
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
        <Button type="button" onClick={handleCreate} disabled={isPending || title.trim() === ""}>
          {isPending ? "Saving…" : "Save note"}
        </Button>
      </div>
      <FormError message={error} />
    </div>
  );
}

export function DeleteCollectionButton({ collectionId }: { collectionId: string }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | undefined>();
  return (
    <span className="flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={() =>
          startTransition(async () => {
            const result = await deleteCollection(collectionId);
            if (!result.success) setError(result.error);
            else router.refresh();
          })
        }
      >
        Delete
      </Button>
      <FormError message={error} />
    </span>
  );
}

export function RemoveCollectionItemButton({ itemId }: { itemId: string }) {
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
          await removeCollectionItem(itemId);
          router.refresh();
        })
      }
    >
      Remove
    </Button>
  );
}

export function DeleteNoteButton({ noteId }: { noteId: string }) {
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
          await deleteNote(noteId);
          router.refresh();
        })
      }
    >
      Delete
    </Button>
  );
}

/**
 * One note card with inline editing. The Edit button opens the
 * title and body prefilled; Save calls the existing updateNote
 * action. Notes linked to a lesson or a course keep those links —
 * editing only changes the title and body.
 */
export function NoteCard({
  note,
  courseName,
  lesson,
}: {
  note: { id: string; title: string; body: string };
  courseName: string | null;
  lesson: { slug: string; title: string } | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [error, setError] = useState<string | undefined>();

  function cancel() {
    setEditing(false);
    setTitle(note.title);
    setBody(note.body);
    setError(undefined);
  }

  if (editing) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-3 p-6">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`edit-note-title-${note.id}`}>Note title</Label>
            <Input
              id={`edit-note-title-${note.id}`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`edit-note-body-${note.id}`}>Note</Label>
            <textarea
              id={`edit-note-body-${note.id}`}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              disabled={isPending || title.trim() === ""}
              onClick={() =>
                startTransition(async () => {
                  const result = await updateNote(note.id, { title, body });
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
      <CardContent className="flex flex-col gap-2 p-6">
        <div className="flex items-start justify-between gap-2">
          <p className="font-medium">{note.title}</p>
          <span className="flex shrink-0 items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteNoteButton noteId={note.id} />
          </span>
        </div>
        {note.body ? (
          <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-muted-foreground">
            {note.body}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {courseName ? <Badge variant="outline">{courseName}</Badge> : null}
          {lesson ? (
            <Link href={`/learn/${lesson.slug}`}>
              <Badge variant="outline" className="hover:border-primary">
                Lesson: {lesson.title}
              </Badge>
            </Link>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function RemoveFavoriteButton({
  itemType,
  itemId,
}: {
  itemType: FavoriteItemType;
  itemId: string;
}) {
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
          await removeFavorite(itemType, itemId);
          router.refresh();
        })
      }
    >
      Remove
    </Button>
  );
}

/** Add this item to one of the user's collections (used on /saved/[id]). */
export function AddToCollectionForm({
  itemType,
  itemId,
  collections,
}: {
  itemType: CollectionItemType;
  itemId: string;
  collections: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [collectionId, setCollectionId] = useState("");
  const [status, setStatus] = useState<"idle" | "success" | "error">("idle");
  const [error, setError] = useState<string | undefined>();

  if (collections.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Create a collection in your workspace first, then add this calculation to it.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {status === "success" ? (
        <Alert variant="success">
          <AlertDescription>Added to the collection.</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="add-to-collection">Collection</Label>
        <select
          id="add-to-collection"
          value={collectionId}
          onChange={(e) => {
            setCollectionId(e.target.value);
            setStatus("idle");
          }}
          className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
        >
          <option value="">Choose a collection…</option>
          {collections.map((collection) => (
            <option key={collection.id} value={collection.id}>
              {collection.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Button
          type="button"
          disabled={isPending || collectionId === ""}
          onClick={() =>
            startTransition(async () => {
              const result = await addCollectionItem(collectionId, itemType, itemId);
              if (!result.success) {
                setStatus("error");
                setError(result.error);
              } else {
                setStatus("success");
                router.refresh();
              }
            })
          }
        >
          {isPending ? "Adding…" : "Add to collection"}
        </Button>
      </div>
      <FormError message={status === "error" ? error : undefined} />
    </div>
  );
}

/** Link a saved calculation to one of the user's courses (Workflow 1). */
export function LinkToCourseForm({
  savedCalculationId,
  courses,
  linkedCourseIds,
}: {
  savedCalculationId: string;
  courses: { id: string; name: string }[];
  linkedCourseIds: string[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [courseId, setCourseId] = useState("");
  const [error, setError] = useState<string | undefined>();

  if (courses.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Create a course in the Student Hub first, then link this calculation to it.
      </p>
    );
  }

  const unlinked = courses.filter((c) => !linkedCourseIds.includes(c.id));

  return (
    <div className="flex flex-col gap-3">
      {unlinked.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          This calculation is linked to all of your courses.
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="link-course">Course</Label>
            <select
              id="link-course"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
            >
              <option value="">Choose a course…</option>
              {unlinked.map((course) => (
                <option key={course.id} value={course.id}>
                  {course.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Button
              type="button"
              disabled={isPending || courseId === ""}
              onClick={() =>
                startTransition(async () => {
                  const result = await linkCalculationToCourse(savedCalculationId, courseId);
                  if (!result.success) setError(result.error);
                  else {
                    setCourseId("");
                    router.refresh();
                  }
                })
              }
            >
              {isPending ? "Linking…" : "Link to course"}
            </Button>
          </div>
        </>
      )}
      <FormError message={error} />
      {linkedCourseIds.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {courses
            .filter((c) => linkedCourseIds.includes(c.id))
            .map((course) => (
              <span
                key={course.id}
                className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs"
              >
                {course.name}
                <button
                  type="button"
                  aria-label={`Remove link to ${course.name}`}
                  disabled={isPending}
                  onClick={() =>
                    startTransition(async () => {
                      await unlinkCalculationFromCourse(savedCalculationId, course.id);
                      router.refresh();
                    })
                  }
                  className="font-medium text-muted-foreground hover:text-foreground"
                >
                  ×
                </button>
              </span>
            ))}
        </div>
      ) : null}
    </div>
  );
}
