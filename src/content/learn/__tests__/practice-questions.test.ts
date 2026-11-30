import { describe, it, expect } from "vitest";
import { practiceQuestions, getPracticeQuestionsByTopic } from "../practice-questions";
import { learnTopics, getLearnTopicBySlug } from "../topics";

describe("practiceQuestions", () => {
  it("ships exactly 18 questions", () => {
    expect(practiceQuestions).toHaveLength(18);
  });

  it("has exactly 3 questions per Learn topic slug", () => {
    const slugs = learnTopics.map((topic) => topic.slug).sort();
    expect(slugs).toEqual([
      "capacitors",
      "electrical-power-energy",
      "inductors",
      "ohms-law",
      "resistor-colour-code",
      "series-vs-parallel-circuits",
    ]);

    for (const slug of slugs) {
      const questions = practiceQuestions.filter((q) => q.topicSlug === slug);
      expect(questions, slug).toHaveLength(3);
    }
  });

  it("every topicSlug exists in the Learn topics registry", () => {
    for (const question of practiceQuestions) {
      expect(
        getLearnTopicBySlug(question.topicSlug),
        `${question.id} links to ${question.topicSlug}`
      ).toBeDefined();
    }
  });

  it("every question id is unique", () => {
    const ids = practiceQuestions.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id.trim(), id).not.toBe("");
    }
  });

  it("every question has exactly 4 unique, non-empty options and a valid correctIndex", () => {
    for (const question of practiceQuestions) {
      expect(question.options, question.id).toHaveLength(4);
      for (const option of question.options) {
        expect(option.trim(), question.id).not.toBe("");
      }
      expect(new Set(question.options).size, question.id).toBe(4);
      expect(question.correctIndex, question.id).toBeGreaterThanOrEqual(0);
      expect(question.correctIndex, question.id).toBeLessThanOrEqual(3);
      expect(Number.isInteger(question.correctIndex), question.id).toBe(true);
      expect(question.question.trim(), question.id).not.toBe("");
      expect(question.explanation.trim(), question.id).not.toBe("");
    }
  });

  it("every stated numeric answer recomputes from its stated inputs", () => {
    for (const question of practiceQuestions) {
      const { verify } = question;
      expect(verify.formula.trim(), question.id).not.toBe("");
      expect(
        Math.abs(verify.recompute() - verify.expectedValue),
        `${question.id}: ${verify.formula} should equal ${verify.expectedValue}`
      ).toBeLessThan(1e-9);
    }
  });

  it("recomputes the numeric answers independently in the test (spot checks)", () => {
    // These recomputations are written out again here, from the
    // questions' own numbers — not copied from the data file — so a
    // wrong expectedValue in the bank fails even if its `recompute`
    // was written to match it.
    const byId = new Map(practiceQuestions.map((q) => [q.id, q]));

    // Ohm's Law: R = V / I = 12 / 3 = 4 Ω; I = V / R = 9 / 3 = 3 A.
    expect(byId.get("ohms-law-1")?.verify.expectedValue).toBe(12 / 3);
    expect(byId.get("ohms-law-2")?.verify.expectedValue).toBe(9 / 3);
    // Doubling R at fixed V halves I: ratio 1/2.
    expect(byId.get("ohms-law-3")?.verify.expectedValue).toBe(1 / 2);

    // Power & energy: 100 W x 10 h = 1000 Wh = 1 kWh; P = 230 x 2 = 460 W.
    expect(byId.get("electrical-power-energy-1")?.verify.expectedValue).toBe((100 * 10) / 1000);
    expect(byId.get("electrical-power-energy-2")?.verify.expectedValue).toBe(230 * 2);
    // 100 W x 10 h and 1 kW x 1 h both use 1 kWh.
    expect(byId.get("electrical-power-energy-3")?.verify.expectedValue).toBe((100 * 10) / 1000);
    expect((1000 * 1) / 1000).toBe((100 * 10) / 1000);

    // Series: 6 + 6 = 12 Ω; parallel: (6 x 6) / (6 + 6) = 3 Ω.
    expect(byId.get("series-vs-parallel-circuits-1")?.verify.expectedValue).toBe(6 + 6);
    expect(byId.get("series-vs-parallel-circuits-2")?.verify.expectedValue).toBe((6 * 6) / (6 + 6));
    // 10 Ω in parallel with 10 Ω gives 5 Ω, below the smallest branch.
    expect(byId.get("series-vs-parallel-circuits-3")?.verify.expectedValue).toBe((10 * 10) / (10 + 10));

    // Colour code: brown-black-red = 10 x 10^2 = 1000 Ω;
    // red-violet-brown = 27 x 10 = 270 Ω; 1 kΩ ±5% starts at 950 Ω.
    expect(byId.get("resistor-colour-code-1")?.verify.expectedValue).toBe(10 * 10 ** 2);
    expect(byId.get("resistor-colour-code-2")?.verify.expectedValue).toBe(27 * 10 ** 1);
    expect(byId.get("resistor-colour-code-3")?.verify.expectedValue).toBeCloseTo(1000 * (1 - 0.05), 9);

    // Capacitors: τ = 10,000 x 100e-6 = 1 s; Q = 100 x 10 = 1000 µC;
    // E = 0.5 x 100e-6 x 10^2 = 0.005 J.
    expect(byId.get("capacitors-1")?.verify.expectedValue).toBe(10000 * 100 * 10 ** -6);
    expect(byId.get("capacitors-2")?.verify.expectedValue).toBe(100 * 10);
    expect(byId.get("capacitors-3")?.verify.expectedValue).toBeCloseTo(
      0.5 * 100 * 10 ** -6 * 10 ** 2,
      9
    );

    // Inductors: E = 0.5 x 0.2 x 2^2 = 0.4 J; τ = 0.2 / 10 = 0.02 s;
    // V = 0.5 x (2 / 0.1) = 10 V.
    expect(byId.get("inductors-1")?.verify.expectedValue).toBeCloseTo(0.5 * 0.2 * 2 ** 2, 9);
    expect(byId.get("inductors-2")?.verify.expectedValue).toBe(0.2 / 10);
    expect(byId.get("inductors-3")?.verify.expectedValue).toBe(0.5 * (2 / 0.1));
  });

  it("the correct option states the verified numeric answer", () => {
    // For the numeric questions, the correct option must contain the
    // verified value, so the marked answer and the explanation agree.
    const numeric = [
      { id: "ohms-law-1", value: "4" },
      { id: "ohms-law-2", value: "3" },
      { id: "electrical-power-energy-1", value: "1" },
      { id: "electrical-power-energy-2", value: "460" },
      { id: "series-vs-parallel-circuits-1", value: "12" },
      { id: "series-vs-parallel-circuits-2", value: "3" },
      { id: "resistor-colour-code-1", value: "1 kΩ" },
      { id: "resistor-colour-code-2", value: "270" },
      { id: "capacitors-1", value: "1 s" },
      { id: "capacitors-2", value: "1000" },
      { id: "capacitors-3", value: "5 mJ" },
      { id: "inductors-1", value: "0.4" },
      { id: "inductors-2", value: "20 ms" },
      { id: "inductors-3", value: "10" },
    ];
    for (const { id, value } of numeric) {
      const question = practiceQuestions.find((q) => q.id === id);
      expect(question, id).toBeDefined();
      if (question) {
        expect(question.options[question.correctIndex], id).toContain(value);
      }
    }
  });
});

describe("getPracticeQuestionsByTopic", () => {
  it("returns the 3 questions for a topic", () => {
    const questions = getPracticeQuestionsByTopic("ohms-law");
    expect(questions).toHaveLength(3);
    expect(questions.map((q) => q.id).sort()).toEqual([
      "ohms-law-1",
      "ohms-law-2",
      "ohms-law-3",
    ]);
  });

  it("returns an empty list for an unknown slug", () => {
    expect(getPracticeQuestionsByTopic("does-not-exist")).toEqual([]);
  });
});
