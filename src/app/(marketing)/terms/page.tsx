import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, LegalSection } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service — Elecora",
  description:
    "The plain-English terms for using Elecora during its free pilot.",
};

const SUPPORT_EMAIL = "mushahidktk47@gmail.com";

/**
 * Terms of Service (P2, 29 Dec 2026). Short and plain, matching the
 * free-pilot reality: educational tool, deterministic calculations,
 * user verifies their own engineering work.
 */
export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="29 December 2026"
      intro="These are the plain-English terms for using Elecora. By creating an account or using the site, you agree to them."
    >
      <LegalSection title="What Elecora is">
        <p>
          Elecora is a free educational tool for electrical engineering
          students, run as a student project by Mushahid Ullah. During its
          pilot phase it is provided free of charge, as-is, and features
          may change, be added, or be removed.
        </p>
      </LegalSection>

      <LegalSection title="Educational use — verify your work">
        <p>
          Elecora&apos;s calculators are deterministic: results come from
          fixed formulas, shown with their working, and are tested
          automatically. Even so, Elecora is a learning aid, not a
          substitute for your own engineering judgement. Always verify
          results yourself before relying on them. Safety-critical
          electrical work must be designed and checked by a qualified
          engineer — never rely on Elecora alone for it.
        </p>
      </LegalSection>

      <LegalSection title="Your account">
        <p>
          You are responsible for your account and for keeping your
          password secret. Use a real email address you control, so
          confirmation and password reset emails can reach you. You can
          delete your account at any time from{" "}
          <Link
            href="/settings"
            className="font-medium text-primary hover:underline"
          >
            Settings
          </Link>
          ; deletion is permanent. How your data is handled is explained
          in the{" "}
          <Link
            href="/privacy"
            className="font-medium text-primary hover:underline"
          >
            Privacy Policy
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <p>When using Elecora, do not:</p>
        <ul className="list-disc flex-col gap-1 pl-5">
          <li>Attack, overload, or try to break the service or its security.</li>
          <li>Try to access another user&apos;s account or data.</li>
          <li>Use Elecora for anything illegal.</li>
          <li>Scrape or copy the site&apos;s content at scale without permission.</li>
        </ul>
        <p>
          Accounts that abuse the service may be suspended or removed.
        </p>
      </LegalSection>

      <LegalSection title="Availability">
        <p>
          Elecora is a pilot run by one student, so it may be unavailable
          at times, and it may change or stop. Keep your own copies of
          anything important. To the extent the law allows, Elecora is
          provided without warranties, and the owner is not liable for
          losses from using it — another reason to verify your own work.
        </p>
      </LegalSection>

      <LegalSection title="Changes to these terms">
        <p>
          If these terms change, the updated version will be posted on
          this page with a new date at the top. Continuing to use Elecora
          after a change means you accept the updated terms.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these terms: email{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="font-medium text-primary hover:underline"
          >
            {SUPPORT_EMAIL}
          </a>
          .
        </p>
        <p>
          An honest note: these terms are written in plain English by the
          project owner, not reviewed by a lawyer. If anything is
          unclear, ask.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
