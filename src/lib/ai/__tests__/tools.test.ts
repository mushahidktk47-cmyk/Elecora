import { describe, expect, it } from "vitest";
import { executeToolCall, copilotToolDeclarations } from "@/lib/ai/tools";

describe("executeToolCall — calculate (real registry)", () => {
  it("solves Ohm's Law for resistance through the tool path: 12 V / 3 A = 4 Ω", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      solveFor: "resistance",
      voltage: 12,
      current: 3,
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      calculator: string;
      slug: string;
      result: { value: number; unit: string; solvedFor: string; formulaUsed: string };
    };
    expect(result.slug).toBe("ohms-law");
    expect(result.result.value).toBe(4);
    expect(result.result.unit).toBe("Ω");
    expect(result.result.solvedFor).toBe("resistance");
    expect(result.result.formulaUsed).toBe("R = V / I");
  });

  it("accepts the nested { slug, inputs } shape too", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: 12, current: 3 },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as { result: { value: number } };
    expect(result.result.value).toBe(4);
  });

  it("rejects an unknown calculator slug", () => {
    const outcome = executeToolCall("calculate", {
      slug: "not-a-calculator",
      inputs: { voltage: 12 },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/Unknown calculator slug/);
  });

  it("rejects invalid inputs instead of inventing a result (negative voltage)", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: -12, current: 3 },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toBeTruthy();
  });

  it("rejects a calculation the registry cannot solve (current zero when solving for R)", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: 12, current: 0 },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/Current cannot be zero/);
  });

  it("stores the validated inputs actually used, alongside value, unit and formula", () => {
    const outcome = executeToolCall("calculate", {
      slug: "ohms-law",
      inputs: { voltage: 12, current: 3 },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      inputs: Record<string, unknown>;
      result: { value: number; unit: string; formulaUsed: string };
    };
    expect(result.inputs).toEqual({ voltage: 12, current: 3 });
    expect(result.result.value).toBe(4);
    expect(result.result.unit).toBe("Ω");
    expect(result.result.formulaUsed).toBe("R = V / I");
  });

  it("solves series resistance through the tool path: 10 + 20 + 30 = 60 Ω", () => {
    const outcome = executeToolCall("calculate", {
      slug: "series-resistance",
      inputs: { resistances: [10, 20, 30] },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      inputs: Record<string, unknown>;
      result: { total: number; unit: string; formulaUsed: string };
    };
    expect(result.result.total).toBe(60);
    expect(result.result.unit).toBe("Ω");
    expect(result.inputs).toEqual({ resistances: [10, 20, 30] });
  });

  it("solves parallel resistance through the tool path: 6 Ω || 6 Ω = 3 Ω", () => {
    const outcome = executeToolCall("calculate", {
      slug: "parallel-resistance",
      inputs: { resistances: [6, 6] },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as { result: { total: number; unit: string } };
    expect(result.result.total).toBe(3);
    expect(result.result.unit).toBe("Ω");
  });

  it("solves DC power through the tool path: 230 V × 2 A = 460 W", () => {
    const outcome = executeToolCall("calculate", {
      slug: "power",
      inputs: { voltage: 230, current: 2 },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      result: { value: number; unit: string; formulaUsed: string };
    };
    expect(result.result.value).toBe(460);
    expect(result.result.unit).toBe("W");
    expect(result.result.formulaUsed).toBe("P = V × I");
  });

  it("solves single-phase real power through the tool path: 230 V × 2 A × 0.9 PF = 414 W", () => {
    const outcome = executeToolCall("calculate", {
      slug: "single-phase-power",
      inputs: { mode: "real-power", voltage: 230, current: 2, powerFactor: 0.9 },
    });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      inputs: Record<string, unknown>;
      result: { value: number; unit: string; formulaUsed: string; label: string };
    };
    expect(result.result.value).toBeCloseTo(414, 10);
    expect(result.result.unit).toBe("W");
    expect(result.result.formulaUsed).toBe("P = V × I × PF");
    expect(result.result.label).toBe("Real Power");
    expect(result.inputs).toEqual({
      mode: "real-power",
      voltage: 230,
      current: 2,
      powerFactor: 0.9,
    });
  });

  it("rejects negative series resistances instead of inventing a result", () => {
    const outcome = executeToolCall("calculate", {
      slug: "series-resistance",
      inputs: { resistances: [10, -20] },
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/cannot be negative/);
  });
});

describe("executeToolCall — open_calculator", () => {
  it("returns the real calculator link for a known slug", () => {
    const outcome = executeToolCall("open_calculator", { slug: "power" });
    expect(outcome.ok).toBe(true);
    expect(outcome.result).toMatchObject({ slug: "power", url: "/calculators/power" });
  });

  it("rejects an unknown slug", () => {
    const outcome = executeToolCall("open_calculator", { slug: "flux-capacitor" });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/Unknown calculator slug/);
  });
});

describe("executeToolCall — find_lesson", () => {
  it("find_lesson('capacitor') returns the capacitors lesson link", () => {
    const outcome = executeToolCall("find_lesson", { query: "capacitor" });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as {
      matches: { slug: string; title: string; url: string }[];
    };
    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches[0].slug).toBe("capacitors");
    expect(result.matches[0].url).toBe("/learn/capacitors");
  });

  it("returns no matches (and the full lesson list) for an unrelated query", () => {
    const outcome = executeToolCall("find_lesson", { query: "quantum chromodynamics" });
    expect(outcome.ok).toBe(true);
    const result = outcome.result as { matches: unknown[]; allLessons: { url: string }[] };
    expect(result.matches).toHaveLength(0);
    expect(result.allLessons).toHaveLength(6);
  });

  it("rejects an unknown tool name", () => {
    const outcome = executeToolCall("invent_answer", { foo: 1 });
    expect(outcome.ok).toBe(false);
    expect(outcome.error).toMatch(/Unknown tool/);
  });
});

describe("copilotToolDeclarations", () => {
  it("declares exactly the three tools the model may call", () => {
    expect(copilotToolDeclarations.map((tool) => tool.name).sort()).toEqual([
      "calculate",
      "find_lesson",
      "open_calculator",
    ]);
  });
});
