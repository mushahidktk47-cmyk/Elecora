import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Container } from "@/components/marketing/container";
import { DeleteAccountForm } from "@/components/settings/delete-account-form";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Settings — Elecora",
  description: "Manage your Elecora account.",
};

/**
 * Account settings (P2, 29 Dec 2026). Signed-in only: guests are
 * redirected to login, following the same pattern as /tutor.
 * Currently holds one thing — the danger zone for permanent
 * account deletion. The deletion checks themselves live in
 * ./actions.ts and run entirely on the server.
 */
export default async function SettingsPage() {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();

  if (!claimsData) {
    redirect("/login?next=/settings");
  }

  const accountEmail =
    (claimsData.claims.email as string | undefined) ?? "";

  return (
    <section className="py-16">
      <Container className="max-w-3xl">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Settings
          </h1>
          <p className="text-muted-foreground">
            Signed in as{" "}
            <span className="font-medium text-foreground">{accountEmail}</span>
          </p>
        </div>

        <div className="mt-10 rounded-lg border border-destructive/50 p-6">
          <h2 className="text-xl font-semibold tracking-tight text-destructive">
            Danger zone — delete your account
          </h2>
          <div className="mt-3 flex flex-col gap-3 text-muted-foreground">
            <p>
              Deleting your account permanently deletes everything stored
              for it:
            </p>
            <ul className="list-disc flex-col gap-1 pl-5">
              <li>Your profile and sign-in account</li>
              <li>Saved calculations and Verified Blocks</li>
              <li>
                Collections, favourites, courses, notes, assignments, study
                tasks and flashcards
              </li>
              <li>Lesson progress and practice history</li>
              <li>
                Any AI Copilot conversations from before the feature was
                switched off on 27 December 2026
              </li>
            </ul>
            <p>
              <strong className="text-foreground">
                This cannot be undone.
              </strong>{" "}
              There is no recovery and no copy is kept. If you only want a
              break, sign out instead — your work will still be here when
              you return.
            </p>
          </div>
          <div className="mt-6">
            <DeleteAccountForm accountEmail={accountEmail} />
          </div>
        </div>
      </Container>
    </section>
  );
}
