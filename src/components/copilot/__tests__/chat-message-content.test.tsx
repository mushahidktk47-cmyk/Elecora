import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ChatMessageContent,
  normalizeMathDelimiters,
} from "@/components/copilot/chat-message-content";

function render(content: string): string {
  return renderToStaticMarkup(<ChatMessageContent content={content} />);
}

describe("normalizeMathDelimiters", () => {
  it("converts \\[...\\] to $$...$$ and \\(...\\) to $...$", () => {
    expect(normalizeMathDelimiters("\\[ R = \\frac{V}{I} \\]")).toBe("$$ R = \\frac{V}{I} $$");
    expect(normalizeMathDelimiters("where \\(R\\) is resistance")).toBe("where $R$ is resistance");
  });

  it("leaves $...$ and $$...$$ untouched", () => {
    expect(normalizeMathDelimiters("$R = \\frac{V}{I}$ and $$E = mc^2$$")).toBe(
      "$R = \\frac{V}{I}$ and $$E = mc^2$$"
    );
  });

  it("leaves delimiters inside fenced code blocks and inline code untouched", () => {
    const fenced = ["```", "\\[ R = 1 \\]", "```"].join("\n");
    expect(normalizeMathDelimiters(fenced)).toBe(fenced);
    expect(normalizeMathDelimiters("see `\\[x\\]` here")).toBe("see `\\[x\\]` here");
  });
});

describe("ChatMessageContent rendering", () => {
  it("renders headings, bold, numbered steps, and bullet lists", () => {
    const html = render(
      ["## Step by step", "**Step 1:** find R.", "1. Write the formula.", "2. Put the numbers in.", "- Series: add them.", "- Parallel: reciprocals."].join("\n")
    );
    expect(html).toContain("<h2");
    expect(html).toContain("<strong");
    expect(html).toContain("Step 1:");
    expect(html).toContain("<ol");
    expect(html).toContain("<ul");
    expect(html).toContain("Write the formula.");
  });

  it("renders inline and block maths with KaTeX, in all four delimiter forms", () => {
    expect(render("Resistance $R = \\frac{V}{I}$ in ohms.")).toContain("katex");
    expect(render("$$R = \\frac{V}{I}$$")).toContain("katex");
    expect(render("\\[ R = \\frac{V}{I} \\]")).toContain("katex");
    expect(render("where \\(R\\) is resistance")).toContain("katex");
  });

  it("renders code blocks and inline code", () => {
    const html = render(["```", "R = V / I", "```", "Use `R` for resistance."].join("\n"));
    expect(html).toContain("<pre");
    expect(html).toContain("<code");
    expect(html).toContain("R = V / I");
  });

  it("renders tables", () => {
    const html = render(
      ["| Connection | Total |", "| --- | --- |", "| Series | R1 + R2 |", "| Parallel | 1 / (1/R1 + 1/R2) |"].join("\n")
    );
    expect(html).toContain("<table");
    expect(html).toContain("<th");
    expect(html).toContain("<td");
    expect(html).toContain("R1 + R2");
  });

  it("never renders raw HTML: script and img-onerror become harmless text", () => {
    const html = render(
      "Hello <script>alert(1)</script> and <img src=x onerror=alert(1)> world."
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    // The tags survive only as escaped text, never as elements.
    expect(html).toContain("&lt;img");
    expect(html).toContain("Hello");
    expect(html).toContain("world.");
  });

  it("opens genuine external links safely in a new tab", () => {
    const html = render("[Wikipedia](https://en.wikipedia.org/wiki/Capacitor)");
    expect(html).toContain('href="https://en.wikipedia.org/wiki/Capacitor"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it("keeps real Elecora route links clickable", () => {
    const html = render("[Ohm's Law](/calculators/ohms-law)");
    expect(html).toContain('href="/calculators/ohms-law"');
  });

  it("drops fabricated and unknown links to plain text (second P3 layer)", () => {
    const fabricated = render("[Ohm's Law](https://elecora.com/calculator/ohms-law)");
    expect(fabricated).not.toContain("href=");
    expect(fabricated).toContain("Ohm&#x27;s Law");
    const unknown = render("[Secret](/admin/users)");
    expect(unknown).not.toContain("href=");
    expect(unknown).toContain("Secret");
  });

  it("does not turn maths delimiters inside a code block into equations", () => {
    const html = render(["```", "\\[ R = \\frac{V}{I} \\]", "```"].join("\n"));
    // No KaTeX element is rendered. (The wrapper's own class names
    // mention katex for styling, so check for the element's exact
    // class attribute, not the word.)
    expect(html).not.toContain('class="katex"');
    expect(html).toContain("\\[ R = \\frac{V}{I} \\]");
  });
});
