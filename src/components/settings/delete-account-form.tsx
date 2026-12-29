"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { deleteAccount } from "@/app/(dashboard)/settings/actions";

/**
 * Danger-zone delete-account form (P2, 29 Dec 2026). The form only
 * collects the confirmation; every check (signed-in session, email
 * match, password) is re-done on the server in
 * src/app/(dashboard)/settings/actions.ts. On success the server
 * action redirects to the homepage, so there is no success state
 * to render here — only errors come back.
 */
export function DeleteAccountForm({ accountEmail }: { accountEmail: string }) {
  const [emailConfirmation, setEmailConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [isPending, startTransition] = useTransition();

  const canSubmit =
    emailConfirmation.trim().toLowerCase() === accountEmail.toLowerCase() &&
    password.length > 0 &&
    !isPending;

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    startTransition(async () => {
      const result = await deleteAccount(emailConfirmation, password);
      // Success redirects on the server; reaching here means failure.
      if (!result.success) {
        setError(result.error ?? "Could not delete your account.");
        setPassword("");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="delete-email-confirmation">
          Type your account email to confirm
        </Label>
        <Input
          id="delete-email-confirmation"
          type="email"
          autoComplete="email"
          placeholder={accountEmail}
          value={emailConfirmation}
          onChange={(e) => setEmailConfirmation(e.target.value)}
          disabled={isPending}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="delete-password">Enter your password</Label>
        <Input
          id="delete-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={isPending}
        />
      </div>
      <Button
        type="submit"
        variant="destructive"
        disabled={!canSubmit}
        className="self-start"
      >
        {isPending ? "Deleting your account…" : "Delete my account permanently"}
      </Button>
    </form>
  );
}
