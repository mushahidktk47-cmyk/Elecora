import { describe, expect, it } from "vitest";
import { transformOutsideCode, transformOutsideCodeSegments } from "@/lib/text/code-spans";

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

describe("transformOutsideCodeSegments", () => {
  // The transform sees whole runs of non-code lines at once, so a
  // pattern spanning lines is rewritten as one unit.
  const joinLines = (text: string) => text.replace(/X\nY/g, "Z");

  it("applies the transform to a multi-line run as one unit", () => {
    expect(transformOutsideCodeSegments("aX\nYb", joinLines)).toBe("aZb");
    expect(transformOutsideCodeSegments("X\nY", joinLines)).toBe("Z");
  });

  it("leaves fenced code blocks untouched and resumes after the closing fence", () => {
    const input = ["before X", "```", "X", "Y", "```", "after X", "Y"].join("\n");
    const expected = ["before X", "```", "X", "Y", "```", "after Z"].join("\n");
    expect(transformOutsideCodeSegments(input, joinLines)).toBe(expected);
  });

  it("leaves inline code spans untouched while transforming the surrounding lines", () => {
    expect(transformOutsideCodeSegments("run `code` then X\nY", joinLines)).toBe(
      "run `code` then Z"
    );
  });

  it("returns empty input unchanged", () => {
    expect(transformOutsideCodeSegments("", joinLines)).toBe("");
  });
});
