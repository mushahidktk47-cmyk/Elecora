import type { CalculationResult } from "./types";

/**
 * GPA / CGPA calculators — pure deterministic functions.
 *
 * Framework-free like the other files in src/calculations/: this file
 * must never import React, Next.js, or any UI library.
 *
 * Grade-point scale (4.0 scale, as used at Sukkur IBA University):
 *   A = 4.0, A- = 3.7, B+ = 3.3, B = 3.0, B- = 2.7,
 *   C+ = 2.3, C = 2.0, C- = 1.7, D+ = 1.3, D = 1.0, F = 0
 *
 * Domain rules:
 * - Credit hours must be strictly greater than zero for every course
 *   (and every semester in a CGPA). Zero or negative credits are
 *   rejected, never silently skipped.
 * - Grade letters are matched case-insensitively after trimming
 *   ("a-", " B+ " are accepted); anything outside the scale above
 *   (e.g. "E", "A+") is rejected as an unknown grade.
 * - Empty course / semester lists are rejected.
 * - Results are rounded to 2 decimal places.
 * - Bad input returns a typed failure — never throws, never NaN.
 */

export const GRADE_POINTS: Readonly<Record<string, number>> = {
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
};

export interface GpaCourse {
  grade: string;
  creditHours: number;
}

export interface GpaSemester {
  gpa: number;
  credits: number;
}

export interface GpaResult {
  /** Semester GPA, rounded to 2 decimal places. */
  gpa: number;
  totalCredits: number;
  /** Sum of (grade points x credit hours) over all courses. */
  totalPoints: number;
}

export interface CgpaResult {
  /** Cumulative GPA, rounded to 2 decimal places. */
  cgpa: number;
  totalCredits: number;
}

/** Round to 2 decimal places. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function invalidInput(message: string): CalculationResult<never> {
  return { success: false, error: "INVALID_INPUT", message };
}

export function calculateGPA(courses: GpaCourse[]): CalculationResult<GpaResult> {
  if (!Array.isArray(courses) || courses.length === 0) {
    return invalidInput("Add at least one course to calculate a GPA.");
  }

  let totalCredits = 0;
  let totalPoints = 0;

  for (const course of courses) {
    if (typeof course.creditHours !== "number" || !Number.isFinite(course.creditHours)) {
      return invalidInput("Credit hours must be a number.");
    }
    if (course.creditHours < 0) {
      return {
        success: false,
        error: "NEGATIVE_VALUE",
        message: "Credit hours cannot be negative.",
      };
    }
    if (course.creditHours === 0) {
      return {
        success: false,
        error: "ZERO_NOT_ALLOWED",
        message: "Credit hours must be greater than zero.",
      };
    }

    const grade = typeof course.grade === "string" ? course.grade.trim().toUpperCase() : "";
    const points = GRADE_POINTS[grade];
    if (points === undefined) {
      return invalidInput(
        `Unknown grade "${course.grade}". Use a grade from A to F (A, A-, B+, B, B-, C+, C, C-, D+, D, F).`
      );
    }

    totalCredits += course.creditHours;
    totalPoints += points * course.creditHours;
  }

  return {
    success: true,
    data: {
      gpa: round2(totalPoints / totalCredits),
      totalCredits,
      totalPoints: round2(totalPoints),
    },
  };
}

export function calculateCGPA(semesters: GpaSemester[]): CalculationResult<CgpaResult> {
  if (!Array.isArray(semesters) || semesters.length === 0) {
    return invalidInput("Add at least one semester to calculate a CGPA.");
  }

  let totalCredits = 0;
  let totalPoints = 0;

  for (const semester of semesters) {
    if (typeof semester.credits !== "number" || !Number.isFinite(semester.credits)) {
      return invalidInput("Semester credits must be a number.");
    }
    if (semester.credits < 0) {
      return {
        success: false,
        error: "NEGATIVE_VALUE",
        message: "Semester credits cannot be negative.",
      };
    }
    if (semester.credits === 0) {
      return {
        success: false,
        error: "ZERO_NOT_ALLOWED",
        message: "Semester credits must be greater than zero.",
      };
    }

    if (typeof semester.gpa !== "number" || !Number.isFinite(semester.gpa)) {
      return invalidInput("Semester GPA must be a number.");
    }
    if (semester.gpa < 0) {
      return {
        success: false,
        error: "NEGATIVE_VALUE",
        message: "Semester GPA cannot be negative.",
      };
    }
    if (semester.gpa > 4.0) {
      return {
        success: false,
        error: "OUT_OF_RANGE",
        message: "Semester GPA must be between 0 and 4.0.",
      };
    }

    totalCredits += semester.credits;
    totalPoints += semester.gpa * semester.credits;
  }

  return {
    success: true,
    data: {
      cgpa: round2(totalPoints / totalCredits),
      totalCredits,
    },
  };
}
