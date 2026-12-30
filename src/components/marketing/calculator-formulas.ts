/**
 * Display formula per calculator slug, shown on calculator cards.
 * The formula is the identity of a calculator — a student scanning
 * the list recognises the tool by its equation before its name.
 * Display text only; the deterministic engine in src/calculations/
 * remains the sole authority for every computed value.
 */
export const calculatorFormulas: Record<string, string> = {
  "ohms-law": "V = I × R",
  power: "P = V × I",
  "voltage-divider": "Vout = Vin × R2/(R1+R2)",
  "series-resistance": "R = R1 + R2 + …",
  "parallel-resistance": "1/R = 1/R1 + 1/R2 + …",
  "single-phase-power": "P = V × I × cos φ",
  "three-phase-power": "P = √3 × VL × IL × cos φ",
  "resistor-color-code": "Brown–Black–Red = 1 kΩ",
  impedance: "Z = √(R² + X²)",
  "unit-converter": "1 kΩ = 1000 Ω",
};
