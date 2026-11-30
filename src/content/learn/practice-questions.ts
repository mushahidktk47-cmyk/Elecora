/**
 * Practice question bank (Stage 2) — one bank for the Learn topics.
 *
 * Plain typed data, framework-free like src/content/learn/topics.ts, so
 * it can be rendered by the quiz UI and unit-tested directly.
 *
 * Accuracy rule (same as the Learn topics): every question carries a
 * `verify` block that recomputes the numeric answer from the stated
 * inputs. The test in
 * src/content/learn/__tests__/practice-questions.test.ts runs every one
 * of them, so a wrong number in a question fails the build instead of
 * reaching a student. Never edit a number in a question, option or
 * explanation without updating (and re-checking) the matching
 * `recompute` function. Every correct answer was checked by hand
 * against the formulas in src/content/learn/topics.ts.
 *
 * Note: like the Learn topics, `recompute` functions cannot cross the
 * server-to-client boundary — client components should receive
 * serializable copies (id, topicSlug, question, options, correctIndex,
 * explanation), never the raw bank entries.
 */

export interface PracticeQuestionVerify {
  /** The formula as written in the explanation, e.g. "R = V / I = 12 / 3". */
  formula: string;
  /** The numeric answer the question states. */
  expectedValue: number;
  /** Recomputes the answer from the stated inputs — must equal expectedValue. */
  recompute: () => number;
}

export interface PracticeQuestion {
  id: string;
  /** Slug of a topic in src/content/learn/topics.ts. */
  topicSlug: string;
  question: string;
  /** Exactly 4 options; correctIndex is the index of the right one. */
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  verify: PracticeQuestionVerify;
}

export const practiceQuestions: PracticeQuestion[] = [
  // ---- Ohm's Law (V = I x R, I = V / R, R = V / I) ----
  {
    id: "ohms-law-1",
    topicSlug: "ohms-law",
    question:
      "A 12 V battery drives a current of 3 A through a heater element. What is the resistance of the element?",
    options: ["2 Ω", "4 Ω", "9 Ω", "36 Ω"],
    correctIndex: 1,
    explanation:
      "Use R = V / I = 12 V / 3 A = 4 Ω. (Dividing the other way, 3 / 12, would give 0.25 — always put voltage on top when solving for resistance.)",
    verify: {
      formula: "R = V / I = 12 / 3",
      expectedValue: 4,
      recompute: () => 12 / 3,
    },
  },
  {
    id: "ohms-law-2",
    topicSlug: "ohms-law",
    question:
      "A 9 V battery is connected across a 3 Ω resistor. How much current flows through the resistor?",
    options: ["1 A", "2 A", "3 A", "27 A"],
    correctIndex: 2,
    explanation: "Use I = V / R = 9 V / 3 Ω = 3 A.",
    verify: {
      formula: "I = V / R = 9 / 3",
      expectedValue: 3,
      recompute: () => 9 / 3,
    },
  },
  {
    id: "ohms-law-3",
    topicSlug: "ohms-law",
    question:
      "A resistor carries 2 A. If its resistance is doubled while the voltage across it stays the same, what happens to the current?",
    options: ["It doubles", "It halves", "It stays the same", "It becomes zero"],
    correctIndex: 1,
    explanation:
      "From I = V / R, current is inversely proportional to resistance at fixed voltage. Doubling R halves I: the new current is 1/2 of the old one (for example, 2 A becomes 1 A).",
    verify: {
      formula: "I₂ / I₁ = R₁ / R₂ = 1 / 2",
      expectedValue: 0.5,
      recompute: () => 1 / 2,
    },
  },

  // ---- Electrical Power & Energy (P = V x I, E = P x t) ----
  {
    id: "electrical-power-energy-1",
    topicSlug: "electrical-power-energy",
    question:
      "A 100 W bulb is left on for 10 hours. How much energy does it use, in kilowatt-hours (units)?",
    options: ["0.1 kWh", "1 kWh", "10 kWh", "100 kWh"],
    correctIndex: 1,
    explanation:
      "Use E = P × t = 100 W × 10 h = 1000 Wh, then convert: 1000 Wh / 1000 = 1 kWh (1 unit).",
    verify: {
      formula: "E = P × t / 1000 = 100 × 10 / 1000",
      expectedValue: 1,
      recompute: () => (100 * 10) / 1000,
    },
  },
  {
    id: "electrical-power-energy-2",
    topicSlug: "electrical-power-energy",
    question: "A load draws 2 A from a 230 V supply. How much power does it use?",
    options: ["115 W", "230 W", "460 W", "4600 W"],
    correctIndex: 2,
    explanation: "Use P = V × I = 230 V × 2 A = 460 W.",
    verify: {
      formula: "P = V × I = 230 × 2",
      expectedValue: 460,
      recompute: () => 230 * 2,
    },
  },
  {
    id: "electrical-power-energy-3",
    topicSlug: "electrical-power-energy",
    question:
      "Which uses more energy: a 100 W bulb left on for 10 hours, or a 1 kW heater run for 1 hour?",
    options: [
      "The 100 W bulb",
      "The 1 kW heater",
      "Both use the same amount",
      "Cannot tell from this information",
    ],
    correctIndex: 2,
    explanation:
      "Both use 1 kWh. Bulb: E = 100 W × 10 h = 1000 Wh = 1 kWh. Heater: E = 1000 W × 1 h = 1000 Wh = 1 kWh. A small load running a long time can use as much energy as a big load running briefly.",
    verify: {
      formula: "E = P × t / 1000 = 100 × 10 / 1000 (and 1000 × 1 / 1000 = 1)",
      expectedValue: 1,
      recompute: () => (100 * 10) / 1000,
    },
  },

  // ---- Series vs Parallel Circuits ----
  {
    id: "series-vs-parallel-circuits-1",
    topicSlug: "series-vs-parallel-circuits",
    question: "Two 6 Ω resistors are connected in series. What is the total resistance?",
    options: ["3 Ω", "6 Ω", "12 Ω", "36 Ω"],
    correctIndex: 2,
    explanation:
      "In series, resistances add: R_total = R₁ + R₂ = 6 Ω + 6 Ω = 12 Ω.",
    verify: {
      formula: "R_total = R₁ + R₂ = 6 + 6",
      expectedValue: 12,
      recompute: () => 6 + 6,
    },
  },
  {
    id: "series-vs-parallel-circuits-2",
    topicSlug: "series-vs-parallel-circuits",
    question: "Two 6 Ω resistors are connected in parallel. What is the total resistance?",
    options: ["3 Ω", "6 Ω", "12 Ω", "36 Ω"],
    correctIndex: 0,
    explanation:
      "For two resistors in parallel, R_total = (R₁ × R₂) / (R₁ + R₂) = (6 × 6) / (6 + 6) = 36 / 12 = 3 Ω — smaller than either resistor alone.",
    verify: {
      formula: "R_total = (R₁ × R₂) / (R₁ + R₂) = (6 × 6) / (6 + 6)",
      expectedValue: 3,
      recompute: () => (6 * 6) / (6 + 6),
    },
  },
  {
    id: "series-vs-parallel-circuits-3",
    topicSlug: "series-vs-parallel-circuits",
    question:
      "A new resistor is added in parallel with the resistors already in a circuit. What happens to the total resistance?",
    options: [
      "It increases",
      "It decreases",
      "It stays the same",
      "It becomes zero",
    ],
    correctIndex: 1,
    explanation:
      "Adding a parallel branch always lowers the total resistance — the total ends up smaller than the smallest branch. For example, a 10 Ω resistor in parallel with another 10 Ω resistor gives (10 × 10) / (10 + 10) = 5 Ω, which is less than 10 Ω.",
    verify: {
      formula: "R_total = (10 × 10) / (10 + 10)",
      expectedValue: 5,
      recompute: () => (10 * 10) / (10 + 10),
    },
  },

  // ---- Resistor Colour Code ----
  {
    id: "resistor-colour-code-1",
    topicSlug: "resistor-colour-code",
    question:
      "A resistor has the bands brown, black, red, gold. What is its resistance and tolerance?",
    options: ["100 Ω ±5%", "1 kΩ ±5%", "10 kΩ ±5%", "1 kΩ ±10%"],
    correctIndex: 1,
    explanation:
      "Brown = 1, black = 0 gives the digits 10; red is the multiplier ×10² = ×100, so R = 10 × 100 = 1000 Ω = 1 kΩ. Gold means ±5% tolerance.",
    verify: {
      formula: "R = 10 × 10² = 10 × 100",
      expectedValue: 1000,
      recompute: () => 10 * 10 ** 2,
    },
  },
  {
    id: "resistor-colour-code-2",
    topicSlug: "resistor-colour-code",
    question:
      "A resistor has the bands red, violet, brown, gold. What is its resistance?",
    options: ["27 Ω", "270 Ω", "2.7 kΩ", "27 kΩ"],
    correctIndex: 1,
    explanation:
      "Red = 2, violet = 7 gives the digits 27; brown is the multiplier ×10¹ = ×10, so R = 27 × 10 = 270 Ω. (Gold only sets the ±5% tolerance.)",
    verify: {
      formula: "R = 27 × 10¹ = 27 × 10",
      expectedValue: 270,
      recompute: () => 27 * 10 ** 1,
    },
  },
  {
    id: "resistor-colour-code-3",
    topicSlug: "resistor-colour-code",
    question:
      "A 1 kΩ resistor has a gold tolerance band (±5%). Between which values could its real resistance lie?",
    options: [
      "950 Ω to 1050 Ω",
      "900 Ω to 1100 Ω",
      "995 Ω to 1005 Ω",
      "Exactly 1000 Ω",
    ],
    correctIndex: 0,
    explanation:
      "±5% of 1000 Ω is ±50 Ω. R_min = 1000 × (1 − 0.05) = 950 Ω and R_max = 1000 × (1 + 0.05) = 1050 Ω.",
    verify: {
      formula: "R_min = R × (1 − tolerance) = 1000 × (1 − 0.05)",
      expectedValue: 950,
      recompute: () => 1000 * (1 - 0.05),
    },
  },

  // ---- Capacitors (Q = C x V, τ = R x C, E = ½ x C x V²) ----
  {
    id: "capacitors-1",
    topicSlug: "capacitors",
    question:
      "A 100 µF capacitor charges through a 10 kΩ resistor. What is the time constant τ of the circuit?",
    options: ["0.01 s", "0.1 s", "1 s", "10 s"],
    correctIndex: 2,
    explanation:
      "Use τ = R × C = 10,000 Ω × 100 × 10⁻⁶ F = 1 s. (Forgetting to convert µF to farads would give an answer a million times too big.)",
    verify: {
      formula: "τ = R × C = 10,000 × 100 × 10⁻⁶",
      expectedValue: 1,
      recompute: () => 10000 * 100 * 10 ** -6,
    },
  },
  {
    id: "capacitors-2",
    topicSlug: "capacitors",
    question:
      "A 100 µF capacitor is charged to 10 V. How much charge does it store?",
    options: ["10 µC", "100 µC", "1000 µC", "10,000 µC"],
    correctIndex: 2,
    explanation:
      "Use Q = C × V = 100 µF × 10 V = 1000 µC (microcoulombs). In farads and volts that is 100 × 10⁻⁶ F × 10 V = 0.001 C.",
    verify: {
      formula: "Q = C × V = 100 × 10 (in µC)",
      expectedValue: 1000,
      recompute: () => 100 * 10,
    },
  },
  {
    id: "capacitors-3",
    topicSlug: "capacitors",
    question:
      "How much energy is stored in a 100 µF capacitor charged to 10 V?",
    options: ["0.5 mJ", "5 mJ", "50 mJ", "500 mJ"],
    correctIndex: 1,
    explanation:
      "Use E = ½ × C × V² = 0.5 × 100 × 10⁻⁶ F × (10 V)² = 0.5 × 0.0001 × 100 = 0.005 J = 5 mJ.",
    verify: {
      formula: "E = ½ × C × V² = 0.5 × 100 × 10⁻⁶ × 10²",
      expectedValue: 0.005,
      recompute: () => 0.5 * 100 * 10 ** -6 * 10 ** 2,
    },
  },

  // ---- Inductors (V = L x ΔI/Δt, E = ½ x L x I², τ = L / R) ----
  {
    id: "inductors-1",
    topicSlug: "inductors",
    question:
      "An inductor of 200 mH carries a steady current of 2 A. How much energy is stored in its magnetic field?",
    options: ["0.1 J", "0.2 J", "0.4 J", "0.8 J"],
    correctIndex: 2,
    explanation:
      "Use E = ½ × L × I² = 0.5 × 0.2 H × (2 A)² = 0.5 × 0.2 × 4 = 0.4 J. (200 mH is 0.2 H, not 200 H.)",
    verify: {
      formula: "E = ½ × L × I² = 0.5 × 0.2 × 2²",
      expectedValue: 0.4,
      recompute: () => 0.5 * 0.2 * 2 ** 2,
    },
  },
  {
    id: "inductors-2",
    topicSlug: "inductors",
    question:
      "An inductor of 0.2 H is in series with a 10 Ω resistor. What is the RL time constant τ?",
    options: ["2 ms", "20 ms", "200 ms", "2 s"],
    correctIndex: 1,
    explanation:
      "Use τ = L / R = 0.2 H / 10 Ω = 0.02 s = 20 ms. The current reaches about 63% of its final value after one time constant.",
    verify: {
      formula: "τ = L / R = 0.2 / 10",
      expectedValue: 0.02,
      recompute: () => 0.2 / 10,
    },
  },
  {
    id: "inductors-3",
    topicSlug: "inductors",
    question:
      "The current through a 0.5 H inductor rises by 2 A in 0.1 s. What voltage is induced across the inductor?",
    options: ["1 V", "5 V", "10 V", "100 V"],
    correctIndex: 2,
    explanation:
      "Use V = L × (ΔI / Δt) = 0.5 H × (2 A / 0.1 s) = 0.5 × 20 = 10 V.",
    verify: {
      formula: "V = L × (ΔI / Δt) = 0.5 × (2 / 0.1)",
      expectedValue: 10,
      recompute: () => 0.5 * (2 / 0.1),
    },
  },
];

export function getPracticeQuestionsByTopic(topicSlug: string): PracticeQuestion[] {
  return practiceQuestions.filter((question) => question.topicSlug === topicSlug);
}
