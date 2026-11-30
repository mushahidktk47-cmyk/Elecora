"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calculateGPA, calculateCGPA, GRADE_POINTS } from "@/calculations/gpa";

/**
 * GPA and CGPA calculators (Stage 2, Student Hub).
 *
 * Pure client-side use of the deterministic functions in
 * src/calculations/gpa.ts — the same functions the tests verify.
 * Nothing is saved: these are planning tools, not academic records.
 */

const GRADES = Object.keys(GRADE_POINTS);

export function GpaCalculator() {
  const [rows, setRows] = useState<{ grade: string; creditHours: string }[]>([
    { grade: "A", creditHours: "3" },
    { grade: "B", creditHours: "3" },
  ]);
  const [result, setResult] = useState<string | null>(null);

  function calculate() {
    const outcome = calculateGPA(
      rows.map((row) => ({ grade: row.grade, creditHours: Number(row.creditHours) }))
    );
    setResult(
      outcome.success
        ? `GPA ${outcome.data.gpa} · ${outcome.data.totalCredits} credit hours · ${outcome.data.totalPoints} grade points`
        : `Could not calculate: ${outcome.message}`
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`gpa-grade-${index}`}>Grade</Label>
            <select
              id={`gpa-grade-${index}`}
              value={row.grade}
              onChange={(e) =>
                setRows((prev) => prev.map((r, i) => (i === index ? { ...r, grade: e.target.value } : r)))
              }
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs outline-none"
            >
              {GRADES.map((grade) => (
                <option key={grade} value={grade}>
                  {grade} ({GRADE_POINTS[grade]})
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`gpa-credits-${index}`}>Credit hours</Label>
            <Input
              id={`gpa-credits-${index}`}
              type="number"
              min={0}
              step={0.5}
              value={row.creditHours}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === index ? { ...r, creditHours: e.target.value } : r))
                )
              }
            />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRows((prev) => [...prev, { grade: "A", creditHours: "3" }])}
        >
          Add course
        </Button>
        {rows.length > 1 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows((prev) => prev.slice(0, -1))}>
            Remove last
          </Button>
        ) : null}
        <Button type="button" size="sm" onClick={calculate}>
          Calculate GPA
        </Button>
      </div>
      {result ? <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm font-semibold">{result}</p> : null}
    </div>
  );
}

export function CgpaCalculator() {
  const [rows, setRows] = useState<{ gpa: string; credits: string }[]>([
    { gpa: "3.5", credits: "15" },
    { gpa: "3.0", credits: "15" },
  ]);
  const [result, setResult] = useState<string | null>(null);

  function calculate() {
    const outcome = calculateCGPA(
      rows.map((row) => ({ gpa: Number(row.gpa), credits: Number(row.credits) }))
    );
    setResult(
      outcome.success
        ? `CGPA ${outcome.data.cgpa} · ${outcome.data.totalCredits} credit hours in total`
        : `Could not calculate: ${outcome.message}`
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {rows.map((row, index) => (
        <div key={index} className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`cgpa-gpa-${index}`}>Semester GPA</Label>
            <Input
              id={`cgpa-gpa-${index}`}
              type="number"
              min={0}
              max={4}
              step={0.01}
              value={row.gpa}
              onChange={(e) =>
                setRows((prev) => prev.map((r, i) => (i === index ? { ...r, gpa: e.target.value } : r)))
              }
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`cgpa-credits-${index}`}>Credit hours</Label>
            <Input
              id={`cgpa-credits-${index}`}
              type="number"
              min={0}
              step={0.5}
              value={row.credits}
              onChange={(e) =>
                setRows((prev) =>
                  prev.map((r, i) => (i === index ? { ...r, credits: e.target.value } : r))
                )
              }
            />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setRows((prev) => [...prev, { gpa: "3.0", credits: "15" }])}
        >
          Add semester
        </Button>
        {rows.length > 1 ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows((prev) => prev.slice(0, -1))}>
            Remove last
          </Button>
        ) : null}
        <Button type="button" size="sm" onClick={calculate}>
          Calculate CGPA
        </Button>
      </div>
      {result ? <p className="rounded-md bg-muted px-3 py-2 font-mono text-sm font-semibold">{result}</p> : null}
    </div>
  );
}
