"use client";

import { useSearchParams } from "next/navigation";
import { Container } from "@/components/marketing/container";
import { Alert, AlertDescription } from "@/components/ui/alert";

/**
 * Confirmation banner shown on the homepage after self-serve
 * account deletion redirects to /?account_deleted=1 (P2,
 * 29 Dec 2026). Renders nothing for normal visits. Must be
 * wrapped in <Suspense> by the caller because it reads search
 * params on the client.
 */
export function AccountDeletedBanner() {
  const searchParams = useSearchParams();
  if (searchParams.get("account_deleted") !== "1") {
    return null;
  }
  return (
    <Container className="pt-8">
      <Alert variant="success">
        <AlertDescription>
          Your account and all of its data have been permanently deleted.
          Thank you for using Elecora — you are welcome back any time.
        </AlertDescription>
      </Alert>
    </Container>
  );
}
