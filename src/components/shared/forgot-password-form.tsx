"use client";

import { useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requestPasswordReset } from "@/lib/supabase/auth-actions";

export function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [sent, setSent] = useState(false);
  const [isPending, startTransition] = useTransition();

  // A reset link that failed (expired, already used, or opened in
  // a different browser than the one it was requested from) lands
  // here with ?error=link_invalid — explain it plainly instead of
  // leaving the user on a bare form, and let them request a fresh
  // link right away.
  const linkFailed = searchParams.get("error") === "link_invalid";

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    startTransition(async () => {
      const result = await requestPasswordReset(email);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSent(true);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {linkFailed ? (
        <Alert variant="destructive">
          <AlertDescription>
            That reset link didn&apos;t work. It may have expired, already
            been used, or been opened in a different browser than the one
            you requested it from. Request a new link below — and open it
            in the same browser you requested it from.
          </AlertDescription>
        </Alert>
      ) : null}
      {sent ? (
        <Alert>
          <AlertDescription>
            Check your email for the reset link. If you don&apos;t see it, check your spam folder.
          </AlertDescription>
        </Alert>
      ) : (
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          {error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <Button type="submit" disabled={isPending} className="w-full">
            {isPending ? "Please wait…" : "Send reset link"}
          </Button>
        </form>
      )}
    </div>
  );
}
