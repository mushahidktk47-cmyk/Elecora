import { describe, expect, it } from "vitest";
import { COPILOT_MODES, getCopilotMode } from "@/lib/ai/prompts/modes";
import { getSuggestedFollowUps } from "@/lib/ai/prompts/suggested-follow-ups";

describe("copilot modes", () => {
  it("defines exactly six modes with distinct ids, names, and system prompts", () => {
    expect(COPILOT_MODES).toHaveLength(6);
    const ids = COPILOT_MODES.map((mode) => mode.id);
    expect(new Set(ids).size).toBe(6);
    expect(ids).toEqual([
      "tutor",
      "problem-solver",
      "concept-explainer",
      "exam-coach",
      "study-assistant",
      "engineering-assistant",
    ]);
    for (const mode of COPILOT_MODES) {
      expect(mode.name.trim()).not.toBe("");
      expect(mode.description.trim()).not.toBe("");
      expect(mode.systemPrompt.trim()).not.toBe("");
    }
    const prompts = COPILOT_MODES.map((mode) => mode.systemPrompt);
    expect(new Set(prompts).size).toBe(6);
  });

  it("every system prompt forbids inventing numbers and requires the calculate tool", () => {
    for (const mode of COPILOT_MODES) {
      expect(mode.systemPrompt).toMatch(/NEVER invent a numeric result/);
      expect(mode.systemPrompt).toMatch(/`calculate` tool/);
      expect(mode.systemPrompt).toMatch(/Cite .*calculator or lesson/);
      expect(mode.systemPrompt).toMatch(/assumption/);
    }
  });

  it("getCopilotMode returns undefined for an unknown id", () => {
    expect(getCopilotMode("cheat-mode")).toBeUndefined();
    expect(getCopilotMode("tutor")?.name).toBe("Tutor");
  });
});

describe("suggested follow-ups (deterministic, not model-generated)", () => {
  it("returns 3 questions for every mode with no tool used", () => {
    for (const mode of COPILOT_MODES) {
      const questions = getSuggestedFollowUps(mode.id, "none");
      expect(questions).toHaveLength(3);
      for (const question of questions) expect(question.trim()).not.toBe("");
    }
  });

  it("changes after a calculation, and is deterministic", () => {
    const first = getSuggestedFollowUps("tutor", "calculate");
    const second = getSuggestedFollowUps("tutor", "calculate");
    expect(first).toEqual(second);
    expect(first).not.toEqual(getSuggestedFollowUps("tutor", "none"));
  });

  it("has a distinct set after a lesson lookup", () => {
    expect(getSuggestedFollowUps("exam-coach", "find_lesson")).toHaveLength(3);
    expect(getSuggestedFollowUps("exam-coach", "find_lesson")).not.toEqual(
      getSuggestedFollowUps("exam-coach", "calculate")
    );
  });
});
