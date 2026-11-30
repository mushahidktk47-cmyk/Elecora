"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getLearnTopicBySlug } from "@/content/learn/topics";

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

function isMissingTable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes("PGRST205") || message.toLowerCase().includes("could not find the table");
}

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
  const { error } = await supabase
    .from("courses")
    .update({
      name: parsed.data.name,
      code: parsed.data.code ?? null,
      semester: parsed.data.semester,
      academic_year: parsed.data.academicYear,
    })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the course." };
  }
  return { success: true };
}

export async function deleteCourse(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  // Notes, tasks, cards and assignments linked to this course keep
  // existing (course_id SET NULL in the migration) — deleting a
  // course never deletes the student's work.
  const { error } = await supabase.from("courses").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the course." };
  }
  return { success: true };
}

// ----------------------------------------------------------------- assignments

const assignmentSchema = z.object({
  title: z.string().trim().min(1, "Give the assignment a title.").max(200),
  courseId: z.string().uuid().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid due date.")
    .optional(),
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
  const { error } = await supabase
    .from("assignments")
    .update({ done })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the assignment." };
  }
  return { success: true };
}

export async function deleteAssignment(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { error } = await supabase.from("assignments").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the assignment." };
  }
  return { success: true };
}

// ----------------------------------------------------------------- study tasks

const taskSchema = z.object({
  title: z.string().trim().min(1, "Give the task a title.").max(200),
  courseId: z.string().uuid().optional(),
  dueDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid due date.")
    .optional(),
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
  const { error } = await supabase
    .from("study_tasks")
    .update({ done })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the task." };
  }
  return { success: true };
}

export async function deleteStudyTask(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { error } = await supabase.from("study_tasks").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the task." };
  }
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
  const { error } = await supabase.from("flashcards").delete().eq("id", id).eq("user_id", userId);
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the flashcard." };
  }
  return { success: true };
}

// ------------------------------------------------------------- practice attempts

export async function recordPracticeAttempt(input: {
  topicSlug: string;
  questionId: string;
  correct: boolean;
}): Promise<ActionResult> {
  if (!getLearnTopicBySlug(input.topicSlug)) {
    return { success: false, error: "That topic could not be found." };
  }
  if (input.questionId.trim() === "") {
    return { success: false, error: "That question could not be found." };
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
      correct: input.correct,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not record the attempt." };
  }
  return { success: true, id: data.id as string };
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
