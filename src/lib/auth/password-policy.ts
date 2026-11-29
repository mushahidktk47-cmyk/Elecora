/**
 * Password policy for Elecora sign-up and password reset.
 *
 * Pure functions — no React imports — so they can be used by the
 * server actions (which must enforce the policy, never trusting the
 * browser) and by the client form (strength meter, checklist).
 *
 * Why this exists: Supabase's free plan does not include leaked-
 * password protection, and its default minimum is only 8
 * characters with no complexity rule. A weak or breached password
 * is the easiest way into an account, so Elecora enforces its own
 * policy on top of Supabase.
 *
 * Rules:
 * - At least 12 characters.
 * - At least one uppercase letter, one lowercase letter, one digit
 *   and one symbol.
 * - Not a well-known weak password, and not containing "elecora"
 *   or the user's own email name (people reuse those everywhere).
 */
export const MIN_PASSWORD_LENGTH = 12;

export interface PasswordRequirement {
  id: string;
  label: string;
  met: boolean;
}

const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "password123!",
  "password1234",
  "123456",
  "12345678",
  "123456789",
  "1234567890",
  "123123",
  "111111",
  "qwerty",
  "qwerty123",
  "abc123",
  "letmein",
  "welcome",
  "admin",
  "admin123",
  "monkey",
  "dragon",
  "football",
  "sunshine",
  "master",
  "shadow",
  "superman",
  "michael",
  "elecora",
]);

export function passwordRequirements(password: string, email?: string): PasswordRequirement[] {
  const lower = password.toLowerCase();
  const emailLocal = email?.split("@")[0]?.toLowerCase() ?? "";
  return [
    {
      id: "length",
      label: `At least ${MIN_PASSWORD_LENGTH} characters`,
      met: password.length >= MIN_PASSWORD_LENGTH,
    },
    { id: "upper", label: "An uppercase letter (A–Z)", met: /[A-Z]/.test(password) },
    { id: "lower", label: "A lowercase letter (a–z)", met: /[a-z]/.test(password) },
    { id: "digit", label: "A number (0–9)", met: /[0-9]/.test(password) },
    {
      id: "symbol",
      label: "A symbol (!, @, #, …)",
      met: /[^A-Za-z0-9]/.test(password),
    },
    {
      id: "common",
      label: "Not a common or guessable password",
      met:
        !COMMON_PASSWORDS.has(lower) &&
        !lower.includes("elecora") &&
        !(emailLocal.length >= 3 && lower.includes(emailLocal)),
    },
  ];
}

export interface PasswordValidation {
  valid: boolean;
  errors: string[];
  requirements: PasswordRequirement[];
}

export function validatePassword(password: string, email?: string): PasswordValidation {
  const requirements = passwordRequirements(password, email);
  const errors = requirements.filter((r) => !r.met).map((r) => r.label);
  return { valid: errors.length === 0, errors, requirements };
}

export type PasswordStrengthLabel = "Weak" | "Fair" | "Good" | "Strong";

export function passwordStrength(password: string): {
  score: number;
  label: PasswordStrengthLabel;
} {
  if (!password) return { score: 0, label: "Weak" };
  let score = 0;
  if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (password.length >= 16) score += 1;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) =>
    re.test(password)
  ).length;
  if (classes >= 3) score += 1;
  if (classes === 4) score += 1;
  if (COMMON_PASSWORDS.has(password.toLowerCase())) score = 0;
  const clamped = Math.min(score, 4);
  const label: PasswordStrengthLabel =
    clamped <= 1 ? "Weak" : clamped === 2 ? "Fair" : clamped === 3 ? "Good" : "Strong";
  return { score: clamped, label };
}
