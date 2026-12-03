import { describe, expect, it } from "vitest";
import { questionAtSendTime } from "@/lib/copilot/composer";

describe("questionAtSendTime (P4)", () => {
  it("sends the live box text, not the state snapshot", () => {
    // State lags the box by one keystroke: the student typed "Two"
    // but state still holds "Tw". The sent question must be "Two".
    expect(questionAtSendTime("Two", "Tw")).toBe("Two");
  });

  it("falls back to state when the textarea is not mounted", () => {
    expect(questionAtSendTime(undefined, "Two 6 Ω resistors")).toBe("Two 6 Ω resistors");
  });

  it("trims the question, and an empty box sends nothing", () => {
    expect(questionAtSendTime("  Two 6 Ω resistors  ", "")).toBe("Two 6 Ω resistors");
    expect(questionAtSendTime("   ", "")).toBe("");
  });

  it("never silently trims meaningful characters — only surrounding whitespace", () => {
    expect(questionAtSendTime("Two 6 Ω resistors", "")).toBe("Two 6 Ω resistors");
    expect(questionAtSendTime("  R = V / I  ", "")).toBe("R = V / I");
  });
});
