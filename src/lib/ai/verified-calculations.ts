/**
 * Verified calculations in the AI Copilot (P1+P5).
 *
 * The badge a message shows is driven ONLY by the tool-call record
 * stored server-side on the ai_messages row — never by the model's
 * words. The route persists each call as
 * `{ name, args, ok, result, error? }`, and `calculate` results carry
 * `{ calculator, slug, inputs, result: { value|total, unit, formulaUsed } }`
 * (see src/lib/ai/tools.ts).
 *
 * Rules, fail-closed:
 * - A "calculate" call with `ok: true` and a numeric result, a unit
 *   and a formula is verified — the badge shows its value, unit,
 *   formula and the inputs used.
 * - A "calculate" call with `ok: false` is a failed calculation — it
 *   shows a distinct failure state, never the success badge.
 * - Anything else — no tool call at all, a non-calculate tool, or an
 *   old stored row that has no `ok` status — gets NO verification
 *   badge. Plain AI prose is labelled as an explanation, not a
 *   verified calculation.
 *
 * This file is pure TypeScript (no React, no Next.js) so the status
 * derivation is unit-testable on its own.
 */

export interface VerifiedCalculation {
  calculator: string;
  slug: string;
  /** The numeric result — `value` for most calculators, `total` for series/parallel resistance. */
  value: number;
  unit: string;
  formula: string;
  /** The validated inputs the calculation actually used. */
  inputs: Record<string, unknown>;
  /** Optional extra label from the calculator (e.g. "Real Power"). */
  label?: string;
}

export interface FailedCalculation {
  error: string;
}

export interface CalculationStatus {
  verified: VerifiedCalculation[];
  failed: FailedCalculation[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Extract one verified calculation from a stored successful `calculate` call, or null. */
function toVerifiedCalculation(entry: Record<string, unknown>): VerifiedCalculation | null {
  if (entry.ok !== true) return null;
  if (!isRecord(entry.result)) return null;
  const stored = entry.result;
  const result = stored.result;
  if (!isRecord(result)) return null;
  // Series/parallel resistance report `total`; the rest report `value`.
  const value = result.value ?? result.total;
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (typeof result.unit !== "string" || typeof result.formulaUsed !== "string") return null;
  const label = typeof result.label === "string" ? result.label : undefined;
  return {
    calculator: typeof stored.calculator === "string" ? stored.calculator : "Calculator",
    slug: typeof stored.slug === "string" ? stored.slug : "",
    value,
    unit: result.unit,
    formula: result.formulaUsed,
    inputs: isRecord(stored.inputs) ? stored.inputs : {},
    ...(label ? { label } : {}),
  };
}

/**
 * Derive what verification state a message's stored tool calls give.
 * Accepts the raw `tool_calls` JSON from an ai_messages row (or the
 * `toolCalls` array the /api/copilot response returns) — anything
 * malformed simply yields no verified calculations.
 */
export function deriveCalculationStatus(toolCalls: unknown): CalculationStatus {
  const status: CalculationStatus = { verified: [], failed: [] };
  if (!Array.isArray(toolCalls)) return status;
  for (const entry of toolCalls) {
    if (!isRecord(entry) || entry.name !== "calculate") continue;
    if (entry.ok === false) {
      status.failed.push({
        error:
          typeof entry.error === "string" && entry.error.trim() !== ""
            ? entry.error
            : "The calculation could not be run.",
      });
      continue;
    }
    const verified = toVerifiedCalculation(entry);
    if (verified) status.verified.push(verified);
    // A calculate call with no `ok` status (an older stored row) or a
    // malformed result is ignored: without a stored success it must
    // never be shown as verified.
  }
  return status;
}

/** One input value rendered for display: numbers as-is, arrays joined with ", ". */
function formatInputValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ");
  return String(value);
}

/**
 * Render the inputs used as a short readable list, e.g.
 * "voltage = 12, current = 3" or "resistances = 10, 20, 30".
 * Returns "" when there are no inputs to show.
 */
export function formatCalculationInputs(inputs: Record<string, unknown>): string {
  return Object.entries(inputs)
    .map(([key, value]) => `${key} = ${formatInputValue(value)}`)
    .join(", ");
}
