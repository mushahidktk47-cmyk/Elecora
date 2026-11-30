/**
 * Pure ownership check for user-owned rows (AI conversations, notes).
 *
 * Kept in its own module — NOT in a "use server" file, because those
 * may only export async functions. The conversation actions import
 * it and use it on every row they load, in addition to the
 * `.eq("user_id", userId)` filter on the query itself and RLS.
 *
 * A row belongs to the caller only when the ids match exactly.
 */
export function isOwner(userId: string | null, ownerUserId: unknown): boolean {
  return typeof userId === "string" && userId !== "" && userId === ownerUserId;
}
