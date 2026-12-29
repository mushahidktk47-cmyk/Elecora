import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy — Elecora",
  description:
    "What data Elecora stores, why, who processes it, and how to delete your account.",
};

const SUPPORT_EMAIL = "mushahidktk47@gmail.com";

/**
 * Privacy Policy (P2, 29 Dec 2026). Plain English, written to match
 * what the code actually stores — if the data model changes, this
 * page must change in the same commit. The AI Copilot has been
 * disabled since 27 Dec 2026, so no new Copilot data is created;
 * conversations from before that date are dormant until the user
 * deletes their account.
 */
export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="29 December 2026"
      intro="This page explains, in plain English, what data Elecora stores, why it is stored, who processes it, and how you can delete it."
    >
      <LegalSection title="Who runs Elecora">
        <p>
          Elecora is a student project run by Mushahid Ullah, an electrical
          engineering student at Sukkur IBA University, Pakistan. It is free
          to use during its pilot phase. For any privacy question, email{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-primary hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection title="What data is collected">
        <p>When you create an account and use Elecora, the following is stored:</p>
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>Your email address and name, used to sign you in.</li>
          <li>
            Content you create: saved calculations, Verified Blocks,
            collections, favourites, courses, notes, assignments, study
            tasks, flashcards, lesson progress and practice attempts.
          </li>
          <li>
            AI Copilot conversations from before 27 December 2026, if you
            used that feature while it was available. The Copilot is now
            switched off, so no new conversations are created. Old
            conversations stay stored, unused, until you delete your
            account.
          </li>
          <li>
            Basic technical logs kept by our hosting and database providers
            (for example, request times and error reports), used to keep
            the service running and secure.
          </li>
        </ul>
        <p>
          Elecora does not use advertising trackers and does not set
          tracking cookies. The only cookies are the ones needed to keep
          you signed in.
        </p>
      </LegalSection>

      <LegalSection title="Why it is collected">
        <p>
          Your data is used only to provide your account and your saved
          work — signing you in, showing your calculations and notes back
          to you, and sending account emails such as confirmation and
          password reset messages. Nothing else. There are no ads, and
          your data is never sold.
        </p>
      </LegalSection>

      <LegalSection title="Who processes your data">
        <p>
          Elecora runs on a small number of service providers, who process
          data only to provide their service:
        </p>
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>
            <strong className="text-foreground">Supabase</strong> — database
            and account sign-in (hosted in Singapore).
          </li>
          <li>
            <strong className="text-foreground">Vercel</strong> — website
            hosting.
          </li>
          <li>
            <strong className="text-foreground">Gmail</strong> — sending
            account emails such as confirmation and password reset
            messages.
          </li>
        </ul>
        <p>
          Elecora previously had an AI Copilot feature. It is switched off,
          and nothing you do on Elecora is sent to any AI provider. If AI
          features ever return, this policy will be updated first to name
          the provider and explain exactly what is sent.
        </p>
      </LegalSection>

      <LegalSection title="How long data is kept">
        <p>
          Your data is kept while your account exists. When you delete your
          account, your profile and everything you created — saved
          calculations, Verified Blocks, notes, courses, flashcards,
          progress, and any old Copilot conversations — is permanently
          deleted. The only things that may remain are technical logs held
          by the providers above, which are outside Elecora&apos;s control
          and expire under their own policies.
        </p>
      </LegalSection>

      <LegalSection title="Your rights and choices">
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>
            <strong className="text-foreground">Delete your account</strong>{" "}
            yourself at any time from{" "}
            <Link
              href="/settings"
              className="font-medium text-primary hover:underline"
            >
              Settings
            </Link>
            . Deletion is permanent and cannot be undone.
          </li>
          <li>
            <strong className="text-foreground">See or correct your data</strong>{" "}
            — email{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-medium text-primary hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>{" "}
            from your account email address and ask. Most of your data is
            already visible to you inside Elecora.
          </li>
          <li>
            <strong className="text-foreground">Ask a question</strong> —
            the same email works for any privacy concern.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          Elecora is made for university students and engineers. It is not
          directed at children under 13, and accounts should not be
          created for them.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          If this policy changes, the updated version will be posted on
          this page with a new date at the top. Continuing to use Elecora
          after a change means you accept the updated policy.
        </p>
      </LegalSection>

      <LegalSection title="An honest note">
        <p>
          This policy is written in plain English by the project owner. It
          is an honest description of how Elecora handles data, but it is
          not a lawyer-reviewed legal document. If anything here is
          unclear, email{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-primary hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>{" "}
          and ask.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
