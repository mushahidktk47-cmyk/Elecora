import { describe, it, expect } from "vitest";
import { calculateGPA, calculateCGPA, GRADE_POINTS } from "../gpa";

describe("GRADE_POINTS", () => {
  it("uses the 4.0 scale from the task (A=4.0 down to F=0)", () => {
    expect(GRADE_POINTS).toEqual({
      A: 4.0,
      "A-": 3.7,
      "B+": 3.3,
      B: 3.0,
      "B-": 2.7,
      "C+": 2.3,
      C: 2.0,
      "C-": 1.7,
      "D+": 1.3,
      D: 1.0,
      F: 0,
    });
  });
});

describe("calculateGPA", () => {
  it("computes the worked example by hand: A 3cr + B 3cr + C 4cr = 2.9", () => {
    // By hand: A = 4.0 x 3 = 12 points; B = 3.0 x 3 = 9 points;
    // C = 2.0 x 4 = 8 points. Total = 12 + 9 + 8 = 29 points,
    // total credits = 3 + 3 + 4 = 10, GPA = 29 / 10 = 2.9.
    const result = calculateGPA([
      { grade: "A", creditHours: 3 },
      { grade: "B", creditHours: 3 },
      { grade: "C", creditHours: 4 },
    ]);
    expect(result).toEqual({
      success: true,
      data: { gpa: 2.9, totalCredits: 10, totalPoints: 29 },
    });
  });

  it("returns 4.0 for all-A courses", () => {
    // By hand: 4.0 x 3 + 4.0 x 4 = 12 + 16 = 28 points over 7 credits:
    // 28 / 7 = 4.0.
    const result = calculateGPA([
      { grade: "A", creditHours: 3 },
      { grade: "A", creditHours: 4 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gpa).toBe(4.0);
      expect(result.data.totalCredits).toBe(7);
      expect(result.data.totalPoints).toBe(28);
    }
  });

  it("uses plus/minus grade points (A- and B+)", () => {
    // By hand: A- = 3.7 x 3 = 11.1 points; B+ = 3.3 x 3 = 9.9 points.
    // Total = 21 points over 6 credits: 21 / 6 = 3.5.
    const result = calculateGPA([
      { grade: "A-", creditHours: 3 },
      { grade: "B+", creditHours: 3 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gpa).toBe(3.5);
      expect(result.data.totalCredits).toBe(6);
      expect(result.data.totalPoints).toBe(21);
    }
  });

  it("counts an F as 0 points but still counts its credits", () => {
    // By hand: A = 4.0 x 3 = 12 points; F = 0 x 3 = 0 points.
    // Total = 12 points over 6 credits: 12 / 6 = 2.0.
    const result = calculateGPA([
      { grade: "A", creditHours: 3 },
      { grade: "F", creditHours: 3 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.gpa).toBe(2.0);
  });

  it("rounds a repeating decimal to 2 places: (8 + 3) / 3 = 3.67", () => {
    // By hand: A = 4.0 x 2 = 8 points; B = 3.0 x 1 = 3 points.
    // Total = 11 points over 3 credits: 11 / 3 = 3.666... -> 3.67.
    const result = calculateGPA([
      { grade: "A", creditHours: 2 },
      { grade: "B", creditHours: 1 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.gpa).toBe(3.67);
  });

  it("rounds down a repeating decimal: (3 + 2 + 2) / 3 = 2.33", () => {
    // By hand: B = 3.0 x 1 = 3; C = 2.0 x 1 = 2; C = 2.0 x 1 = 2.
    // Total = 7 points over 3 credits: 7 / 3 = 2.333... -> 2.33.
    const result = calculateGPA([
      { grade: "B", creditHours: 1 },
      { grade: "C", creditHours: 1 },
      { grade: "C", creditHours: 1 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.gpa).toBe(2.33);
  });

  it("accepts lowercase grades and surrounding whitespace", () => {
    // "a" -> A = 4.0; " b+ " -> B+ = 3.3. Single-course GPA equals
    // the grade points, so each case checks normalisation alone.
    expect(calculateGPA([{ grade: "a", creditHours: 3 }])).toEqual({
      success: true,
      data: { gpa: 4.0, totalCredits: 3, totalPoints: 12 },
    });
    const mixed = calculateGPA([{ grade: " b+ ", creditHours: 3 }]);
    expect(mixed.success).toBe(true);
    if (mixed.success) expect(mixed.data.gpa).toBe(3.3);
  });

  it("rejects an empty course list", () => {
    const result = calculateGPA([]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("INVALID_INPUT");
      expect(result.message).not.toBe("");
    }
  });

  it("rejects zero credit hours", () => {
    const result = calculateGPA([
      { grade: "A", creditHours: 3 },
      { grade: "B", creditHours: 0 },
    ]);
    expect(result).toEqual({
      success: false,
      error: "ZERO_NOT_ALLOWED",
      message: "Credit hours must be greater than zero.",
    });
  });

  it("rejects negative credit hours", () => {
    const result = calculateGPA([{ grade: "A", creditHours: -3 }]);
    expect(result).toEqual({
      success: false,
      error: "NEGATIVE_VALUE",
      message: "Credit hours cannot be negative.",
    });
  });

  it("rejects an unknown grade letter (E)", () => {
    const result = calculateGPA([
      { grade: "A", creditHours: 3 },
      { grade: "E", creditHours: 3 },
    ]);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe("INVALID_INPUT");
      expect(result.message).toContain("E");
    }
  });

  it("rejects A+ because it is not on the scale", () => {
    const result = calculateGPA([{ grade: "A+", creditHours: 3 }]);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("INVALID_INPUT");
  });

  it("rejects a blank grade", () => {
    const result = calculateGPA([{ grade: "  ", creditHours: 3 }]);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("INVALID_INPUT");
  });

  it("never throws for bad input", () => {
    expect(() => calculateGPA([])).not.toThrow();
    expect(() => calculateGPA([{ grade: "E", creditHours: -1 }])).not.toThrow();
    expect(() => calculateGPA([{ grade: "A", creditHours: Number.NaN }])).not.toThrow();
  });
});

describe("calculateCGPA", () => {
  it("computes CGPA across two equal-credit semesters: 3.25", () => {
    // By hand: sem 1: 3.5 x 15 = 52.5 points; sem 2: 3.0 x 15 = 45 points.
    // Total = 97.5 points over 30 credits: 97.5 / 30 = 3.25.
    const result = calculateCGPA([
      { gpa: 3.5, credits: 15 },
      { gpa: 3.0, credits: 15 },
    ]);
    expect(result).toEqual({
      success: true,
      data: { cgpa: 3.25, totalCredits: 30 },
    });
  });

  it("weights semesters by credits: 4.0 (12cr) + 3.0 (18cr) = 3.4", () => {
    // By hand: 4.0 x 12 = 48 points; 3.0 x 18 = 54 points.
    // Total = 102 points over 30 credits: 102 / 30 = 3.4.
    // (A plain average of the two GPAs would wrongly give 3.5.)
    const result = calculateCGPA([
      { gpa: 4.0, credits: 12 },
      { gpa: 3.0, credits: 18 },
    ]);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.cgpa).toBe(3.4);
  });

  it("handles a single semester (CGPA equals that semester GPA)", () => {
    const result = calculateCGPA([{ gpa: 3.42, credits: 17 }]);
    expect(result).toEqual({
      success: true,
      data: { cgpa: 3.42, totalCredits: 17 },
    });
  });

  it("rejects an empty semester list", () => {
    const result = calculateCGPA([]);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("INVALID_INPUT");
  });

  it("rejects zero semester credits", () => {
    const result = calculateCGPA([
      { gpa: 3.5, credits: 15 },
      { gpa: 3.0, credits: 0 },
    ]);
    expect(result).toEqual({
      success: false,
      error: "ZERO_NOT_ALLOWED",
      message: "Semester credits must be greater than zero.",
    });
  });

  it("rejects negative semester credits", () => {
    const result = calculateCGPA([{ gpa: 3.5, credits: -15 }]);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("NEGATIVE_VALUE");
  });

  it("rejects a semester GPA above 4.0", () => {
    const result = calculateCGPA([{ gpa: 4.5, credits: 15 }]);
    expect(result).toEqual({
      success: false,
      error: "OUT_OF_RANGE",
      message: "Semester GPA must be between 0 and 4.0.",
    });
  });

  it("rejects a negative semester GPA", () => {
    const result = calculateCGPA([{ gpa: -1, credits: 15 }]);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBe("NEGATIVE_VALUE");
  });

  it("never throws for bad input", () => {
    expect(() => calculateCGPA([])).not.toThrow();
    expect(() => calculateCGPA([{ gpa: 5, credits: 0 }])).not.toThrow();
  });
});
