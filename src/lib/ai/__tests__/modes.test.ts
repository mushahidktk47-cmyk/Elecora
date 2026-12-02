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

  it("every system prompt carries the accuracy rules verbatim (P2 must not change them)", () => {
    for (const mode of COPILOT_MODES) {
      expect(mode.systemPrompt).toContain(
        "Only a number that came back from the `calculate` tool is a verified result."
      );
      expect(mode.systemPrompt).toContain(
        "Never present an estimate, a guess, or a rounded approximation as a verified or exact result."
      );
      expect(mode.systemPrompt).toContain("Accuracy rules (follow these in every reply):");
    }
  });

  it("every system prompt carries the shared answer-style rules (P2)", () => {
    for (const mode of COPILOT_MODES) {
      expect(mode.systemPrompt).toContain("Answer style (how to write, not what to say):");
      expect(mode.systemPrompt).toMatch(/plain, student-friendly English/);
      expect(mode.systemPrompt).toMatch(/Show the formula first, then put the numbers in/);
      expect(mode.systemPrompt).toMatch(/Explain every symbol and unit/);
      expect(mode.systemPrompt).toMatch(/Skip unnecessary introductory paragraphs/);
      expect(mode.systemPrompt).toMatch(/Start with the answer when the question is straightforward/);
      expect(mode.systemPrompt).toMatch(/Use a table only when it genuinely makes something clearer/);
      expect(mode.systemPrompt).toMatch(/never trade correctness for brevity/);
    }
  });

  it("every system prompt forbids inventing URLs and requires tool-returned links only (P3)", () => {
    for (const mode of COPILOT_MODES) {
      expect(mode.systemPrompt).toContain("Links (never invent one):");
      expect(mode.systemPrompt).toMatch(/Never write a URL yourself/);
      expect(mode.systemPrompt).toMatch(/Only use a link exactly as a tool returned it/);
      expect(mode.systemPrompt).toMatch(/Never write a link to elecora\.com/);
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
