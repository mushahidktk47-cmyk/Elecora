import Link from "next/link";
import { Container } from "@/components/marketing/container";
import { Logo } from "@/components/shared/logo";
import { isCopilotEnabled } from "@/lib/ai/feature-flag";

/**
 * Only real pages are listed (small-polish decision, 30 Dec 2026):
 * dead plain-text items (About, Documentation, FAQ, Blog) were
 * removed because they advertised incompleteness. A page joins
 * this footer when its content exists.
 */
const baseProductLinks = [
  { label: "Calculators", href: "/calculators" },
  { label: "Verified Blocks", href: "/blocks" },
  { label: "Learn", href: "/learn" },
  { label: "Quizzes", href: "/quizzes" },
];

const companyLinks = [{ label: "Contact", href: "/contact" }];
const legalLinks = [
  { label: "Privacy Policy", href: "/privacy" },
  { label: "Terms of Service", href: "/terms" },
];

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: { label: string; href: string }[];
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="flex flex-col gap-2">
        {links.map((link) => (
          <li key={link.href}>
            <Link
              href={link.href}
              className="text-sm text-muted-foreground hover:text-foreground"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Footer() {
  // The AI Tutor link exists only while the Copilot feature flag is
  // on (src/lib/ai/feature-flag.ts).
  const productLinks = isCopilotEnabled()
    ? [...baseProductLinks, { label: "AI Tutor", href: "/tutor" }]
    : baseProductLinks;

  return (
    <footer className="border-t border-border">
      <Container className="grid grid-cols-2 gap-8 py-12 md:grid-cols-5">
        <div className="col-span-2 flex flex-col gap-3 md:col-span-2">
          <Logo />
          <p className="max-w-sm text-sm leading-6 text-muted-foreground">
            Electrical engineering calculators and lessons for students —
            every numeric answer computed by a verified formula.
          </p>
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Engineering. Technology. Explained.
          </p>
        </div>

        <FooterColumn title="Product" links={productLinks} />
        <FooterColumn title="Company" links={companyLinks} />
        <FooterColumn title="Legal" links={legalLinks} />
      </Container>

      <div className="border-t border-border py-6">
        <Container>
          <p className="text-xs text-muted-foreground">
            © {new Date().getFullYear()} Elecora. Built for electrical
            engineering students and professionals.
          </p>
        </Container>
      </div>
    </footer>
  );
}
