import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import PrivacyPage from "@/app/(marketing)/privacy/page";
import TermsPage from "@/app/(marketing)/terms/page";
import ContactPage from "@/app/(marketing)/contact/page";
import SignupPage from "@/app/(auth)/signup/page";
import { Footer } from "@/components/shared/footer";

/**
 * P2 legal/support pages and links (29 Dec 2026): the pages must
 * render their key content, the footer must link to the real
 * routes, and signup must state agreement to Terms + Privacy.
 * AuthForm is stubbed — it needs router/search-param context and
 * is not what this tests.
 */
vi.mock("@/components/shared/auth-form", () => ({
  AuthForm: () => null,
}));

describe("Privacy page", () => {
  const markup = renderToStaticMarkup(<PrivacyPage />);

  it("renders heading, date and support email", () => {
    expect(markup).toContain("Privacy Policy");
    expect(markup).toContain("29 December 2026");
    expect(markup).toContain("mushahidktk47@gmail.com");
  });

  it("names processors and the dormant Copilot data honestly", () => {
    expect(markup).toContain("Supabase");
    expect(markup).toContain("Vercel");
    expect(markup).toContain("27 December 2026");
    expect(markup).toContain("never sold");
    expect(markup).toContain('href="/settings"');
    expect(markup).toContain("not a lawyer-reviewed");
  });
});

describe("Terms page", () => {
  const markup = renderToStaticMarkup(<TermsPage />);

  it("renders heading, date and verify-your-work rule", () => {
    expect(markup).toContain("Terms of Service");
    expect(markup).toContain("29 December 2026");
    expect(markup).toContain("verify");
    expect(markup).toContain("qualified");
    expect(markup).toContain('href="/privacy"');
  });
});

describe("Contact page", () => {
  const markup = renderToStaticMarkup(<ContactPage />);

  it("renders support email and links to privacy, terms, settings", () => {
    expect(markup).toContain("Contact &amp; Support");
    expect(markup).toContain("mailto:mushahidktk47@gmail.com");
    expect(markup).toContain('href="/privacy"');
    expect(markup).toContain('href="/terms"');
    expect(markup).toContain('href="/settings"');
  });
});

describe("Footer P2 links", () => {
  const markup = renderToStaticMarkup(<Footer />);

  it("links Privacy, Terms and Contact to real routes", () => {
    expect(markup).toContain('href="/privacy"');
    expect(markup).toContain("Privacy Policy");
    expect(markup).toContain('href="/terms"');
    expect(markup).toContain("Terms of Service");
    expect(markup).toContain('href="/contact"');
    expect(markup).toContain("Contact");
  });

  it("lists no dead items for pages that do not exist", () => {
    // Small polish (30 Dec 2026): About/Documentation/FAQ/Blog were
    // removed from the footer entirely — a page joins the footer
    // only when its content exists.
    expect(markup).not.toContain("About");
    expect(markup).not.toContain("Documentation");
    expect(markup).not.toContain("FAQ");
    expect(markup).not.toContain("Blog");
    expect(markup).not.toContain('href="/about"');
  });
});

describe("Signup agreement line", () => {
  it("states agreement to Terms and Privacy with links", () => {
    const markup = renderToStaticMarkup(<SignupPage />);
    expect(markup).toContain("By creating an account you agree");
    expect(markup).toContain('href="/terms"');
    expect(markup).toContain('href="/privacy"');
  });
});
