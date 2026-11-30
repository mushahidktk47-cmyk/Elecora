/**
 * Deterministic suggested follow-up questions for the AI Copilot.
 *
 * These are a small fixed map keyed by (mode, last tool used) — they
 * are NOT model-generated, so the UI can show them even when the model
 * is not connected, and they never contain invented numbers.
 *
 * `lastTool` is the name of the last tool the model called in this
 * conversation ("calculate", "open_calculator", "find_lesson"), or
 * "none" when no tool was used yet.
 */

import type { CopilotModeId } from "./modes";

export type CopilotToolName = "calculate" | "open_calculator" | "find_lesson" | "none";

const BY_MODE: Record<CopilotModeId, string[]> = {
  tutor: [
    "Can you give me a practice question on this?",
    "Can you explain that step again, more slowly?",
    "What should I learn next?",
  ],
  "problem-solver": [
    "Can you check my working for this problem?",
    "What formula should I use here?",
    "What is a common mistake with this kind of problem?",
  ],
  "concept-explainer": [
    "Can you give a real-life example of this?",
    "How is this different from what I learned before?",
    "Which lesson should I read next?",
  ],
  "exam-coach": [
    "Ask me another question on this topic.",
    "What is the most common exam mistake here?",
    "What should I revise first for my exam?",
  ],
  "study-assistant": [
    "Make me a 30-minute study plan for this topic.",
    "Summarise this lesson in five bullet points.",
    "What should I practise with the calculator?",
  ],
  "engineering-assistant": [
    "What should I check in the lab for this?",
    "Which component value should I choose?",
    "Is there a safety issue I should know about?",
  ],
};

const AFTER_CALCULATE: Record<CopilotModeId, string[]> = {
  tutor: [
    "Can you show the same calculation with different values?",
    "Why does that formula work?",
    "Give me a similar problem to try myself.",
  ],
  "problem-solver": [
    "Can you solve it again with different values?",
    "Does this answer make sense? How can I check it?",
    "What happens if I double the resistance?",
  ],
  "concept-explainer": [
    "What does this result mean in practice?",
    "Can you explain the formula behind this result?",
    "Where would I use this in a real circuit?",
  ],
  "exam-coach": [
    "Ask me a question that needs this calculation.",
    "What unit mistake do students make here?",
    "Give me a harder version of this problem.",
  ],
  "study-assistant": [
    "Add this calculation to my study plan.",
    "Which lesson explains this calculation?",
    "What should I practise next?",
  ],
  "engineering-assistant": [
    "Is this value a standard component value?",
    "What power rating should the resistor have?",
    "How would I measure this in the lab?",
  ],
};

const AFTER_FIND_LESSON: Record<CopilotModeId, string[]> = {
  tutor: [
    "Can you quiz me on this lesson?",
    "Explain the worked example in this lesson.",
    "What is the hardest part of this lesson?",
  ],
  "problem-solver": [
    "Give me a problem from this lesson to solve.",
    "Which calculator goes with this lesson?",
    "Walk me through the worked example.",
  ],
  "concept-explainer": [
    "Summarise this lesson in simple words.",
    "What is the key idea I must remember?",
    "How does this lesson connect to the next one?",
  ],
  "exam-coach": [
    "What exam questions come from this lesson?",
    "What is the classic mistake in this lesson?",
    "Ask me three quick questions on this lesson.",
  ],
  "study-assistant": [
    "How long should I spend on this lesson?",
    "What should I read after this lesson?",
    "Make a checklist for this lesson.",
  ],
  "engineering-assistant": [
    "How do I use this in a real circuit?",
    "What component would I need for this?",
    "What should I measure in the lab for this?",
  ],
};

/** Deterministic follow-ups for a mode and the last tool used. Always returns 3 questions. */
export function getSuggestedFollowUps(mode: CopilotModeId, lastTool: CopilotToolName): string[] {
  if (lastTool === "calculate") return AFTER_CALCULATE[mode];
  if (lastTool === "find_lesson") return AFTER_FIND_LESSON[mode];
  return BY_MODE[mode];
}
