"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/service-role";

export interface DeleteAccountResult {
  success: boolean;
  error?: string;
}

/**
 * Self-serve account deletion (P2, 29 Dec 2026).
 *
 * Security rules enforced here, on the server — the browser form is
 * only a convenience, never the check:
 *
 * - The caller must be signed in (identity verified with getClaims(),
 *   which validates the JWT signature).
 * - The typed confirmation email must match the signed-in account's
 *   email, and the password must re-verify against Supabase Auth.
 *   Together these protect against accidental clicks and against
 *   someone using an unlocked session. The password is never logged
 *   or stored.
 * - Deletion itself: the user's Verified Blocks are deleted first,
 *   children before parents, because
 *   verified_blocks.parent_block_id is ON DELETE RESTRICT and would
 *   otherwise block the cascade for chained blocks. That pre-delete
 *   runs on the user's OWN client (authenticated role has
 *   select/delete grants on verified_blocks from migration 0003 and
 *   own-row RLS policies from 0002) — deliberately NOT the
 *   service-role client, which was never granted access to
 *   verified_blocks, so the admin-client version failed with a
 *   permission error on every deletion (found in the P2 proof,
 *   29 Dec 2026). Only auth.admin.deleteUser() uses the
 *   service-role client (see src/lib/supabase/service-role.ts); it
 *   removes the auth user and every other user table cascades from
 *   auth.users (migrations 0001–0011).
 * - Any failure before deleteUser() leaves the account untouched and
 *   returns an honest error — never a fake success. Deletion is
 *   permanent; there is no undo and no soft-delete state.
 */
export async function deleteAccount(
  emailConfirmation: string,
  password: string
): Promise<DeleteAccountResult> {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } =
    await supabase.auth.getClaims();
  if (claimsError || !claimsData) {
    return { success: false, error: "You must be signed in to delete your account." };
  }

  const userId = claimsData.claims.sub as string;
  const accountEmail = (
    (claimsData.claims.email as string | undefined) ?? ""
  ).toLowerCase();

  if (!accountEmail || emailConfirmation.trim().toLowerCase() !== accountEmail) {
    return {
      success: false,
      error: "The email you typed does not match your account email.",
    };
  }

  if (!password) {
    return { success: false, error: "Please enter your password to confirm." };
  }

  // Re-verify the password against Supabase Auth. A wrong password
  // and any other failure look identical from the outside.
  const { error: passwordError } = await supabase.auth.signInWithPassword({
    email: accountEmail,
    password,
  });
  if (passwordError) {
    return { success: false, error: "Email or password is incorrect." };
  }

  const admin = createServiceRoleClient();
  if (!admin) {
    return {
      success: false,
      error:
        "Account deletion is not available right now. Please email support and we will delete your account for you.",
    };
  }

  // Delete Verified Blocks first, children before parents, so the
  // parent_block_id RESTRICT constraint cannot block the cascade.
  // Runs on the user's own client: authenticated has the grants and
  // own-row policies for this table; service_role does not.
  const { data: blocks, error: blocksError } = await supabase
    .from("verified_blocks")
    .select("id, parent_block_id")
    .eq("user_id", userId);
  if (blocksError) {
    console.error("deleteAccount: verified_blocks select failed", {
      code: blocksError.code,
      message: blocksError.message,
    });
    return {
      success: false,
      error: "Could not delete your account. Please try again or email support.",
    };
  }

  for (const blockId of orderBlocksForDeletion(blocks ?? [])) {
    const { error: deleteBlockError } = await supabase
      .from("verified_blocks")
      .delete()
      .eq("id", blockId)
      .eq("user_id", userId);
    if (deleteBlockError) {
      console.error("deleteAccount: verified_blocks delete failed", {
        code: deleteBlockError.code,
        message: deleteBlockError.message,
      });
      return {
        success: false,
        error: "Could not delete your account. Please try again or email support.",
      };
    }
  }

  const { error: deleteUserError } = await admin.auth.admin.deleteUser(userId);
  if (deleteUserError) {
    console.error("deleteAccount: auth.admin.deleteUser failed", {
      code: deleteUserError.code,
      message: deleteUserError.message,
      status: deleteUserError.status,
    });
    return {
      success: false,
      error: "Could not delete your account. Please try again or email support.",
    };
  }

  // The auth user is gone; clear the local session cookies so the
  // browser does not keep presenting a dead session.
  await supabase.auth.signOut({ scope: "local" });
  revalidatePath("/", "layout");
  redirect("/?account_deleted=1");
}

interface BlockRef {
  id: string;
  parent_block_id: string | null;
}

/**
 * Order blocks so every child comes before its parent (leaves
 * first). Blocks whose parent is not in the user's own set (should
 * not happen — chaining is same-user only) are treated as leaves.
 * A cycle cannot be produced through the app; if one somehow
 * exists, remaining blocks are appended in input order and the
 * database will reject the delete, which the caller reports
 * honestly instead of pretending success.
 */
function orderBlocksForDeletion(blocks: BlockRef[]): string[] {
  const remaining = new Map(blocks.map((block) => [block.id, block]));
  const ordered: string[] = [];

  while (remaining.size > 0) {
    const parentIds = new Set<string>();
    for (const block of remaining.values()) {
      if (block.parent_block_id && remaining.has(block.parent_block_id)) {
        parentIds.add(block.parent_block_id);
      }
    }
    const leaves = [...remaining.values()].filter(
      (block) => !parentIds.has(block.id)
    );
    if (leaves.length === 0) {
      ordered.push(...remaining.keys());
      break;
    }
    for (const leaf of leaves) {
      ordered.push(leaf.id);
      remaining.delete(leaf.id);
    }
  }

  return ordered;
}
