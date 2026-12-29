import { z } from "zod";
import { optionalNumericField as numericField } from "./numeric-field";

/**
 * Same format-level validation pattern as src/lib/validation/ohms-law.ts:
 * converts an empty string to "not yet filled in" (undefined), and only
 * checks "is this a real, finite number?" Domain rules (negative/zero)
 * live in src/calculations/power.ts.
 */

export const powerFormSchema = z.object({
  voltage: numericField,
  current: numericField,
  resistance: numericField,
});

export type PowerFormValues = z.infer<typeof powerFormSchema>;
