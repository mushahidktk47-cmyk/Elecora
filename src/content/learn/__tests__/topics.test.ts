import { describe, it, expect } from "vitest";
import { learnTopics, getLearnTopicBySlug } from "../topics";
import { getCalculatorBySlug } from "@/calculations/registry";

describe("learnTopics", () => {
  it("ships exactly the six Stage 1 topics", () => {
    expect(learnTopics.map((topic) => topic.slug).sort()).toEqual([
      "capacitors",
      "electrical-power-energy",
      "inductors",
      "ohms-law",
      "resistor-colour-code",
      "series-vs-parallel-circuits",
    ]);
  });

  it("every topic is complete: explanation, formulas, worked example, mistakes, applications", () => {
    for (const topic of learnTopics) {
      expect(topic.title.trim(), topic.slug).not.toBe("");
      expect(topic.description.trim(), topic.slug).not.toBe("");
      expect(topic.category.trim(), topic.slug).not.toBe("");
      expect(topic.explanation.length, topic.slug).toBeGreaterThan(0);
      for (const paragraph of topic.explanation) {
        expect(paragraph.trim(), topic.slug).not.toBe("");
      }
      expect(topic.formulas.length, topic.slug).toBeGreaterThan(0);
      for (const formula of topic.formulas) {
        expect(formula.expression.trim(), topic.slug).not.toBe("");
        expect(formula.symbols.length, topic.slug).toBeGreaterThan(0);
      }
      expect(topic.workedExample.problem.trim(), topic.slug).not.toBe("");
      expect(topic.workedExample.steps.length, topic.slug).toBeGreaterThan(0);
      expect(topic.workedExample.result.trim(), topic.slug).not.toBe("");
      expect(topic.commonMistakes.length, topic.slug).toBeGreaterThan(0);
      expect(topic.applications.length, topic.slug).toBeGreaterThan(0);
    }
  });

  it("every worked example's stated result recomputes from its stated inputs", () => {
    for (const topic of learnTopics) {
      const { verify } = topic.workedExample;
      expect(
        Math.abs(verify.recompute() - verify.expectedValue),
        `${topic.slug}: ${verify.formula} should equal ${verify.expectedValue}`
      ).toBeLessThan(1e-9);
    }
  });

  it("every related calculator is a real calculator in the registry", () => {
    for (const topic of learnTopics) {
      expect(topic.relatedCalculators.length, topic.slug).toBeGreaterThan(0);
      for (const slug of topic.relatedCalculators) {
        expect(getCalculatorBySlug(slug), `${topic.slug} links to ${slug}`).toBeDefined();
      }
    }
  });

  it("returns undefined for an unknown slug", () => {
    expect(getLearnTopicBySlug("does-not-exist")).toBeUndefined();
  });
});
