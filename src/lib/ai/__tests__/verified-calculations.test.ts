import { describe, expect, it } from "vitest";
import {
  deriveCalculationStatus,
  formatCalculationInputs,
} from "@/lib/ai/verified-calculations";
import { executeToolCall } from "@/lib/ai/tools";

/**
 * The badge shown on a Copilot message is derived from the stored
 * tool-call record — never from the model's words. These tests build
 * the stored shape the /api/copilot route persists (via the real
 * calculate tool path where a result is involved) and check what
 * status comes out.
 */

/** Shape the route stores for one tool call on an ai_messages row. */
function storedCall(
  name: string,
  outcome: { ok: boolean; result: unknown; error?: string },
  args: unknown = {}
) {
  return {
    name,
    args,
    ok: outcome.ok,
    result: outcome.result,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

describe("deriveCalculationStatus — verified badge", () => {
  it("marks a successful Ohm's Law call verified with value, unit, formula and inputs", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: 12, current: 3 },
    });
    const status = deriveCalculationStatus([storedCall("calculate", outcome)]);
    expect(status.failed).toEqual([]);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0]).toMatchObject({
      calculator: "Ohm's Law",
      slug: "ohms-law",
      value: 4,
      unit: "Ω",
      formula: "R = V / I",
      inputs: { voltage: 12, current: 3 },
    });
  });

  it("marks series/parallel results verified from their `total` field", () => {
    const series = executeToolCall("calculate", {
      slug: "series-resistance",
      inputs: { resistances: [10, 20, 30] },
    });
    const parallel = executeToolCall("calculate", {
      slug: "parallel-resistance",
      inputs: { resistances: [6, 6] },
    });
    const status = deriveCalculationStatus([
      storedCall("calculate", series),
      storedCall("calculate", parallel),
    ]);
    expect(status.verified).toHaveLength(2);
    expect(status.verified[0].value).toBe(60);
    expect(status.verified[1].value).toBe(3);
    expect(status.verified.map((c) => c.unit)).toEqual(["Ω", "Ω"]);
  });

  it("marks a single-phase AC power call verified with its label", () => {
    const outcome = executeToolCall("calculate", {
      slug: "single-phase-power",
      inputs: { mode: "real-power", voltage: 230, current: 2, powerFactor: 0.9 },
    });
    const status = deriveCalculationStatus([storedCall("calculate", outcome)]);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0].value).toBeCloseTo(414, 10);
    expect(status.verified[0].unit).toBe("W");
    expect(status.verified[0].label).toBe("Real Power");
  });
});

describe("deriveCalculationStatus — failed calculations never get the badge", () => {
  it("reports a failed call (negative inputs) as failed, with no verified entry", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: -12, current: 3 },
    });
    expect(outcome.ok).toBe(false);
    const status = deriveCalculationStatus([storedCall("calculate", outcome)]);
    expect(status.verified).toEqual([]);
    expect(status.failed).toHaveLength(1);
    expect(status.failed[0].error).toBeTruthy();
  });

  it("reports an unknown-slug failure as failed, not verified", () => {
    const outcome = executeToolCall("calculate", {
      slug: "not-a-calculator",
      inputs: { voltage: 12 },
    });
    const status = deriveCalculationStatus([storedCall("calculate", outcome)]);
    expect(status.verified).toEqual([]);
    expect(status.failed).toHaveLength(1);
    expect(status.failed[0].error).toMatch(/Unknown calculator slug/);
  });

  it("keeps a failed call separate when another call in the same message succeeded", () => {
    const good = executeToolCall("calculate", {
      slug: "power",
      inputs: { voltage: 230, current: 2 },
    });
    const bad = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: -12, current: 3 },
    });
    const status = deriveCalculationStatus([
      storedCall("calculate", good),
      storedCall("calculate", bad),
    ]);
    expect(status.verified).toHaveLength(1);
    expect(status.verified[0].value).toBe(460);
    expect(status.failed).toHaveLength(1);
  });
});

describe("deriveCalculationStatus — no badge without a successful calculate call", () => {
  it("plain AI prose with no tool calls gives no verified and no failed state", () => {
    const status = deriveCalculationStatus(null);
    expect(status).toEqual({ verified: [], failed: [] });
    expect(deriveCalculationStatus([])).toEqual({ verified: [], failed: [] });
  });

  it("non-calculate tools (find_lesson, open_calculator) give no verification state", () => {
    const lesson = executeToolCall("find_lesson", { query: "capacitor" });
    const calculator = executeToolCall("open_calculator", { slug: "power" });
    const status = deriveCalculationStatus([
      storedCall("find_lesson", lesson),
      storedCall("open_calculator", calculator),
    ]);
    expect(status).toEqual({ verified: [], failed: [] });
  });

  it("an old stored row with no `ok` status is never shown as verified", () => {
    // Rows stored before the status was persisted carry a result but
    // no proof of success — fail closed, no badge.
    const status = deriveCalculationStatus([
      {
        name: "calculate",
        args: { slug: "ohms-law", inputs: { voltage: 12, current: 3 } },
        result: {
          calculator: "Ohm's Law",
          slug: "ohms-law",
          inputs: { voltage: 12, current: 3 },
          result: { value: 4, unit: "Ω", formulaUsed: "R = V / I" },
        },
      },
    ]);
    expect(status).toEqual({ verified: [], failed: [] });
  });

  it("ignores malformed stored rows instead of crashing", () => {
    const status = deriveCalculationStatus([
      null,
      "calculate",
      { name: "calculate", ok: true, result: null },
      { name: "calculate", ok: true, result: { result: { value: "four" } } },
    ]);
    expect(status).toEqual({ verified: [], failed: [] });
  });
});

describe("formatCalculationInputs", () => {
  it("renders scalar inputs as key = value pairs", () => {
    expect(formatCalculationInputs({ voltage: 12, current: 3 })).toBe(
      "voltage = 12, current = 3"
    );
  });

  it("renders array inputs joined with commas", () => {
    expect(formatCalculationInputs({ resistances: [10, 20, 30] })).toBe(
      "resistances = 10, 20, 30"
    );
  });

  it("returns an empty string when there are no inputs", () => {
    expect(formatCalculationInputs({})).toBe("");
  });
});
