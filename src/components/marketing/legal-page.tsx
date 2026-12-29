import { Container } from "@/components/marketing/container";

/**
 * Shared shell for the plain-English legal/support pages
 * (/privacy, /terms, /contact — P2, 29 Dec 2026). Flat, readable
 * typography only: one column, strong headings, no decoration.
 * Pages pass their own sections as children.
 */
export function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string;
  updated: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section className="py-16">
      <Container className="max-w-3xl">
        <div className="flex flex-col gap-3">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            {title}
          </h1>
          <p className="text-sm text-muted-foreground">
            Last updated: {updated}
          </p>
          <p className="text-muted-foreground">{intro}</p>
        </div>
        <div className="mt-10 flex flex-col gap-10">{children}</div>
      </Container>
    </section>
  );
}

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="flex flex-col gap-3 text-muted-foreground">
        {children}
      </div>
    </div>
  );
}
