"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getLearnTopicBySlug } from "@/content/learn/topics";
import { verifyPracticeAnswer } from "./practice-answers";
import {
  aggregatePracticeAttemptsByTopic,
  type PerTopicPracticeStats,
} from "@/lib/quizzes/quiz-summary";

/**
 * Student Hub — Server Actions (Stage 2).
 *
 * Same discipline as the rest of the workspace: identity from
 * supabase.auth.getClaims(), Zod validation, ownership checked on
 * every write (RLS is the backstop). Tables live in migration
 * 0004_stage2_workspace.sql; if it has not been applied yet, actions
 * fail gracefully instead of crashing.
 *
 * Curricula are deliberately free-form: a course has a name, an
 * optional code, a semester label (e.g. "Fall 2026") and an academic
 * year (e.g. "2026–27") chosen by the user — no fixed university
 * structure is imposed.
 */

export interface ActionResult {
  success: boolean;
  error?: string;
  id?: string;
}

async function getUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  return claimsData ? (claimsData.claims.sub as string) : null;
}

function notSignedIn(): ActionResult {
  return { success: false, error: "You must be signed in." };
}

function notSetUp(): ActionResult {
  return {
    success: false,
    error: "Your workspace is not set up yet — the Stage 2 database update has not been applied.",
  };
}

/**
 * PostgREST errors are plain objects, not Error instances — so
 * `error instanceof Error` never matches them and `String(error)`
 * is just "[object Object]". Read the code instead: PGRST205 is
 * PostgREST's "could not find the table" code, 42P01 is Postgres'
 * own "relation does not exist". The message check stays as a
 * fallback for Error-shaped failures.
 */
function isMissingTable(error: unknown): boolean {
  if (error && typeof error === "object") {
    const code = (error as { code?: unknown }).code;
    if (code === "PGRST205" || code === "42P01") return true;
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") {
      return message.includes("PGRST205") || message.toLowerCase().includes("could not find the table");
    }
    return false;
  }
  const message = String(error ?? "");
  return message.includes("PGRST205") || message.toLowerCase().includes("could not find the table");
}

/** A mutation matched no row: the target never existed, or belongs to someone else. */
function notFound(what: string): ActionResult {
  return { success: false, error: `That ${what} could not be found.` };
}

/**
 * A YYYY-MM-DD string that is also a real calendar date — the
 * regex alone accepts impossible dates like 2026-13-40, which
 * only fail later at the database insert with a generic error.
 */
const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid due date.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    );
  }, "Use a valid due date.");

const courseSchema = z.object({
  name: z.string().trim().min(1, "Give the course a name.").max(200),
  code: z.string().trim().max(50).optional(),
  semester: z.string().trim().min(1, "Choose a semester.").max(100),
  academicYear: z.string().trim().min(1, "Enter the academic year.").max(50),
});

export interface CourseSummary {
  id: string;
  name: string;
  code: string | null;
  semester: string;
  academicYear: string;
  createdAt: string;
}

export async function listCourses(): Promise<CourseSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("courses")
    .select("id, name, code, semester, academic_year, created_at")
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    code: (row.code as string | null) ?? null,
    semester: row.semester as string,
    academicYear: row.academic_year as string,
    createdAt: row.created_at as string,
  }));
}

export async function createCourse(input: {
  name: string;
  code?: string;
  semester: string;
  academicYear: string;
}): Promise<ActionResult> {
  const parsed = courseSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid course." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("courses")
    .insert({
      user_id: userId,
      name: parsed.data.name,
      code: parsed.data.code ?? null,
      semester: parsed.data.semester,
      academic_year: parsed.data.academicYear,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not create the course. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function updateCourse(
  id: string,
  input: { name: string; code?: string; semester: string; academicYear: string }
): Promise<ActionResult> {
  const parsed = courseSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid course." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("courses")
    .update({
      name: parsed.data.name,
      code: parsed.data.code ?? null,
      semester: parsed.data.semester,
      academic_year: parsed.data.academicYear,
    })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the course." };
  }
  if (!data || data.length === 0) return notFound("course");
  return { success: true };
}

export async function deleteCourse(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  // Ownership first: only the course owner's linked work may be
  // removed, and a missing course reports "not found" instead of
  // a silent success.
  if (!(await courseBelongsToUser(supabase, userId, id))) {
    return notFound("course");
  }
  // Deleting a course removes the work that only exists for it —
  // its assignments, study tasks, flashcards and notes. (The
  // migration's ON DELETE SET NULL would otherwise leave them
  // orphaned with no course; saved_calculation_courses rows
  // cascade in the database, and are deleted here too so the
  // cleanup does not depend on the FK alone.)
  const childTables = ["assignments", "study_tasks", "flashcards", "notes", "saved_calculation_courses"] as const;
  for (const table of childTables) {
    const { error } = await supabase
      .from(table)
      .delete()
      .eq("user_id", userId)
      .eq("course_id", id);
    if (error) {
      if (isMissingTable(error)) return notSetUp();
      return { success: false, error: "Could not delete the course." };
    }
  }
  const { data, error } = await supabase
    .from("courses")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the course." };
  }
  if (!data || data.length === 0) return notFound("course");
  return { success: true };
}

// ----------------------------------------------------------------- assignments

const assignmentSchema = z.object({
  title: z.string().trim().min(1, "Give the assignment a title.").max(200),
  courseId: z.string().uuid().optional(),
  dueDate: dueDateSchema.optional(),
});

export interface AssignmentSummary {
  id: string;
  title: string;
  courseId: string | null;
  dueDate: string | null;
  done: boolean;
  createdAt: string;
}

export async function listAssignments(): Promise<AssignmentSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("assignments")
    .select("id, title, course_id, due_date, done, created_at")
    .order("due_date", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    title: row.title as string,
    courseId: (row.course_id as string | null) ?? null,
    dueDate: (row.due_date as string | null) ?? null,
    done: Boolean(row.done),
    createdAt: row.created_at as string,
  }));
}

async function courseBelongsToUser(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  courseId: string
): Promise<boolean> {
  const { data } = await supabase.from("courses").select("user_id").eq("id", courseId).single();
  return !!data && (data.user_id as string) === userId;
}

export async function createAssignment(input: {
  title: string;
  courseId?: string;
  dueDate?: string;
}): Promise<ActionResult> {
  const parsed = assignmentSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid assignment." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  if (parsed.data.courseId && !(await courseBelongsToUser(supabase, userId, parsed.data.courseId))) {
    return { success: false, error: "That course could not be found." };
  }
  const { data, error } = await supabase
    .from("assignments")
    .insert({
      user_id: userId,
      title: parsed.data.title,
      course_id: parsed.data.courseId ?? null,
      due_date: parsed.data.dueDate ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not create the assignment. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function setAssignmentDone(id: string, done: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("assignments")
    .update({ done })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the assignment." };
  }
  if (!data || data.length === 0) return notFound("assignment");
  return { success: true };
}

export async function deleteAssignment(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("assignments")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the assignment." };
  }
  if (!data || data.length === 0) return notFound("assignment");
  return { success: true };
}

// ----------------------------------------------------------------- study tasks

const taskSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(200),
  courseId: z.string().uuid().optional(),
  dueDate: dueDateSchema.optional(),
});

export interface StudyTaskSummary {
  id: string;
  title: string;
  courseId: string | null;
  dueDate: string | null;
  done: boolean;
  createdAt: string;
}

export async function listStudyTasks(): Promise<StudyTaskSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("study_tasks")
    .select("id, title, course_id, due_date, done, created_at")
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    title: row.title as string,
    courseId: (row.course_id as string | null) ?? null,
    dueDate: (row.due_date as string | null) ?? null,
    done: Boolean(row.done),
    createdAt: row.created_at as string,
  }));
}

export async function createStudyTask(input: {
  title: string;
  courseId?: string;
  dueDate?: string;
}): Promise<ActionResult> {
  const parsed = taskSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid task." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  if (parsed.data.courseId && !(await courseBelongsToUser(supabase, userId, parsed.data.courseId))) {
    return { success: false, error: "That course could not be found." };
  }
  const { data, error } = await supabase
    .from("study_tasks")
    .insert({
      user_id: userId,
      title: parsed.data.title,
      course_id: parsed.data.courseId ?? null,
      due_date: parsed.data.dueDate ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not create the task. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function setStudyTaskDone(id: string, done: boolean): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("study_tasks")
    .update({ done })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the task." };
  }
  if (!data || data.length === 0) return notFound("task");
  return { success: true };
}

export async function deleteStudyTask(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("study_tasks")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the task." };
  }
  if (!data || data.length === 0) return notFound("task");
  return { success: true };
}

// ------------------------------------------------------------------ flashcards

const flashcardSchema = z.object({
  front: z.string().trim().min(1, "Write the front of the card.").max(1000),
  back: z.string().trim().min(1, "Write the back of the card.").max(2000),
  courseId: z.string().uuid().optional(),
  lessonSlug: z.string().trim().optional(),
});

export interface FlashcardSummary {
  id: string;
  front: string;
  back: string;
  courseId: string | null;
  lessonSlug: string | null;
  createdAt: string;
}

export async function listFlashcards(courseId?: string): Promise<FlashcardSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  let query = supabase
    .from("flashcards")
    .select("id, front, back, course_id, lesson_slug, created_at")
    .order("created_at", { ascending: false });
  if (courseId) query = query.eq("course_id", courseId);
  const { data, error } = await query;
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    front: row.front as string,
    back: row.back as string,
    courseId: (row.course_id as string | null) ?? null,
    lessonSlug: (row.lesson_slug as string | null) ?? null,
    createdAt: row.created_at as string,
  }));
}

export async function createFlashcard(input: {
  front: string;
  back: string;
  courseId?: string;
  lessonSlug?: string;
}): Promise<ActionResult> {
  const parsed = flashcardSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid flashcard." };
  }
  if (parsed.data.lessonSlug && !getLearnTopicBySlug(parsed.data.lessonSlug)) {
    return { success: false, error: "That lesson could not be found." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  if (parsed.data.courseId && !(await courseBelongsToUser(supabase, userId, parsed.data.courseId))) {
    return { success: false, error: "That course could not be found." };
  }
  const { data, error } = await supabase
    .from("flashcards")
    .insert({
      user_id: userId,
      front: parsed.data.front,
      back: parsed.data.back,
      course_id: parsed.data.courseId ?? null,
      lesson_slug: parsed.data.lessonSlug ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not create the flashcard. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function deleteFlashcard(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("flashcards")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the flashcard." };
  }
  if (!data || data.length === 0) return notFound("flashcard");
  return { success: true };
}

// ------------------------------------------------------------- practice attempts

export async function recordPracticeAttempt(input: {
  topicSlug: string;
  questionId: string;
  selectedIndex: number;
}): Promise<ActionResult> {
  const checked = verifyPracticeAnswer(input.topicSlug, input.questionId, input.selectedIndex);
  if (!checked.ok) {
    return { success: false, error: checked.error };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("practice_attempts")
    .insert({
      user_id: userId,
      topic_slug: input.topicSlug,
      question_id: input.questionId,
      correct: checked.correct,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not record the attempt." };
  }
  return { success: true, id: data.id as string };
}

export interface PracticeAttemptSummary {
  id: string;
  topicSlug: string;
  questionId: string;
  correct: boolean;
  createdAt: string;
}

/** Newest practice attempts first — used for Recent activity in the Workspace. */
export async function listRecentPracticeAttempts(limit = 5): Promise<PracticeAttemptSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("practice_attempts")
    .select("id, topic_slug, question_id, correct, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    topicSlug: row.topic_slug as string,
    questionId: row.question_id as string,
    correct: Boolean(row.correct),
    createdAt: row.created_at as string,
  }));
}

export interface PracticeStats {
  total: number;
  correct: number;
  accuracy: number | null;
}

export async function getPracticeStats(): Promise<PracticeStats> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return { total: 0, correct: 0, accuracy: null };
  const { data, error } = await supabase.from("practice_attempts").select("correct");
  if (error || !data) return { total: 0, correct: 0, accuracy: null };
  const total = data.length;
  const correct = data.filter((row) => Boolean(row.correct)).length;
  return { total, correct, accuracy: total === 0 ? null : Math.round((correct / total) * 100) };
}

/**
 * Per-topic practice stats for the /quizzes page — the same
 * practice_attempts rows getPracticeStats() reads, plus topic_slug
 * (the column listRecentPracticeAttempts() already selects), so no
 * new query shape. Topics with no attempts are absent; the page
 * reads that as "not attempted yet".
 */
export async function getPracticeStatsByTopic(): Promise<
  Record<string, PerTopicPracticeStats>
> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return {};
  const { data, error } = await supabase
    .from("practice_attempts")
    .select("topic_slug, correct");
  if (error || !data) return {};
  return aggregatePracticeAttemptsByTopic(
    data.map((row) => ({
      topicSlug: row.topic_slug as string,
      correct: Boolean(row.correct),
    }))
  );
}

/**
 * Clears the caller's practice history only: every row in
 * practice_attempts belonging to the authenticated user.
 * lesson_progress is never touched — completed lessons are kept.
 */
export async function clearPracticeHistory(): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("practice_attempts")
    .delete()
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not clear your practice history." };
  }
  if (!data || data.length === 0) return notFound("practice history");
  return { success: true };
}
