/**
 * Copilot tool-calling architecture (Stage 2).
 *
 * The model may call three tools, but it never computes anything
 * itself: every tool is executed SERVER-SIDE against the real
 * Elecora data — the calculator registry and the Learn topics.
 *
 * - `calculate` — runs a real calculator from src/calculations/
 *   registry.ts. The model's inputs are re-validated with that
 *   calculator's own Zod schema and the frozen result is returned.
 *   The model never produces a number of its own. (The form schemas
 *   expect every field present as a string, blank for "not entered",
 *   so omitted fields are filled with "" before validation.)
 * - `open_calculator` — returns the /calculators/[slug] link for a
 *   real calculator slug (validated against the registry).
 * - `find_lesson` — keyword search over the six Learn topics,
 *   returning matching titles with /learn/[slug] links.
 *
 * Input normalisation note: most calculator form schemas are
 * string-based (they were written for HTML <input> values, e.g.
 * ohms-law expects voltage/current/resistance as strings), while a
 * model sends JSON numbers. `calculate` therefore tries the
 * normalised form (numbers turned into strings, `solveFor` and any
 * other unknown keys dropped — the omitted field is what decides
 * which quantity is solved for) and falls back to the raw input,
 * which covers schemas that genuinely expect numbers (e.g. the
 * series/parallel resistance arrays).
 */

import { calculatorRegistry, getCalculatorBySlug } from "@/calculations/registry";
import { learnTopics } from "@/content/learn/topics";

export type ToolName = "calculate" | "open_calculator" | "find_lesson";

export interface ToolCallResult {
  /** True when the tool ran and produced a result. */
  ok: boolean;
  /** JSON-serialisable result, sent back to the model. */
  result: unknown;
  /** Human-readable reason when ok is false. */
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Turn model-sent JSON numbers into the strings the form schemas
 * expect. Arrays (e.g. a list of resistances) and strings pass
 * through unchanged; `solveFor` is dropped because the registry
 * decides what to solve for from which field is omitted.
 */
function normaliseCalculatorInputs(inputs: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (key === "solveFor") continue;
    out[key] = typeof value === "number" ? String(value) : value;
  }
  return out;
}

/**
 * Field names a calculator's Zod schema knows about. Used to fill
 * blank ("") values for fields the model omitted: the form schemas
 * require every field to be present (the UI always sends all of
 * them, blank for "not entered"), and a blank string transforms to
 * undefined — which is how the registry knows which quantity to
 * solve for. Unknown keys are stripped by Zod, so filling extra
 * keys from another union variant is harmless.
 */
function getSchemaKeys(schema: unknown): string[] {
  if (!schema || typeof schema !== "object") return [];
  const keys = new Set<string>();
  const asRecord = schema as { shape?: unknown; options?: unknown };
  if (asRecord.shape && typeof asRecord.shape === "object") {
    for (const key of Object.keys(asRecord.shape)) keys.add(key);
  }
  if (Array.isArray(asRecord.options)) {
    for (const option of asRecord.options) {
      for (const key of getSchemaKeys(option)) keys.add(key);
    }
  }
  return [...keys];
}

/** Fill every schema field the input omits with "" (blank = not entered). */
function fillBlankFields(
  inputs: Record<string, unknown>,
  schema: unknown
): Record<string, unknown> {
  const filled = { ...inputs };
  for (const key of getSchemaKeys(schema)) {
    if (!(key in filled)) filled[key] = "";
  }
  return filled;
}

function calculateTool(args: unknown): ToolCallResult {
  if (!isRecord(args) || typeof args.slug !== "string") {
    return {
      ok: false,
      result: null,
      error: "calculate needs { slug: string, inputs: object }.",
    };
  }

  // Inputs may be nested ({ slug, inputs: {...} }) or flat
  // ({ slug, solveFor, voltage, current, ... }) — both are accepted.
  let inputs: Record<string, unknown> | undefined;
  if (isRecord(args.inputs)) {
    inputs = args.inputs;
  } else {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args)) {
      if (key !== "slug" && key !== "solveFor") rest[key] = value;
    }
    if (Object.keys(rest).length > 0) inputs = rest;
  }
  if (!inputs) {
    return {
      ok: false,
      result: null,
      error: "calculate needs { slug: string, inputs: object }.",
    };
  }

  const definition = getCalculatorBySlug(args.slug);
  if (!definition) {
    return {
      ok: false,
      result: null,
      error: `Unknown calculator slug "${args.slug}". Available calculators: ${calculatorRegistry
        .map((c) => c.slug)
        .join(", ")}.`,
    };
  }

  // Try, in order: the normalised form, the normalised form with
  // omitted fields filled blank (the form schemas require every
  // field present), then the raw input, then raw with blanks filled.
  // This covers both string-based and number-based schemas.
  const candidates = [
    normaliseCalculatorInputs(inputs),
    fillBlankFields(normaliseCalculatorInputs(inputs), definition.schema),
    inputs,
    fillBlankFields(inputs, definition.schema),
  ];
  let parsed = definition.schema.safeParse(candidates[0]);
  for (const candidate of candidates.slice(1)) {
    if (parsed.success) break;
    const attempt = definition.schema.safeParse(candidate);
    if (attempt.success) {
      parsed = attempt;
      break;
    }
  }
  if (!parsed.success) {
    return {
      ok: false,
      result: null,
      error: `The inputs for the ${definition.name} calculator are not valid: ${parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "input"} — ${issue.message}`)
        .join("; ")}.`,
    };
  }

  const outcome = definition.calculate(parsed.data);
  if (!outcome.success) {
    return { ok: false, result: null, error: outcome.message };
  }

  // The stored result carries everything the UI needs to show the
  // calculation as verified — the validated inputs actually used,
  // plus the value, unit and formula from the deterministic engine.
  // (The omitted "solve for" field parses to undefined and is
  // dropped here so the stored JSON only holds real inputs.)
  const inputsUsed: Record<string, unknown> = {};
  if (isRecord(parsed.data)) {
    for (const [key, value] of Object.entries(parsed.data)) {
      if (value !== undefined) inputsUsed[key] = value;
    }
  }

  return {
    ok: true,
    result: {
      calculator: definition.name,
      slug: definition.slug,
      calculatorVersion: definition.calculatorVersion,
      inputs: inputsUsed,
      result: outcome.data,
    },
  };
}

function openCalculatorTool(args: unknown): ToolCallResult {
  if (!isRecord(args) || typeof args.slug !== "string") {
    return { ok: false, result: null, error: "open_calculator needs { slug: string }." };
  }
  const definition = getCalculatorBySlug(args.slug);
  if (!definition) {
    return {
      ok: false,
      result: null,
      error: `Unknown calculator slug "${args.slug}". Available calculators: ${calculatorRegistry
        .map((c) => c.slug)
        .join(", ")}.`,
    };
  }
  return {
    ok: true,
    result: {
      calculator: definition.name,
      slug: definition.slug,
      description: definition.description,
      url: `/calculators/${definition.slug}`,
    },
  };
}

function findLessonTool(args: unknown): ToolCallResult {
  if (!isRecord(args) || typeof args.query !== "string" || args.query.trim() === "") {
    return { ok: false, result: null, error: "find_lesson needs { query: string }." };
  }
  const query = args.query.trim().toLowerCase();
  const words = query.split(/\s+/).filter(Boolean);

  const scored = learnTopics
    .map((topic) => {
      const title = topic.title.toLowerCase();
      const description = topic.description.toLowerCase();
      const body = [...topic.explanation, ...topic.formulas.map((f) => f.expression)].join(" ").toLowerCase();
      let score = 0;
      for (const word of words) {
        if (title.includes(word)) score += 3;
        else if (description.includes(word)) score += 2;
        else if (body.includes(word)) score += 1;
      }
      return { topic, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return {
    ok: true,
    result: {
      query: args.query,
      matches: scored.map(({ topic }) => ({
        title: topic.title,
        slug: topic.slug,
        description: topic.description,
        url: `/learn/${topic.slug}`,
        relatedCalculators: topic.relatedCalculators,
      })),
      allLessons:
        scored.length === 0
          ? learnTopics.map((topic) => ({ title: topic.title, url: `/learn/${topic.slug}` }))
          : undefined,
    },
  };
}

/**
 * Pure server-side executor: run one tool call from the model and
 * return its result. Used by the /api/copilot route and unit-tested
 * directly against the real registry — no model involved.
 */
export function executeToolCall(name: string, args: unknown): ToolCallResult {
  switch (name) {
    case "calculate":
      return calculateTool(args);
    case "open_calculator":
      return openCalculatorTool(args);
    case "find_lesson":
      return findLessonTool(args);
    default:
      return { ok: false, result: null, error: `Unknown tool "${name}".` };
  }
}

/**
 * The same three tools in OpenAI chat-completions format, for the
 * Groq provider (src/lib/ai/providers/groq.ts). Descriptions and
 * slugs are identical to `copilotToolDeclarations`; only the
 * shape differs — `type: "function"` with a nested `function`
 * object, and JSON Schema type names in lowercase ("string",
 * "object") instead of Gemini's uppercase OpenAPI subset.
 */
export const copilotToolSchemas = [
  {
    type: "function",
    function: {
      name: "calculate",
      description:
        "Run a real Elecora calculator and return its verified result. Use this for EVERY numeric calculation — never compute a number yourself. `inputs` are the calculator's input fields as numbers; omit the quantity to solve for (for example, to find resistance give voltage and current only). `solveFor` may be included as a hint but is not required.",
      parameters: {
        type: "object",
        properties: {
          slug: {
            type: "string",
            description:
              "Calculator slug, one of: ohms-law, power, voltage-divider, series-resistance, parallel-resistance, single-phase-power, three-phase-power, resistor-color-code, impedance, unit-converter.",
          },
          solveFor: {
            type: "string",
            description: "Optional hint naming the quantity to solve for.",
          },
          inputs: {
            type: "object",
            description: "The calculator's input values, as numbers (or arrays of numbers where the calculator takes a list).",
          },
        },
        required: ["slug", "inputs"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "open_calculator",
      description:
        "Get the link to an Elecora calculator page so the student can try the numbers themselves.",
      parameters: {
        type: "object",
        properties: {
          slug: {
            type: "string",
            description: "Calculator slug, one of the ten slugs listed for the calculate tool.",
          },
        },
        required: ["slug"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "find_lesson",
      description:
        "Search the Elecora Learn lessons by keyword and return matching lesson titles with their /learn links. Use this when the student asks to read or revise a topic.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Keywords to search for, for example 'capacitor' or 'series parallel'.",
          },
        },
        required: ["query"],
      },
    },
  },
];
/**
 * Function-declaration schemas sent to Gemini with each request, so
 * the model knows the three tools it may call and their argument
 * shapes. Gemini uses the OpenAPI-style subset: type names are
 * uppercase strings.
 */
export const copilotToolDeclarations = [
  {
    name: "calculate",
    description:
      "Run a real Elecora calculator and return its verified result. Use this for EVERY numeric calculation — never compute a number yourself. `inputs` are the calculator's input fields as numbers; omit the quantity to solve for (for example, to find resistance give voltage and current only). `solveFor` may be included as a hint but is not required.",
    parameters: {
      type: "OBJECT",
      properties: {
        slug: {
          type: "STRING",
          description:
            "Calculator slug, one of: ohms-law, power, voltage-divider, series-resistance, parallel-resistance, single-phase-power, three-phase-power, resistor-color-code, impedance, unit-converter.",
        },
        solveFor: {
          type: "STRING",
          description: "Optional hint naming the quantity to solve for.",
        },
        inputs: {
          type: "OBJECT",
          description: "The calculator's input values, as numbers (or arrays of numbers where the calculator takes a list).",
        },
      },
      required: ["slug", "inputs"],
    },
  },
  {
    name: "open_calculator",
    description:
      "Get the link to an Elecora calculator page so the student can try the numbers themselves.",
    parameters: {
      type: "OBJECT",
      properties: {
        slug: {
          type: "STRING",
          description: "Calculator slug, one of the ten slugs listed for the calculate tool.",
        },
      },
      required: ["slug"],
    },
  },
  {
    name: "find_lesson",
    description:
      "Search the Elecora Learn lessons by keyword and return matching lesson titles with their /learn links. Use this when the student asks to read or revise a topic.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: {
          type: "STRING",
          description: "Keywords to search for, for example 'capacitor' or 'series parallel'.",
        },
      },
      required: ["query"],
    },
  },
];
