import { z } from "zod";
import { optionalNumericField as numericField } from "./numeric-field";

/**
 * Format-level validation for a single numeric form field: converts the
 * raw string from an <input type="number"> into a number, treating an
 * empty string as "not yet filled in" (undefined) rather than an error.
 *
 * This layer only checks "is this a real, finite number?" — it does NOT
 * enforce domain rules like "resistance must be positive." Those rules
 * live in the pure calculation function (src/calculations/ohms-law.ts),
 * since they're engineering rules, not input-format rules.
 */

export const ohmsLawFormSchema = z.object({
  voltage: numericField,
  current: numericField,
  resistance: numericField,
});

export type OhmsLawFormValues = z.infer<typeof ohmsLawFormSchema>;
