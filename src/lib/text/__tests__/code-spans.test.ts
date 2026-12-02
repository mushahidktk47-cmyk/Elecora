import { describe, expect, it } from "vitest";
import { transformOutsideCode } from "@/lib/text/code-spans";

// The transform used by the tests marks every transformed segment,
// so the tests can see exactly what was (and was not) rewritten.
const mark = (text: string) => text.replace(/X/g, "Y");

describe("transformOutsideCode", () => {
  it("transforms plain text", () => {
    expect(transformOutsideCode("aXb", mark)).toBe("aYb");
  });

  it("leaves fenced code blocks untouched", () => {
    const input = ["before X", "```", "inside X", "```", "after X"].join("\n");
    const expected = ["before Y", "```", "inside X", "```", "after Y"].join("\n");
    expect(transformOutsideCode(input, mark)).toBe(expected);
  });

  it("leaves tilde fences untouched and resumes after the closing fence", () => {
    const input = ["~~~python", "X = 1", "~~~", "after X"].join("\n");
    const expected = ["~~~python", "X = 1", "~~~", "after Y"].join("\n");
    expect(transformOutsideCode(input, mark)).toBe(expected);
  });

  it("leaves inline code spans untouched", () => {
    expect(transformOutsideCode("run `echo X` then X", mark)).toBe("run `echo X` then Y");
  });

  it("leaves double-backtick spans untouched", () => {
    expect(transformOutsideCode("see `` `X` `` then X", mark)).toBe("see `` `X` `` then Y");
  });

  it("handles an unclosed fence by treating the rest as code", () => {
    const input = ["before X", "```", "inside X"].join("\n");
    const expected = ["before Y", "```", "inside X"].join("\n");
    expect(transformOutsideCode(input, mark)).toBe(expected);
  });

  it("returns empty input unchanged", () => {
    expect(transformOutsideCode("", mark)).toBe("");
  });
});
