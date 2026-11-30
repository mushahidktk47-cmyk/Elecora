/**
 * Knowledge Base content (Stage 1) — the Learn topics.
 *
 * Plain typed data, framework-free like the calculator registry, so
 * it can be rendered by the /learn pages and unit-tested directly.
 *
 * Accuracy rule: every worked example carries a `verify` block that
 * recomputes the stated result from the stated inputs. The test in
 * src/content/learn/__tests__/topics.test.ts runs every one of them,
 * so a wrong number in an article fails the build instead of reaching
 * a student. Never edit a number in the text without updating (and
 * re-checking) the matching `recompute` function.
 *
 * Related calculators must be real slugs from
 * src/calculations/registry.ts — also enforced by test.
 */

export interface LearnFormula {
  expression: string;
  symbols: { symbol: string; meaning: string }[];
}

export interface WorkedExample {
  title: string;
  problem: string;
  given: string[];
  steps: string[];
  result: string;
  verify: {
    /** The formula as written in the article, e.g. "R = V / I = 12 / 3". */
    formula: string;
    /** The numeric result the article states. */
    expectedValue: number;
    /** Recomputes the result from the stated inputs — must equal expectedValue. */
    recompute: () => number;
  };
}

export interface LearnTopic {
  slug: string;
  title: string;
  description: string;
  category: string;
  explanation: string[];
  formulas: LearnFormula[];
  workedExample: WorkedExample;
  commonMistakes: string[];
  applications: string[];
  /** Slugs from the real calculator registry — never an invented name. */
  relatedCalculators: string[];
}

export const learnTopics: LearnTopic[] = [
  {
    slug: "ohms-law",
    title: "Ohm's Law",
    description:
      "The relationship between voltage, current and resistance — the single most-used equation in electrical engineering.",
    category: "Electrical Fundamentals",
    explanation: [
      "Ohm's Law says that the voltage across a resistor is directly proportional to the current through it. Double the current, and the voltage across the resistor doubles too — as long as the resistance stays the same.",
      "Resistance is the property that opposes the flow of current. A resistor turns electrical energy into heat, and the amount of voltage it 'drops' depends on how much current you push through it.",
      "The law only holds for ohmic materials — ordinary resistors, at a roughly constant temperature. It does not describe diodes, transistors, or a filament lamp whose resistance changes as it heats up.",
    ],
    formulas: [
      {
        expression: "V = I × R",
        symbols: [
          { symbol: "V", meaning: "voltage across the resistor, in volts (V)" },
          { symbol: "I", meaning: "current through the resistor, in amperes (A)" },
          { symbol: "R", meaning: "resistance, in ohms (Ω)" },
        ],
      },
      {
        expression: "I = V / R",
        symbols: [
          { symbol: "I", meaning: "current, in amperes (A)" },
          { symbol: "V", meaning: "voltage, in volts (V)" },
          { symbol: "R", meaning: "resistance, in ohms (Ω)" },
        ],
      },
      {
        expression: "R = V / I",
        symbols: [
          { symbol: "R", meaning: "resistance, in ohms (Ω)" },
          { symbol: "V", meaning: "voltage, in volts (V)" },
          { symbol: "I", meaning: "current, in amperes (A)" },
        ],
      },
    ],
    workedExample: {
      title: "Finding the resistance of a heater element",
      problem:
        "A 12 V battery drives a current of 3 A through a heater element. What is the resistance of the element?",
      given: ["Voltage V = 12 V", "Current I = 3 A"],
      steps: [
        "We know V and I and need R, so use R = V / I.",
        "Substitute the values: R = 12 V / 3 A.",
        "Divide: 12 / 3 = 4.",
      ],
      result: "R = 4 Ω",
      verify: {
        formula: "R = V / I = 12 / 3",
        expectedValue: 4,
        recompute: () => 12 / 3,
      },
    },
    commonMistakes: [
      "Mixing up which quantity goes on top: R = V / I, not I / V. Check with units — volts divided by amperes gives ohms.",
      "Forgetting that resistance must be greater than zero. Dividing by zero resistance is not a valid calculation — it means a short circuit, not an infinite current you can use.",
      "Applying Ohm's Law to a diode or a lamp filament and expecting one fixed resistance. Their resistance changes with voltage and temperature.",
    ],
    applications: [
      "Choosing a current-limiting resistor for an LED.",
      "Working out the voltage drop along a length of cable.",
      "Checking whether a fuse or breaker rating suits a load.",
    ],
    relatedCalculators: ["ohms-law", "power", "voltage-divider"],
  },
  {
    slug: "electrical-power-energy",
    title: "Electrical Power & Energy",
    description:
      "How fast electrical energy is used (power), how much is used in total (energy), and what it costs on an electricity bill.",
    category: "Electrical Fundamentals",
    explanation: [
      "Power is the rate at which energy is used. A 100 W bulb uses energy twice as fast as a 50 W bulb, so it costs twice as much to run for the same time.",
      "Energy is power multiplied by time. Your electricity meter measures energy, not power — that is why the bill is in kilowatt-hours (kWh), often called 'units'.",
      "One unit is one kilowatt-hour: a 1 kW load running for one hour. A small load running for a long time can use more energy than a big load running briefly.",
    ],
    formulas: [
      {
        expression: "P = V × I",
        symbols: [
          { symbol: "P", meaning: "power, in watts (W)" },
          { symbol: "V", meaning: "voltage, in volts (V)" },
          { symbol: "I", meaning: "current, in amperes (A)" },
        ],
      },
      {
        expression: "P = I² × R",
        symbols: [
          { symbol: "P", meaning: "power, in watts (W)" },
          { symbol: "I", meaning: "current, in amperes (A)" },
          { symbol: "R", meaning: "resistance, in ohms (Ω)" },
        ],
      },
      {
        expression: "E = P × t",
        symbols: [
          { symbol: "E", meaning: "energy, in watt-hours (Wh) or kilowatt-hours (kWh)" },
          { symbol: "P", meaning: "power, in watts (W)" },
          { symbol: "t", meaning: "time, in hours (h)" },
        ],
      },
    ],
    workedExample: {
      title: "How many units does a bulb use?",
      problem:
        "A 100 W bulb is left on for 10 hours. How much energy does it use, in kilowatt-hours (units)?",
      given: ["Power P = 100 W", "Time t = 10 h"],
      steps: [
        "Use E = P × t.",
        "Substitute the values: E = 100 W × 10 h = 1000 Wh.",
        "Convert watt-hours to kilowatt-hours: 1000 Wh / 1000 = 1 kWh.",
      ],
      result: "E = 1 kWh (1 unit)",
      verify: {
        formula: "E = P × t / 1000 = 100 × 10 / 1000",
        expectedValue: 1,
        recompute: () => (100 * 10) / 1000,
      },
    },
    commonMistakes: [
      "Confusing power and energy: watts (W) measure how fast energy is used; kilowatt-hours (kWh) measure how much was used in total.",
      "Forgetting the /1000 when converting Wh to kWh — 1000 Wh is 1 kWh, not 1000 kWh.",
      "Using minutes or seconds for t without converting. In E = P × t, t must be in hours to get watt-hours.",
    ],
    applications: [
      "Reading an electricity bill and checking the units charged.",
      "Estimating the running cost of an appliance before buying it.",
      "Sizing a battery or solar panel from daily energy use.",
    ],
    relatedCalculators: ["power", "single-phase-power", "ohms-law"],
  },
  {
    slug: "series-vs-parallel-circuits",
    title: "Series vs Parallel Circuits",
    description:
      "How resistors combine when connected end-to-end (series) versus side-by-side (parallel) — and why the two behave so differently.",
    category: "Circuit Analysis",
    explanation: [
      "In a series circuit there is only one path for the current, so the same current flows through every resistor. The total resistance is the sum of all the resistances — adding a resistor always increases the total.",
      "In a parallel circuit the current splits between the branches, so each resistor sees the full supply voltage. The total resistance is always smaller than the smallest resistor in the group — adding a branch always decreases the total.",
      "House wiring is parallel: every socket gets the full 230 V, and switching one appliance on does not dim the others. Old Christmas lights were series: one failed bulb broke the whole chain.",
    ],
    formulas: [
      {
        expression: "R_total = R₁ + R₂ + …",
        symbols: [
          { symbol: "R_total", meaning: "total resistance of resistors in series, in ohms (Ω)" },
          { symbol: "R₁, R₂", meaning: "individual resistances, in ohms (Ω)" },
        ],
      },
      {
        expression: "1 / R_total = 1 / R₁ + 1 / R₂ + …",
        symbols: [
          { symbol: "R_total", meaning: "total resistance of resistors in parallel, in ohms (Ω)" },
          { symbol: "R₁, R₂", meaning: "individual resistances, in ohms (Ω)" },
        ],
      },
      {
        expression: "R_total = (R₁ × R₂) / (R₁ + R₂)",
        symbols: [
          { symbol: "R_total", meaning: "total resistance of two resistors in parallel, in ohms (Ω)" },
          { symbol: "R₁, R₂", meaning: "the two resistances, in ohms (Ω)" },
        ],
      },
    ],
    workedExample: {
      title: "Two 6 Ω resistors, both ways",
      problem:
        "Two 6 Ω resistors are connected (a) in series and (b) in parallel. What is the total resistance in each case?",
      given: ["R₁ = 6 Ω", "R₂ = 6 Ω"],
      steps: [
        "Series: R_total = R₁ + R₂ = 6 Ω + 6 Ω = 12 Ω.",
        "Parallel: R_total = (R₁ × R₂) / (R₁ + R₂) = (6 × 6) / (6 + 6) = 36 / 12.",
        "Divide: 36 / 12 = 3.",
      ],
      result: "Series: 12 Ω — Parallel: 3 Ω",
      verify: {
        formula: "Parallel: (6 × 6) / (6 + 6) = 36 / 12",
        expectedValue: 3,
        recompute: () => (6 * 6) / (6 + 6),
      },
    },
    commonMistakes: [
      "Adding parallel resistances like series ones. Two 6 Ω resistors in parallel give 3 Ω, not 12 Ω.",
      "Thinking a parallel combination can exceed the smallest resistor. It is always smaller than the smallest branch.",
      "Assuming the same current flows in every parallel branch. The voltage is the same across branches; the current splits in inverse proportion to resistance.",
    ],
    applications: [
      "Designing a voltage divider from two series resistors.",
      "Combining resistors to get a value you do not have in stock.",
      "Understanding why house sockets are wired in parallel.",
    ],
    relatedCalculators: ["series-resistance", "parallel-resistance", "voltage-divider"],
  },
  {
    slug: "resistor-colour-code",
    title: "Resistor Colour Code",
    description:
      "How to read the coloured bands on a resistor and work out its resistance and tolerance — no multimeter needed.",
    category: "Components",
    explanation: [
      "Small resistors are too tiny to print numbers on, so their value is painted as coloured bands. The first two (or three) bands are digits, the next band is the multiplier — how many zeroes follow — and the last band is the tolerance.",
      "The colours run in rainbow order for the digits 0–9: black 0, brown 1, red 2, orange 3, yellow 4, green 5, blue 6, violet 7, grey 8, white 9.",
      "Tolerance tells you how far the real resistance may sit from the marked value. A gold band means ±5%: a 1 kΩ resistor could actually be anywhere from 950 Ω to 1050 Ω.",
    ],
    formulas: [
      {
        expression: "R = (digit₁ digit₂) × 10^multiplier",
        symbols: [
          { symbol: "R", meaning: "resistance, in ohms (Ω)" },
          { symbol: "digit₁, digit₂", meaning: "values of the first two colour bands" },
          { symbol: "multiplier", meaning: "value of the multiplier band (power of ten)" },
        ],
      },
      {
        expression: "R_min = R × (1 − tolerance),  R_max = R × (1 + tolerance)",
        symbols: [
          { symbol: "R_min, R_max", meaning: "lowest and highest resistance the part may actually have" },
          { symbol: "tolerance", meaning: "tolerance as a fraction — gold is 0.05 (±5%)" },
        ],
      },
    ],
    workedExample: {
      title: "Reading brown–black–red–gold",
      problem:
        "A resistor has the bands brown, black, red, gold. What is its resistance and tolerance?",
      given: [
        "Brown = 1, black = 0 (first two digits)",
        "Red = 2 (multiplier: ×10²)",
        "Gold = ±5% tolerance",
      ],
      steps: [
        "First two digits: 1 and 0, giving 10.",
        "Multiplier red means ×10² = ×100, so R = 10 × 100 = 1000 Ω.",
        "1000 Ω is 1 kΩ, and gold means ±5%.",
      ],
      result: "R = 1 kΩ ±5% (950 Ω to 1050 Ω)",
      verify: {
        formula: "R = 10 × 10² = 10 × 100",
        expectedValue: 1000,
        recompute: () => 10 * 10 ** 2,
      },
    },
    commonMistakes: [
      "Reading the bands from the wrong end. Start from the end opposite the gold or silver tolerance band — the tolerance band is usually spaced slightly apart.",
      "Treating the multiplier band as another digit. Red as a multiplier means ×100, not the digit 2 added on.",
      "Ignoring tolerance: a '1 kΩ' resistor with a gold band is not exactly 1000 Ω, and a precision circuit may need a tighter band.",
    ],
    applications: [
      "Identifying a resistor's value on a circuit board without a meter.",
      "Checking you picked the right resistor before soldering it in.",
      "Reading the E12/E24 preferred-value series from real components.",
    ],
    relatedCalculators: ["resistor-color-code"],
  },
  {
    slug: "capacitors",
    title: "Capacitors",
    description:
      "How capacitors store charge, how they charge and discharge through a resistor, and where the time constant τ = R × C comes from.",
    category: "Components",
    explanation: [
      "A capacitor stores energy in an electric field between two plates. It blocks direct current once charged, but it passes changing signals — which is why capacitors are used for filtering, coupling and timing.",
      "When a capacitor charges through a resistor, it does not charge instantly. The time constant τ = R × C is the time it takes to reach about 63% of the supply voltage. After about 5τ it is practically fully charged.",
      "Capacitors in parallel add up like series resistors do; capacitors in series combine the opposite way — the total is smaller than the smallest one.",
    ],
    formulas: [
      {
        expression: "Q = C × V",
        symbols: [
          { symbol: "Q", meaning: "charge stored, in coulombs (C)" },
          { symbol: "C", meaning: "capacitance, in farads (F)" },
          { symbol: "V", meaning: "voltage across the capacitor, in volts (V)" },
        ],
      },
      {
        expression: "τ = R × C",
        symbols: [
          { symbol: "τ", meaning: "time constant, in seconds (s)" },
          { symbol: "R", meaning: "resistance in the charging path, in ohms (Ω)" },
          { symbol: "C", meaning: "capacitance, in farads (F)" },
        ],
      },
      {
        expression: "E = ½ × C × V²",
        symbols: [
          { symbol: "E", meaning: "energy stored, in joules (J)" },
          { symbol: "C", meaning: "capacitance, in farads (F)" },
          { symbol: "V", meaning: "voltage across the capacitor, in volts (V)" },
        ],
      },
    ],
    workedExample: {
      title: "How fast does an RC circuit charge?",
      problem:
        "A 100 µF capacitor charges through a 10 kΩ resistor. What is the time constant, and roughly how long until it is fully charged?",
      given: ["Resistance R = 10 kΩ = 10,000 Ω", "Capacitance C = 100 µF = 100 × 10⁻⁶ F"],
      steps: [
        "Use τ = R × C.",
        "Substitute: τ = 10,000 Ω × 100 × 10⁻⁶ F = 10,000 × 0.0001 s.",
        "10,000 × 0.0001 = 1, so τ = 1 s. Fully charged after about 5τ = 5 s.",
      ],
      result: "τ = 1 s (fully charged in about 5 s)",
      verify: {
        formula: "τ = R × C = 10,000 × 100 × 10⁻⁶",
        expectedValue: 1,
        recompute: () => 10000 * 100 * 10 ** -6,
      },
    },
    commonMistakes: [
      "Forgetting to convert µF to farads. 100 µF is 100 × 10⁻⁶ F, not 100 F — a factor of a million out.",
      "Thinking a capacitor is 'full' after one time constant. At τ it is only about 63% charged; allow about 5τ.",
      "Connecting an electrolytic capacitor backwards. Polarised capacitors can fail — sometimes violently — with reversed voltage.",
    ],
    applications: [
      "Smoothing the output of a rectifier in a power supply.",
      "Timing circuits and switch debouncing with an RC network.",
      "Coupling audio signals between amplifier stages while blocking DC.",
    ],
    relatedCalculators: ["impedance", "unit-converter"],
  },
  {
    slug: "inductors",
    title: "Inductors",
    description:
      "How inductors store energy in a magnetic field, resist changes in current, and set the timing of RL circuits.",
    category: "Components",
    explanation: [
      "An inductor is a coil of wire that stores energy in a magnetic field. It opposes any change in current through it — the faster you try to change the current, the larger the voltage it produces to fight you.",
      "That opposition is why inductors smooth current in power supplies and why switching an inductive load off can produce a large voltage spike: the collapsing magnetic field tries to keep the current flowing.",
      "Like a capacitor, an inductor with a resistor has a time constant — τ = L / R — which sets how fast the current rises or falls. And like a capacitor, it stores a fixed amount of energy that depends on the current.",
    ],
    formulas: [
      {
        expression: "V = L × (ΔI / Δt)",
        symbols: [
          { symbol: "V", meaning: "voltage induced across the inductor, in volts (V)" },
          { symbol: "L", meaning: "inductance, in henries (H)" },
          { symbol: "ΔI / Δt", meaning: "rate of change of current, in amperes per second (A/s)" },
        ],
      },
      {
        expression: "E = ½ × L × I²",
        symbols: [
          { symbol: "E", meaning: "energy stored, in joules (J)" },
          { symbol: "L", meaning: "inductance, in henries (H)" },
          { symbol: "I", meaning: "current through the inductor, in amperes (A)" },
        ],
      },
      {
        expression: "τ = L / R",
        symbols: [
          { symbol: "τ", meaning: "time constant, in seconds (s)" },
          { symbol: "L", meaning: "inductance, in henries (H)" },
          { symbol: "R", meaning: "resistance in series with the inductor, in ohms (Ω)" },
        ],
      },
    ],
    workedExample: {
      title: "Energy stored in a coil",
      problem:
        "An inductor of 200 mH carries a steady current of 2 A. How much energy is stored in its magnetic field?",
      given: ["Inductance L = 200 mH = 0.2 H", "Current I = 2 A"],
      steps: [
        "Use E = ½ × L × I².",
        "Substitute: E = 0.5 × 0.2 H × (2 A)² = 0.5 × 0.2 × 4.",
        "0.5 × 0.2 = 0.1, and 0.1 × 4 = 0.4.",
      ],
      result: "E = 0.4 J",
      verify: {
        formula: "E = ½ × L × I² = 0.5 × 0.2 × 2²",
        expectedValue: 0.4,
        recompute: () => 0.5 * 0.2 * 2 ** 2,
      },
    },
    commonMistakes: [
      "Forgetting to convert mH to henries. 200 mH is 0.2 H, not 200 H.",
      "Expecting an inductor to behave like a resistor in DC steady state. An ideal inductor is a short circuit to steady DC — its resistance comes from the wire, not the inductance.",
      "Switching off an inductive load without a flyback diode or snubber, and being surprised by the voltage spike.",
    ],
    applications: [
      "Smoothing current in switch-mode power supplies and DC-DC converters.",
      "Filtering and tuning in radio and audio circuits.",
      "Energy storage in relays, motors and contactors.",
    ],
    relatedCalculators: ["impedance", "unit-converter"],
  },
];

export function getLearnTopicBySlug(slug: string): LearnTopic | undefined {
  return learnTopics.find((topic) => topic.slug === slug);
}

/**
 * Serializable summary of a topic — what list/search UIs need. The
 * full topic carries `recompute` functions in its worked examples,
 * which cannot cross the server-to-client boundary, so client
 * components receive summaries, never full topics.
 */
export interface LearnTopicSummary {
  slug: string;
  title: string;
  description: string;
  category: string;
}

export function getLearnTopicSummaries(): LearnTopicSummary[] {
  return learnTopics.map(({ slug, title, description, category }) => ({
    slug,
    title,
    description,
    category,
  }));
}
