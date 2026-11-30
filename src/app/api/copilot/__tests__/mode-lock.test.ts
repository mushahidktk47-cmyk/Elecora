import { describe, expect, it } from "vitest";
import { modeMismatchMessage, resolveModeToSend } from "@/lib/copilot/mode-lock";

/**
 * P4 — Copilot mode lock: the mode is fixed when a conversation is
 * created, and the mode stored on its row is the mode used for that
 * conversation thereafter.
 *
 * The API route itself is not tested in isolation here: POST
 * needs a signed-in Supabase session, the rate limiter and a
 * Gemini key, so the route enforces the lock through
 * `modeMismatchMessage` (loaded row mode vs requested mode) and
 * these tests cover that exact check, plus the mode the UI sends
 * via `resolveModeToSend`.
 */
describe("modeMismatchMessage (route rejection)", () => {
  it("rejects a mismatched mode for an existing conversation, naming the stored mode", () => {
    expect(modeMismatchMessage("tutor", "exam-coach")).toBe(
      "This conversation is in Tutor mode. Start a new chat to use another mode."
    );
    expect(modeMismatchMessage("problem-solver", "tutor")).toBe(
      "This conversation is in Problem Solver mode. Start a new chat to use another mode."
    );
  });

  it("passes when the requested mode matches the stored mode", () => {
    expect(modeMismatchMessage("tutor", "tutor")).toBeNull();
    expect(modeMismatchMessage("exam-coach", "exam-coach")).toBeNull();
  });

  it("passes for a new conversation, which keeps free mode choice", () => {
    expect(modeMismatchMessage(undefined, "tutor")).toBeNull();
    expect(modeMismatchMessage(null, "exam-coach")).toBeNull();
  });

  it("does not lock on a stored mode it cannot recognise", () => {
    expect(modeMismatchMessage("cheat-mode", "tutor")).toBeNull();
    expect(modeMismatchMessage("", "tutor")).toBeNull();
  });
});

describe("resolveModeToSend (what the UI sends)", () => {
  it("sends the stored mode for an existing conversation, even if the picker changed", () => {
    expect(resolveModeToSend("conv-1", "tutor", "exam-coach")).toBe("tutor");
    expect(resolveModeToSend("conv-1", "study-assistant", "tutor")).toBe("study-assistant");
  });

  it("sends the picked mode for a brand-new conversation with no id yet", () => {
    expect(resolveModeToSend(null, undefined, "exam-coach")).toBe("exam-coach");
    expect(resolveModeToSend(null, undefined, "tutor")).toBe("tutor");
  });

  it("falls back to the picked mode when an existing conversation has no stored mode on hand", () => {
    expect(resolveModeToSend("conv-1", undefined, "concept-explainer")).toBe(
      "concept-explainer"
    );
  });
});
