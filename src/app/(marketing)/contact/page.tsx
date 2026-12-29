import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Contact & Support — Elecora",
  description: "How to get help with Elecora, report a bug, or ask a question.",
};

const SUPPORT_EMAIL = "mushahidktk47@gmail.com";

/**
 * Contact / support page (P2, 29 Dec 2026). One email inbox,
 * best-effort replies — stated honestly, since Elecora is run by
 * one student.
 */
export default function ContactPage() {
  return (
    <LegalPage
      title="Contact & Support"
      updated="29 December 2026"
      intro="Found a bug, stuck on something, or have a suggestion? Email is the way to reach Elecora."
    >
      <LegalSection title="Email support">
        <p>
          Write to{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-primary hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>
          . Elecora is run by one student alongside his studies, so replies
          are best effort — usually within a few days, sometimes longer
          around exams.
        </p>
      </LegalSection>

      <LegalSection title="What to include">
        <p>To get help faster, include:</p>
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>The email address of your Elecora account, if you have one.</li>
          <li>What you were trying to do, and which page you were on.</li>
          <li>What happened instead — the exact error message helps most.</li>
          <li>Your device and browser, if the problem looks visual.</li>
        </ul>
        <p>
          Never send your password. Nobody from Elecora will ever ask for
          it.
        </p>
      </LegalSection>

      <LegalSection title="Common requests">
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>
            <strong className="text-foreground">Forgot your password?</strong>{" "}
            Use the{" "}
            <Link
              href="/forgot-password"
              className="font-medium text-primary hover:underline"
            >
              password reset page
            </Link>{" "}
            — it is faster than email.
          </li>
          <li>
            <strong className="text-foreground">Delete your account?</strong>{" "}
            You can do it yourself, immediately, from{" "}
            <Link
              href="/settings"
              className="font-medium text-primary hover:underline"
            >
              Settings
            </Link>
            . Deletion is permanent.
          </li>
          <li>
            <strong className="text-foreground">Privacy question?</strong>{" "}
            Read the{" "}
            <Link
              href="/privacy"
              className="font-medium text-primary hover:underline"
            >
              Privacy Policy
            </Link>{" "}
            first, then email if anything is unclear.
          </li>
          <li>
            <strong className="text-foreground">Terms question?</strong>{" "}
            See the{" "}
            <Link
              href="/terms"
              className="font-medium text-primary hover:underline"
            >
              Terms of Service
            </Link>
            .
          </li>
        </ul>
      </LegalSection>
    </LegalPage>
  );
}
