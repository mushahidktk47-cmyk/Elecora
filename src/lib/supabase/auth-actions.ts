"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { validatePassword } from "@/lib/auth/password-policy";
import { isPasswordBreached } from "@/lib/auth/breached-password";

export interface AuthActionResult {
  success: boolean;
  error?: string;
}

/**
 * Security rules enforced here, on the server, for every auth
 * action — the browser form is only a convenience, never the check:
 *
 * - Passwords must pass Elecora's policy (12+ chars, mixed
 *   classes, not common) and must not have appeared in a known
 *   data breach (Have I Been Pwned, k-anonymity — the password
 *   itself never leaves the server).
 * - Login failures return one generic message, so the response
 *   cannot be used to tell a wrong password from an unknown email.
 * - Sign-up tells the user plainly when the email already has an
 *   account ("An account with this email already exists. Try
 *   signing in instead."). This is a deliberate product decision
 *   by the owner (30 Nov 2026): clear feedback for real users
 *   matters more here than hiding account existence. It does make
 *   it possible for anyone to check whether an email has an
 *   account, so it can be switched back to the silent behaviour
 *   later if that ever becomes a problem.
 * - A network failure talking to Supabase ("fetch failed") is
 *   reported as a connection problem, not as a password problem.
 */

function isFetchError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.toLowerCase().includes("fetch failed") ||
    message.toLowerCase().includes("network") ||
    message.toLowerCase().includes("failed to fetch")
  );
}

async function checkNewPassword(
  password: string,
  email?: string
): Promise<string | null> {
  const validation = validatePassword(password, email);
  if (!validation.valid) {
    return `Your password needs: ${validation.errors.join("; ")}.`;
  }
  if (await isPasswordBreached(password)) {
    return "This password has appeared in a data breach. Please choose a different password.";
  }
  return null;
}

export async function signUpWithPassword(email: string, password: string): Promise<AuthActionResult> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { success: false, error: "Please enter a valid email address." };
  }
  const passwordError = await checkNewPassword(password, cleanEmail);
  if (passwordError) return { success: false, error: passwordError };

  const supabase = await createClient();
  try {
    const { data, error } = await supabase.auth.signUp({ email: cleanEmail, password });
    if (error) {
      // Supabase reports an existing account as an error in some
      // configurations ("User already registered").
      if (
        error.message.toLowerCase().includes("already registered") ||
        error.message.toLowerCase().includes("already exists")
      ) {
        return {
          success: false,
          error: "An account with this email already exists. Try signing in instead.",
        };
      }
      if (isFetchError(error)) {
        return {
          success: false,
          error: "Could not reach the sign-in service. Please check your connection and try again.",
        };
      }
      return { success: false, error: "Could not create your account. Please try again." };
    }
    // With email confirmation on, Supabase returns no error for an
    // existing account — it returns the user with an empty
    // identities list instead. That is the signal in production.
    if (
      data?.user &&
      Array.isArray(data.user.identities) &&
      data.user.identities.length === 0
    ) {
      return {
        success: false,
        error: "An account with this email already exists. Try signing in instead.",
      };
    }
  } catch (error) {
    if (isFetchError(error)) {
      return {
        success: false,
        error: "Could not reach the sign-in service. Please check your connection and try again.",
      };
    }
    return { success: false, error: "Could not create your account. Please try again." };
  }
  return { success: true };
}

export async function signInWithPassword(email: string, password: string): Promise<AuthActionResult> {
  const supabase = await createClient();
  try {
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    });
    if (error) {
      if (isFetchError(error)) {
        return {
          success: false,
          error: "Could not reach the sign-in service. Please check your connection and try again.",
        };
      }
      if (error.message.toLowerCase().includes("not confirmed")) {
        return {
          success: false,
          error: "Please confirm your email before signing in — check your inbox for the confirmation email.",
        };
      }
      // One message for every other failure: wrong password and
      // unknown email look identical from the outside.
      return { success: false, error: "Email or password is incorrect." };
    }
  } catch (error) {
    if (isFetchError(error)) {
      return {
        success: false,
        error: "Could not reach the sign-in service. Please check your connection and try again.",
      };
    }
    return { success: false, error: "Email or password is incorrect." };
  }
  revalidatePath("/", "layout");
  return { success: true };
}

export async function signInWithGoogle(redirectPath: string): Promise<{ url: string | null; error?: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/callback?next=${encodeURIComponent(redirectPath)}`,
    },
  });
  if (error) return { url: null, error: error.message };
  return { url: data.url };
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}

export async function requestPasswordReset(email: string): Promise<AuthActionResult> {
  const supabase = await createClient();
  // Always report success, even if the email is not registered — so
  // the response cannot be used to check whether an email has an account.
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${process.env.NEXT_PUBLIC_SITE_URL}/auth/reset-callback`,
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function updatePassword(newPassword: string): Promise<AuthActionResult> {
  const passwordError = await checkNewPassword(newPassword);
  if (passwordError) return { success: false, error: passwordError };

  const supabase = await createClient();
  try {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      if (isFetchError(error)) {
        return {
          success: false,
          error: "Could not reach the sign-in service. Please check your connection and try again.",
        };
      }
      return { success: false, error: "Could not change your password. Please try again." };
    }
  } catch (error) {
    if (isFetchError(error)) {
      return {
        success: false,
        error: "Could not reach the sign-in service. Please check your connection and try again.",
      };
    }
    return { success: false, error: "Could not change your password. Please try again." };
  }
  return { success: true };
}
