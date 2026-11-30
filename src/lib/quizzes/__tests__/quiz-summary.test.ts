import { describe, it, expect } from "vitest";
import {
  getQuizTopics,
  getTotalQuestionCount,
  aggregatePracticeAttemptsByTopic,
} from "../quiz-summary";
import { learnTopics } from "@/content/learn/topics";

describe("getQuizTopics", () => {
  it("lists one quiz topic per Learn topic, in Learn order", () => {
    const topics = getQuizTopics();
    expect(topics.map((t) => t.slug)).toEqual(learnTopics.map((t) => t.slug));
    expect(topics).toHaveLength(6);
  });

  it("counts questions from the real bank: 3 per topic, 18 total", () => {
    const topics = getQuizTopics();
    for (const topic of topics) {
      expect(topic.questionCount, topic.slug).toBe(3);
    }
    expect(topics.reduce((sum, t) => sum + t.questionCount, 0)).toBe(18);
    expect(getTotalQuestionCount()).toBe(18);
  });

  it("carries the topic title, description and category for display", () => {
    const ohms = getQuizTopics().find((t) => t.slug === "ohms-law");
    expect(ohms?.title).toBe("Ohm's Law");
    expect(ohms?.category).toBe("Electrical Fundamentals");
    expect(ohms?.description).toContain("voltage, current and resistance");
  });
});

describe("aggregatePracticeAttemptsByTopic", () => {
  const sample = [
    { topicSlug: "ohms-law", correct: true },
    { topicSlug: "ohms-law", correct: true },
    { topicSlug: "ohms-law", correct: false },
    { topicSlug: "capacitors", correct: false },
    { topicSlug: "capacitors", correct: false },
    { topicSlug: "inductors", correct: true },
  ];

  it("counts attempted and correct per topic", () => {
    const byTopic = aggregatePracticeAttemptsByTopic(sample);
    expect(byTopic["ohms-law"]).toEqual({ attempted: 3, correct: 2, accuracy: 67 });
    expect(byTopic["capacitors"]).toEqual({ attempted: 2, correct: 0, accuracy: 0 });
    expect(byTopic["inductors"]).toEqual({ attempted: 1, correct: 1, accuracy: 100 });
  });

  it("omits topics with no attempts", () => {
    const byTopic = aggregatePracticeAttemptsByTopic(sample);
    expect(byTopic["resistor-colour-code"]).toBeUndefined();
    expect(byTopic["electrical-power-energy"]).toBeUndefined();
  });

  it("returns an empty record when there are no attempts", () => {
    expect(aggregatePracticeAttemptsByTopic([])).toEqual({});
  });

  it("ignores attempts for slugs with no Learn topic", () => {
    const byTopic = aggregatePracticeAttemptsByTopic([
      ...sample,
      { topicSlug: "deleted-topic", correct: true },
    ]);
    expect(byTopic["deleted-topic"]).toBeUndefined();
    expect(byTopic["ohms-law"]?.attempted).toBe(3);
  });

  it("rounds accuracy to a whole percent", () => {
    // 1 correct out of 6 = 16.67% -> 17%.
    const attempts = Array.from({ length: 6 }, (_, i) => ({
      topicSlug: "ohms-law",
      correct: i === 0,
    }));
    expect(aggregatePracticeAttemptsByTopic(attempts)["ohms-law"]).toEqual({
      attempted: 6,
      correct: 1,
      accuracy: 17,
    });
  });
});
