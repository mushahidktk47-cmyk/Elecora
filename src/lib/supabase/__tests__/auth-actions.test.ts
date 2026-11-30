import { describe, expect, it, vi, beforeEach } from "vitest";
import { signUpWithPassword } from "@/lib/supabase/auth-actions";

const mockSignUp = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: () => ({
    auth: { signUp: mockSignUp },
  }),
}));

// The breach check calls the network in production; never do that
// in a unit test. Password policy itself is real and tested.
vi.mock("@/lib/auth/breached-password", () => ({
  isPasswordBreached: () => Promise.resolve(false),
}));

const EMAIL = "student@example.com";
const PASSWORD = "Str0ng!Passw0rd";

/**
 * Signing up with an email that already has an account must say
 * so plainly ("An account with this email already exists. Try
 * signing in instead.") instead of pretending a confirmation
 * email was sent. Supabase signals this two ways, and both are
 * covered: an "already registered" error, and — the production
 * case with email confirmation on — a successful response whose
 * user has an empty identities list.
 */
describe("signUpWithPassword — already-registered email", () => {
  beforeEach(() => {
    mockSignUp.mockReset();
  });

  it("a brand-new email still succeeds", async () => {
    mockSignUp.mockResolvedValue({
      data: { user: { identities: [{ provider: "email" }] } },
      error: null,
    });
    const result = await signUpWithPassword(EMAIL, PASSWORD);
    expect(result).toEqual({ success: true });
  });

  it("an existing email (empty identities) gets the already-exists message", async () => {
    mockSignUp.mockResolvedValue({
      data: { user: { identities: [] } },
      error: null,
    });
    const result = await signUpWithPassword(EMAIL, PASSWORD);
    expect(result.success).toBe(false);
    expect(result.error).toContain("already exists");
    expect(result.error).toContain("signing in");
  });

  it("an 'already registered' error gets the already-exists message", async () => {
    mockSignUp.mockResolvedValue({
      data: { user: null },
      error: { message: "User already registered" },
    });
    const result = await signUpWithPassword(EMAIL, PASSWORD);
    expect(result.success).toBe(false);
    expect(result.error).toContain("already exists");
  });

  it("a network failure is still reported as a connection problem", async () => {
    // A real Error, as Supabase returns — the check reads
    // error.message, and a plain object would stringify instead.
    mockSignUp.mockResolvedValue({
      data: { user: null },
      error: new Error("fetch failed"),
    });
    const result = await signUpWithPassword(EMAIL, PASSWORD);
    expect(result.success).toBe(false);
    expect(result.error).toContain("Could not reach the sign-in service");
  });
});
