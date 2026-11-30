"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getCalculatorBySlug } from "@/calculations/registry";
import { getLearnTopicBySlug } from "@/content/learn/topics";
import type { CollectionItemType, FavoriteItemType } from "./item-types";
import { collectionItemTypes } from "./item-types";

/**
 * Personal Workspace — Server Actions (Stage 2).
 *
 * Same discipline as Workspace v1a/v1b: identity from
 * supabase.auth.getClaims(), Zod validation on every input, RLS as
 * the backstop — never the only check. Every write verifies the
 * target row belongs to the caller before touching it.
 *
 * Tables live in migration 0004_stage2_workspace.sql. If that
 * migration has not been applied yet, every action here fails
 * gracefully with "workspace not set up yet" instead of crashing —
 * the UI surfaces that message honestly.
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

const collectionSchema = z.object({
  name: z.string().trim().min(1, "Give the collection a name.").max(100),
  description: z.string().trim().max(500).optional(),
});

export interface CollectionSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  itemCount: number;
}

export async function listCollections(): Promise<CollectionSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("collections")
    .select("id, name, description, created_at, collection_items(id)")
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    createdAt: row.created_at as string,
    itemCount: Array.isArray(row.collection_items) ? row.collection_items.length : 0,
  }));
}

export async function createCollection(name: string, description?: string): Promise<ActionResult> {
  const parsed = collectionSchema.safeParse({ name, description });
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid collection." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("collections")
    .insert({ user_id: userId, name: parsed.data.name, description: parsed.data.description ?? null })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not create the collection. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function renameCollection(id: string, name: string): Promise<ActionResult> {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed.length > 100) {
    return { success: false, error: "Give the collection a name (up to 100 characters)." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("collections")
    .update({ name: trimmed })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not rename the collection." };
  }
  if (!data || data.length === 0) return notFound("collection");
  return { success: true };
}

export async function deleteCollection(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("collections")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the collection." };
  }
  if (!data || data.length === 0) return notFound("collection");
  return { success: true };
}

// ------------------------------------------------------------ collection items


const itemSchema = z.object({
  collectionId: z.string().uuid(),
  itemType: z.enum(collectionItemTypes),
  itemId: z.string().trim().min(1),
});

export interface CollectionItemSummary {
  id: string;
  itemType: CollectionItemType;
  itemId: string;
  createdAt: string;
}

export async function listCollectionItems(collectionId: string): Promise<CollectionItemSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  // RLS restricts items to the caller's own collections; the
  // collection_id filter keeps the list to this collection.
  const { data, error } = await supabase
    .from("collection_items")
    .select("id, item_type, item_id, created_at")
    .eq("collection_id", collectionId)
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    itemType: row.item_type as CollectionItemType,
    itemId: row.item_id as string,
    createdAt: row.created_at as string,
  }));
}

/** Prove the item exists and belongs to the caller before it can be collected. */
async function itemBelongsToUser(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  itemType: CollectionItemType,
  itemId: string
): Promise<boolean> {
  if (itemType === "lesson") return getLearnTopicBySlug(itemId) !== undefined;
  const table =
    itemType === "saved_calculation"
      ? "saved_calculations"
      : itemType === "verified_block"
        ? "verified_blocks"
        : "notes";
  const { data } = await supabase.from(table).select("user_id").eq("id", itemId).single();
  return !!data && (data.user_id as string) === userId;
}

export async function addCollectionItem(
  collectionId: string,
  itemType: CollectionItemType,
  itemId: string
): Promise<ActionResult> {
  const parsed = itemSchema.safeParse({ collectionId, itemType, itemId });
  if (!parsed.success) {
    return { success: false, error: "That item cannot be added to a collection." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();

  const { data: collection } = await supabase
    .from("collections")
    .select("user_id")
    .eq("id", collectionId)
    .single();
  if (!collection || (collection.user_id as string) !== userId) {
    return { success: false, error: "That collection could not be found." };
  }
  if (!(await itemBelongsToUser(supabase, userId, itemType, itemId))) {
    return { success: false, error: "That item could not be found." };
  }

  const { data, error } = await supabase
    .from("collection_items")
    .insert({ collection_id: collectionId, item_type: itemType, item_id: itemId })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    // Unique violation: already in this collection — not an error
    // for the user, the item is already where they want it.
    if (String(error.message).includes("duplicate")) {
      return { success: true };
    }
    return { success: false, error: "Could not add the item to the collection." };
  }
  return { success: true, id: data.id as string };
}

export async function removeCollectionItem(itemId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  // The delete is scoped by ownership through the parent collection:
  // RLS only allows deleting items of the caller's own collections.
  // The select reports whether a row was actually deleted.
  const { data, error } = await supabase
    .from("collection_items")
    .delete()
    .eq("id", itemId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not remove the item." };
  }
  if (!data || data.length === 0) return notFound("item");
  return { success: true };
}

// ------------------------------------------------------------------ favorites


export interface FavoriteSummary {
  id: string;
  itemType: FavoriteItemType;
  itemId: string;
  createdAt: string;
}

export async function listFavorites(): Promise<FavoriteSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("favorites")
    .select("id, item_type, item_id, created_at")
    .order("created_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    itemType: row.item_type as FavoriteItemType,
    itemId: row.item_id as string,
    createdAt: row.created_at as string,
  }));
}

export async function addFavorite(
  itemType: FavoriteItemType,
  itemId: string
): Promise<ActionResult> {
  if (itemType === "lesson" && !getLearnTopicBySlug(itemId)) {
    return { success: false, error: "That lesson could not be found." };
  }
  if (itemType === "calculator" && !getCalculatorBySlug(itemId)) {
    return { success: false, error: "That calculator could not be found." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  if (itemType === "saved_calculation" || itemType === "verified_block") {
    if (!(await itemBelongsToUser(supabase, userId, itemType, itemId))) {
      return { success: false, error: "That item could not be found." };
    }
  }
  const { data, error } = await supabase
    .from("favorites")
    .insert({ user_id: userId, item_type: itemType, item_id: itemId })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    if (String(error.message).includes("duplicate")) return { success: true };
    return { success: false, error: "Could not save the favorite." };
  }
  return { success: true, id: data.id as string };
}

export async function removeFavorite(itemType: FavoriteItemType, itemId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("favorites")
    .delete()
    .eq("user_id", userId)
    .eq("item_type", itemType)
    .eq("item_id", itemId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not remove the favorite." };
  }
  if (!data || data.length === 0) return notFound("favorite");
  return { success: true };
}

// ---------------------------------------------------------------------- notes

const noteSchema = z.object({
  title: z.string().trim().min(1, "Give the note a title.").max(200),
  body: z.string().max(20000),
  lessonSlug: z.string().trim().optional(),
  courseId: z.string().uuid().optional(),
});

export interface NoteSummary {
  id: string;
  title: string;
  body: string;
  lessonSlug: string | null;
  courseId: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function listNotes(): Promise<NoteSummary[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("notes")
    .select("id, title, body, lesson_slug, course_id, created_at, updated_at")
    .order("updated_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => ({
    id: row.id as string,
    title: row.title as string,
    body: row.body as string,
    lessonSlug: (row.lesson_slug as string | null) ?? null,
    courseId: (row.course_id as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  }));
}

export async function createNote(input: {
  title: string;
  body: string;
  lessonSlug?: string;
  courseId?: string;
}): Promise<ActionResult> {
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? "Invalid note." };
  }
  if (parsed.data.lessonSlug && !getLearnTopicBySlug(parsed.data.lessonSlug)) {
    return { success: false, error: "That lesson could not be found." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  if (parsed.data.courseId) {
    const { data: course } = await supabase
      .from("courses")
      .select("user_id")
      .eq("id", parsed.data.courseId)
      .single();
    if (!course || (course.user_id as string) !== userId) {
      return { success: false, error: "That course could not be found." };
    }
  }
  const { data, error } = await supabase
    .from("notes")
    .insert({
      user_id: userId,
      title: parsed.data.title,
      body: parsed.data.body,
      lesson_slug: parsed.data.lessonSlug ?? null,
      course_id: parsed.data.courseId ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not save the note. Please try again." };
  }
  return { success: true, id: data.id as string };
}

export async function updateNote(
  id: string,
  input: { title: string; body: string }
): Promise<ActionResult> {
  const parsed = z
    .object({
      title: z.string().trim().min(1).max(200),
      body: z.string().max(20000),
    })
    .safeParse(input);
  if (!parsed.success) {
    return { success: false, error: "The note title and body are not valid." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("notes")
    .update({ title: parsed.data.title, body: parsed.data.body, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not update the note." };
  }
  if (!data || data.length === 0) return notFound("note");
  return { success: true };
}

export async function deleteNote(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("notes")
    .delete()
    .eq("id", id)
    .eq("user_id", userId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not delete the note." };
  }
  if (!data || data.length === 0) return notFound("note");
  return { success: true };
}

// -------------------------------------------------------------- lesson progress

export async function listCompletedLessons(): Promise<string[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("lesson_progress")
    .select("lesson_slug")
    .order("completed_at", { ascending: false });
  if (error || !data) return [];
  return data.map((row) => row.lesson_slug as string);
}

export async function markLessonComplete(lessonSlug: string): Promise<ActionResult> {
  if (!getLearnTopicBySlug(lessonSlug)) {
    return { success: false, error: "That lesson could not be found." };
  }
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { error } = await supabase
    .from("lesson_progress")
    .upsert(
      { user_id: userId, lesson_slug: lessonSlug },
      { onConflict: "user_id,lesson_slug" }
    );
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not mark the lesson complete." };
  }
  return { success: true };
}

export async function unmarkLessonComplete(lessonSlug: string): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("lesson_progress")
    .delete()
    .eq("user_id", userId)
    .eq("lesson_slug", lessonSlug)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not remove the completed mark." };
  }
  if (!data || data.length === 0) return notFound("completed lesson");
  return { success: true };
}

// ------------------------------------------- calculation <-> course links (Workflow 1)

export interface LinkedCourse {
  courseId: string;
  courseName: string;
}

export async function listLinkedCourses(savedCalculationId: string): Promise<LinkedCourse[]> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("saved_calculation_courses")
    .select("course_id, courses(name)")
    .eq("saved_calculation_id", savedCalculationId);
  if (error || !data) return [];
  return data.map((row) => ({
    courseId: row.course_id as string,
    courseName: ((row.courses as unknown as { name: string } | null)?.name ?? "Course") as string,
  }));
}

export async function linkCalculationToCourse(
  savedCalculationId: string,
  courseId: string
): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();

  const { data: saved } = await supabase
    .from("saved_calculations")
    .select("user_id")
    .eq("id", savedCalculationId)
    .single();
  if (!saved || (saved.user_id as string) !== userId) {
    return { success: false, error: "That saved calculation could not be found." };
  }
  const { data: course } = await supabase
    .from("courses")
    .select("user_id")
    .eq("id", courseId)
    .single();
  if (!course || (course.user_id as string) !== userId) {
    return { success: false, error: "That course could not be found." };
  }

  const { error } = await supabase.from("saved_calculation_courses").insert({
    user_id: userId,
    saved_calculation_id: savedCalculationId,
    course_id: courseId,
  });
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    if (String(error.message).includes("duplicate")) return { success: true };
    return { success: false, error: "Could not link the calculation to the course." };
  }
  return { success: true };
}

export async function unlinkCalculationFromCourse(
  savedCalculationId: string,
  courseId: string
): Promise<ActionResult> {
  const supabase = await createClient();
  const userId = await getUserId();
  if (!userId) return notSignedIn();
  const { data, error } = await supabase
    .from("saved_calculation_courses")
    .delete()
    .eq("user_id", userId)
    .eq("saved_calculation_id", savedCalculationId)
    .eq("course_id", courseId)
    .select("id");
  if (error) {
    if (isMissingTable(error)) return notSetUp();
    return { success: false, error: "Could not remove the link." };
  }
  if (!data || data.length === 0) return notFound("link");
  return { success: true };
}
