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

  it("converts multi-line \\[...\\] blocks: delimiters on their own lines", () => {
    // Regression: the model writes display maths as \[ on its own
    // line, the formula on the next line, and \] on its own line.
    // A per-line transform never sees both delimiters at once, so
    // these showed as raw LaTeX live on 3 Dec 2026.
    const input = ["The core formula is", "\\[", "V = I \\times R", "\\]"].join("\n");
    const expected = ["The core formula is", "$$", "V = I \\times R", "$$"].join("\n");
    expect(normalizeMathDelimiters(input)).toBe(expected);
  });

  it("converts multi-line \\(...\\) blocks", () => {
    const input = ["where", "\\(", "R = \\frac{V}{I}", "\\)", "is resistance"].join("\n");
    const expected = ["where", "$", "R = \\frac{V}{I}", "$", "is resistance"].join("\n");
    expect(normalizeMathDelimiters(input)).toBe(expected);
  });

  it("converts both display blocks of the real 3 Dec 2026 answer, and leaves its inline maths alone", () => {
    // Verbatim shapes from the stored message (ai_messages, test
    // account, 2026-12-03 02:05:50 UTC). Both display blocks
    // rendered as raw LaTeX live; the inline forms already worked.
    const input = [
      "The core formula is",
      "",
      "\\[",
      "V = I \\times R",
      "\\]",
      "",
      "* **To find resistance:** \\( R = \\dfrac{V}{I} \\)",
      "",
      "\\[",
      "R = \\frac{V}{I} = \\frac{5\\ \\text{V}}{2\\ \\text{A}} = 2.5\\ \\Omega",
      "\\]",
      "",
      "> **Result:** \\(R = 2.5\\ \\Omega\\) (calculator: *Ohm's Law*)",
    ].join("\n");
    const out = normalizeMathDelimiters(input);
    expect(out).toContain("$$\nV = I \\times R\n$$");
    expect(out).toContain("$$\nR = \\frac{V}{I} = \\frac{5\\ \\text{V}}{2\\ \\text{A}} = 2.5\\ \\Omega\n$$");
    expect(out).not.toContain("\\[");
    expect(out).not.toContain("\\]");
    expect(out).toContain("$ R = \\dfrac{V}{I} $");
    expect(out).toContain("$R = 2.5\\ \\Omega$");
  });

  it("leaves a multi-line display block inside a fenced block untouched", () => {
    const fenced = ["```", "\\[", "R = 1", "\\]", "```"].join("\n");
    expect(normalizeMathDelimiters(fenced)).toBe(fenced);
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

  it("renders multi-line display maths with KaTeX", () => {
    // The exact shape the model writes live: \[ on its own line.
    // Check for the KaTeX display element, not the word "katex"
    // (the wrapper's own class names mention it for styling).
    const html = render(["The core formula is", "\\[", "V = I \\times R", "\\]"].join("\n"));
    expect(html).toContain('class="katex-display"');
    expect(html).not.toContain("\\[");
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
