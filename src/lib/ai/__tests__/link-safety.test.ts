import { describe, expect, it } from "vitest";
import {
  classifyLink,
  isAllowedInternalPath,
  sanitizeMessageLinks,
} from "@/lib/ai/link-safety";
import { deriveCalculationStatus } from "@/lib/ai/verified-calculations";

describe("isAllowedInternalPath (real App Router routes)", () => {
  it("allows every static page route", () => {
    for (const path of [
      "/",
      "/dashboard",
      "/calculators",
      "/learn",
      "/quizzes",
      "/saved",
      "/blocks",
      "/student",
      "/workspace",
      "/tutor",
      "/login",
      "/signup",
      "/forgot-password",
      "/reset-password",
    ]) {
      expect(isAllowedInternalPath(path)).toBe(true);
    }
  });

  it("allows real calculator and lesson slugs, and practice pages", () => {
    expect(isAllowedInternalPath("/calculators/ohms-law")).toBe(true);
    expect(isAllowedInternalPath("/calculators/resistor-color-code")).toBe(true);
    expect(isAllowedInternalPath("/learn/capacitors")).toBe(true);
    expect(isAllowedInternalPath("/learn/ohms-law/practice")).toBe(true);
  });

  it("allows saved/block ids (opaque segments — the page 404s for unknown ones)", () => {
    expect(isAllowedInternalPath("/saved/17380456-e315-4746-a13b-33bcdee51054")).toBe(true);
    expect(isAllowedInternalPath("/blocks/abc123")).toBe(true);
  });

  it("rejects unknown routes and slugs", () => {
    expect(isAllowedInternalPath("/calculators/nope")).toBe(false);
    expect(isAllowedInternalPath("/calculator/ohms-law")).toBe(false);
    expect(isAllowedInternalPath("/learn/nope")).toBe(false);
    expect(isAllowedInternalPath("/quizzes/ohms-law")).toBe(false);
    expect(isAllowedInternalPath("/api/copilot")).toBe(false);
    expect(isAllowedInternalPath("/auth/callback")).toBe(false);
    expect(isAllowedInternalPath("/admin")).toBe(false);
    expect(isAllowedInternalPath("")).toBe(false);
  });

  it("ignores query strings, fragments, and a trailing slash", () => {
    expect(isAllowedInternalPath("/calculators/ohms-law?x=1")).toBe(true);
    expect(isAllowedInternalPath("/learn/capacitors#top")).toBe(true);
    expect(isAllowedInternalPath("/calculators/ohms-law/")).toBe(true);
  });
});

describe("classifyLink", () => {
  it("classifies allowed internal, dropped internal, own-domain, external, unsafe", () => {
    expect(classifyLink("/calculators/ohms-law")).toBe("allowed-internal");
    expect(classifyLink("/calculator/ohms-law")).toBe("dropped-internal");
    expect(classifyLink("https://elecora.com/calculator/ohms-law")).toBe("own-domain");
    expect(classifyLink("https://elecora.vercel.app/tutor")).toBe("own-domain");
    expect(classifyLink("https://en.wikipedia.org/wiki/Ohm%27s_law")).toBe("external");
    expect(classifyLink("javascript:alert(1)")).toBe("unsafe");
    expect(classifyLink("data:text/html,<script>alert(1)</script>")).toBe("unsafe");
    expect(classifyLink("calculators/ohms-law")).toBe("dropped-internal");
    expect(classifyLink("#top")).toBe("allowed-internal");
  });
});

describe("sanitizeMessageLinks", () => {
  it("passes real routes and genuine external links through unchanged", () => {
    const text =
      "Try the [Ohm's Law calculator](/calculators/ohms-law) and read the [Capacitors lesson](/learn/capacitors). More on [Wikipedia](https://en.wikipedia.org/wiki/Capacitor).";
    expect(sanitizeMessageLinks(text)).toBe(text);
  });

  it("drops the fabricated elecora.com link to its text (the 1 Dec 2026 case)", () => {
    const text =
      "Try the [Ohm's Law calculator](https://elecora.com/calculator/ohms-law) to check the numbers.";
    expect(sanitizeMessageLinks(text)).toBe(
      "Try the Ohm's Law calculator to check the numbers."
    );
  });

  it("drops unknown internal routes to their text", () => {
    expect(
      sanitizeMessageLinks("See the [secret page](/admin/users) for details.")
    ).toBe("See the secret page for details.");
  });

  it("removes bare fabricated URLs and leaves bare external URLs alone", () => {
    expect(
      sanitizeMessageLinks("The calculator is at https://elecora.com/calculator/ohms-law — try it.")
    ).toBe("The calculator is at  — try it.");
    expect(
      sanitizeMessageLinks("Read https://en.wikipedia.org/wiki/Capacitor for background.")
    ).toBe("Read https://en.wikipedia.org/wiki/Capacitor for background.");
  });

  it("drops unsafe schemes", () => {
    expect(sanitizeMessageLinks("[click](javascript:alert(1))")).toBe("click");
  });

  it("leaves a message with no links unchanged", () => {
    const text = "Resistance is 4 Ω. The formula is R = V / I.";
    expect(sanitizeMessageLinks(text)).toBe(text);
  });

  it("never touches URLs inside fenced code blocks or inline code", () => {
    const text = [
      "Here is an example:",
      "```",
      "[bad](https://elecora.com/calculator/ohms-law)",
      "```",
      "And `https://elecora.com/calculator/ohms-law` inline.",
      "But this [bad](https://elecora.com/calculator/ohms-law) is dropped.",
    ].join("\n");
    const expected = [
      "Here is an example:",
      "```",
      "[bad](https://elecora.com/calculator/ohms-law)",
      "```",
      "And `https://elecora.com/calculator/ohms-law` inline.",
      "But this bad is dropped.",
    ].join("\n");
    expect(sanitizeMessageLinks(text)).toBe(expected);
  });

  it("never blanks a reply: a message of only a bad link keeps its text", () => {
    expect(sanitizeMessageLinks("[Ohm's Law](https://elecora.com/calculator/ohms-law)")).toBe(
      "Ohm's Law"
    );
    expect(sanitizeMessageLinks("https://elecora.com/calculator/ohms-law")).toBe(
      "https://elecora.com/calculator/ohms-law"
    );
  });

  it("badge derivation still works after sanitizing: badges come from tool calls, never text", () => {
    const toolCalls = [
      {
        name: "calculate",
        args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } },
        ok: true,
        result: {
          calculator: "Ohm's Law",
          slug: "ohms-law",
          inputs: { voltage: 12, current: 3 },
          result: { value: 4, unit: "Ω", formulaUsed: "R = V / I" },
        },
      },
    ];
    const text = "The resistance is 4 Ω — see [here](https://elecora.com/calculator/ohms-law).";
    const sanitized = sanitizeMessageLinks(text);
    expect(sanitized).toBe("The resistance is 4 Ω — see here.");
    // The sanitizer never touches toolCalls, so the badge survives.
    const status = deriveCalculationStatus(toolCalls);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0].value).toBe(4);
    expect(status.verified[0].unit).toBe("Ω");
    expect(status.failed).toHaveLength(0);
  });
});
