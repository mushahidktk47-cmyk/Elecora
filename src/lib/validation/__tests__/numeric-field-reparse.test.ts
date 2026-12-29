import { describe, expect, it } from "vitest";
import { calculatorRegistry } from "@/calculations/registry";

/**
 * Regression test (P2 proof, 29 Dec 2026): calculator save was
 * broken for every calculator whose form schema converts strings to
 * numbers. The client reports its PARSED input (numbers) to the Save
 * button, and saveCalculation re-validates that parsed input against
 * the same schema on the server. A string-only numeric field rejects
 * its own parsed output, so every save failed with "input is no
 * longer valid".
 *
 * Invariant: for every calculator in the registry, parsing the raw
 * form input and then re-parsing the parsed result (exactly what the
 * client → server save path does, including JSON round-trip dropping
 * undefined keys) must succeed and produce the same values.
 */
const formSamples: Record<string, unknown> = {
  "ohms-law": { voltage: "12", current: "3", resistance: "" },
  power: { voltage: "12", current: "3", resistance: "" },
  "voltage-divider": { vin: "12", r1: "1000", r2: "1000" },
  "series-resistance": { resistances: [100, 200] },
  "parallel-resistance": { resistances: [100, 200] },
  "single-phase-power": {
    mode: "real-power",
    voltage: "230",
    current: "5",
    powerFactor: "0.9",
  },
  "three-phase-power": {
    mode: "real-power",
    lineVoltage: "400",
    lineCurrent: "10",
    powerFactor: "0.85",
  },
  "resistor-color-code": {
    mode: "reverse-lookup",
    targetResistance: "4700",
    toleranceColor: "Gold",
    bandCount: 4,
  },
  impedance: {
    mode: "series",
    resistance: "50",
    inductance: "0.01",
    capacitance: "",
    frequency: "1000",
  },
  "unit-converter": { quantity: "voltage", value: "12", sourcePrefix: "base" },
};

describe("calculator form schemas are re-parseable (save path)", () => {
  it("covers every calculator in the registry", () => {
    expect(Object.keys(formSamples).sort()).toEqual(
      calculatorRegistry.map((c) => c.slug).sort()
    );
  });

  for (const definition of calculatorRegistry) {
    it(`${definition.slug}: parse → JSON round-trip → re-parse succeeds`, () => {
      const first = definition.schema.safeParse(formSamples[definition.slug]);
      expect(first.success).toBe(true);
      if (!first.success) return;

      // Server actions serialize arguments; undefined keys are dropped.
      const wire = JSON.parse(JSON.stringify(first.data)) as unknown;
      const second = definition.schema.safeParse(wire);
      expect(second.success).toBe(true);
      if (!second.success) return;
      expect(second.data).toEqual(first.data);

      // And the re-parsed input still calculates successfully.
      const result = definition.calculate(second.data);
      expect(result.success).toBe(true);
    });
  }
});
