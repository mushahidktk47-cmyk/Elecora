"use client";

import { passwordRequirements, passwordStrength } from "@/lib/auth/password-policy";

/**
 * Password strength meter + requirements checklist, shown while
 * the user types a new password (sign-up and password reset).
 * Display only — the real check happens on the server in
 * auth-actions.ts, which never trusts what the browser sends.
 */
export function PasswordStrength({
  password,
  email,
}: {
  password: string;
  email?: string;
}) {
  const { score, label } = passwordStrength(password);
  const requirements = passwordRequirements(password, email);

  if (!password) return null;

  const barColor =
    score <= 1
      ? "bg-destructive"
      : score === 2
        ? "bg-amber-500"
        : score === 3
          ? "bg-lime-500"
          : "bg-emerald-500";

  return (
    <div className="flex flex-col gap-2" aria-live="polite">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Password strength</span>
        <span className="font-medium">{label}</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuenow={score}
        aria-valuemin={0}
        aria-valuemax={4}
        aria-label={`Password strength: ${label}`}
      >
        <div
          className={`h-full rounded-full transition-all ${barColor}`}
          style={{ width: `${(score / 4) * 100}%` }}
        />
      </div>
      <ul className="flex flex-col gap-1 text-xs">
        {requirements.map((req) => (
          <li
            key={req.id}
            className={req.met ? "text-emerald-600" : "text-muted-foreground"}
          >
            {req.met ? "✓" : "○"} {req.label}
          </li>
        ))}
      </ul>
    </div>
  );
}
