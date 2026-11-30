"use server";

import { createClient } from "@/lib/supabase/server";
import { getCopilotMode, isCopilotModeId, type CopilotModeId } from "@/lib/ai/prompts/modes";
import { isOwner } from "./ownership";

/**
 * AI Copilot conversations — Server Actions (Stage 2).
 *
 * Same discipline as Workspace v1a/v1b: identity is verified with
 * supabase.auth.getClaims(), and Row-Level Security is the backstop,
 * never the only check. Every read/write below filters by the
 * signed-in user's id AND verifies the row's user_id against it
 * (see `isOwner`), so one user can never read, rename, or delete
 * another user's conversation — even if the id is guessed.
 *
 * The ai_conversations / ai_messages tables come from migration
 * 0004_stage2_workspace.sql. If that migration has not been applied
 * yet, every action below fails gracefully (empty list / null /
 * { success: false }) instead of throwing.
 */

async function getUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  return claimsData ? (claimsData.claims.sub as string) : null;
}

/**
 * Pure ownership check, in ./ownership.ts (a "use server" file may
 * only export async functions, so it lives there) — see that file.
 * The actions use it on every row they load, in addition to the
 * `.eq("user_id", userId)` filter on the query itself.
 */

/** True when a Supabase error means the Stage 2 tables do not exist yet. */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || /relation .* does not exist/i.test(error.message ?? "");
}

export interface ConversationSummary {
  id: string;
  title: string;
  mode: CopilotModeId;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls: unknown;
  createdAt: string;
}

export interface ConversationDetail {
  conversation: ConversationSummary;
  messages: ConversationMessage[];
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const userId = await getUserId();
  if (!userId) return [];

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ai_conversations")
    .select("id, user_id, title, mode, updated_at")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });

  if (error || !data) return [];

  return data
    .filter((row) => isOwner(userId, row.user_id))
    .map((row) => ({
      id: row.id as string,
      title: row.title as string,
      mode: isCopilotModeId(row.mode) ? (row.mode as CopilotModeId) : "tutor",
      updatedAt: row.updated_at as string,
    }));
}

export async function getConversation(id: string): Promise<ConversationDetail | null> {
  const userId = await getUserId();
  if (!userId) return null;

  const supabase = await createClient();
  const { data: conversation, error } = await supabase
    .from("ai_conversations")
    .select("id, user_id, title, mode, updated_at")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (error || !conversation || !isOwner(userId, conversation.user_id)) return null;

  const { data: messages, error: messagesError } = await supabase
    .from("ai_messages")
    .select("id, role, content, tool_calls, created_at")
    .eq("conversation_id", id)
    .order("created_at", { ascending: true });

  if (messagesError || !messages) return null;

  return {
    conversation: {
      id: conversation.id as string,
      title: conversation.title as string,
      mode: isCopilotModeId(conversation.mode) ? (conversation.mode as CopilotModeId) : "tutor",
      updatedAt: conversation.updated_at as string,
    },
    messages: messages.map((row) => ({
      id: row.id as string,
      role: row.role as "user" | "assistant",
      content: row.content as string,
      toolCalls: (row.tool_calls as unknown) ?? null,
      createdAt: row.created_at as string,
    })),
  };
}

export interface ConversationActionResult {
  success: boolean;
  error?: string;
  conversationId?: string;
}

export async function createConversation(
  mode: CopilotModeId,
  title?: string
): Promise<ConversationActionResult> {
  const userId = await getUserId();
  if (!userId) {
    return { success: false, error: "You must be signed in to start a conversation." };
  }
  if (!getCopilotMode(mode)) {
    return { success: false, error: "Unknown copilot mode." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ai_conversations")
    .insert({
      user_id: userId,
      title: title?.trim() ? title.trim().slice(0, 80) : "New conversation",
      mode,
    })
    .select("id")
    .single();

  if (error || !data) {
    if (isMissingTable(error)) {
      return {
        success: false,
        error: "AI conversations are not available yet — the database tables have not been set up.",
      };
    }
    return { success: false, error: "Could not start a conversation. Please try again." };
  }

  return { success: true, conversationId: data.id as string };
}

export async function renameConversation(id: string, title: string): Promise<ConversationActionResult> {
  const userId = await getUserId();
  if (!userId) {
    return { success: false, error: "You must be signed in to rename a conversation." };
  }
  const trimmed = title.trim();
  if (trimmed === "") {
    return { success: false, error: "Give the conversation a title." };
  }

  const supabase = await createClient();
  const { data: existing, error: loadError } = await supabase
    .from("ai_conversations")
    .select("id, user_id")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (loadError || !existing || !isOwner(userId, existing.user_id)) {
    return { success: false, error: "That conversation could not be found." };
  }

  const { error } = await supabase
    .from("ai_conversations")
    .update({ title: trimmed.slice(0, 80) })
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    return { success: false, error: "Could not rename this conversation. Please try again." };
  }
  return { success: true, conversationId: id };
}

export async function deleteConversation(id: string): Promise<ConversationActionResult> {
  const userId = await getUserId();
  if (!userId) {
    return { success: false, error: "You must be signed in to delete a conversation." };
  }

  const supabase = await createClient();
  const { data: existing, error: loadError } = await supabase
    .from("ai_conversations")
    .select("id, user_id")
    .eq("id", id)
    .eq("user_id", userId)
    .single();

  if (loadError || !existing || !isOwner(userId, existing.user_id)) {
    return { success: false, error: "That conversation could not be found." };
  }

  // Messages are deleted by the database (ON DELETE CASCADE).
  const { error } = await supabase
    .from("ai_conversations")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);

  if (error) {
    return { success: false, error: "Could not delete this conversation. Please try again." };
  }
  return { success: true, conversationId: id };
}
