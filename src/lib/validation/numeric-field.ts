import { z } from "zod";

/**
 * Shared format-level numeric field for calculator forms.
 *
 * Accepts the raw string from an <input type="number">, an already
 * parsed number, or undefined (blank / not yet filled in), and always
 * outputs `number | undefined`. Accepting numbers as well as strings
 * is deliberate: the client reports its parsed input to the Save
 * button, and the save server action re-validates that parsed input
 * against the same schema (src/lib/workspace/actions.ts). A
 * string-only schema rejects its own parsed output, which broke
 * every calculator save with "input is no longer valid" (found in
 * the P2 proof, 29 Dec 2026). Parsing must be idempotent:
 * schema.parse(schema.parse(formStrings)) must succeed and be equal.
 *
 * This layer only checks "is this a real, finite number?" Domain
 * rules (resistance must be positive, PF range, etc.) live in the
 * pure calculation functions in src/calculations/.
 */
export const optionalNumericField = z
  .union([z.string(), z.number()])
  .transform((val) =>
    typeof val === "string" && val.trim() === "" ? undefined : Number(val)
  )
  .refine((val) => val === undefined || Number.isFinite(val), {
    message: "Enter a valid number.",
  })
  // .optional() so a missing key (JSON round-trip drops undefined
  // values on the client → server save path) also parses.
  .optional();

export const requiredNumericField = z
  .union([z.string(), z.number()])
  .transform((val) =>
    typeof val === "string" && val.trim() === "" ? undefined : Number(val)
  )
  .refine((val): val is number => val !== undefined && Number.isFinite(val), {
    message: "Enter a valid number.",
  });
