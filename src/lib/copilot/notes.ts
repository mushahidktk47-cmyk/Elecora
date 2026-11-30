"use server";

import { createClient } from "@/lib/supabase/server";
import { getLearnTopicBySlug } from "@/content/learn/topics";

/**
 * Save an assistant reply as a real note (Stage 2).
 *
 * The `notes` table comes from migration 0004_stage2_workspace.sql
 * (id, user_id, title, body, lesson_slug, course_id, created_at,
 * updated_at). If that migration has not been applied yet, the
 * insert fails with Postgres 42P01 and this action returns a clear
 * error instead of throwing.
 */

export interface SaveNoteResult {
  success: boolean;
  error?: string;
  noteId?: string;
}

export async function saveResponseAsNote(
  title: string,
  body: string,
  lessonSlug?: string | null
): Promise<SaveNoteResult> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  if (!claimsData) {
    return { success: false, error: "You must be signed in to save a note." };
  }
  const userId = claimsData.claims.sub as string;

  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  if (trimmedTitle === "" || trimmedBody === "") {
    return { success: false, error: "There is nothing to save as a note." };
  }
  if (lessonSlug && !getLearnTopicBySlug(lessonSlug)) {
    return { success: false, error: "That lesson could not be found." };
  }

  const { data, error } = await supabase
    .from("notes")
    .insert({
      user_id: userId,
      title: trimmedTitle.slice(0, 120),
      body: trimmedBody,
      lesson_slug: lessonSlug ?? null,
      course_id: null,
    })
    .select("id")
    .single();

  if (error || !data) {
    if (
      error?.code === "42P01" ||
      /relation .* does not exist/i.test(error?.message ?? "")
    ) {
      return {
        success: false,
        error: "Notes are not available yet — the database tables have not been set up.",
      };
    }
    return { success: false, error: "Could not save this note. Please try again." };
  }

  return { success: true, noteId: data.id as string };
}
