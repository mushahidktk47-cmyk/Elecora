import { z } from "zod";
import { requiredNumericField } from "./numeric-field";

/**
 * Format-only validation. Domain rules (valid colors per band position,
 * positive resistance, supported tolerance for reverse lookup) live in
 * src/calculations/resistor-color-code/resistor-color-code.ts.
 */
export const decodeFormSchema = z.object({
  mode: z.literal("decode"),
  bandCount: z.union([z.literal(4), z.literal(5)]),
  colors: z.array(z.string()),
});

export const reverseLookupFormSchema = z.object({
  mode: z.literal("reverse-lookup"),
  targetResistance: requiredNumericField,
  toleranceColor: z.string(),
  bandCount: z.union([z.literal(4), z.literal(5)]),
});

export const resistorColorCodeFormSchema = z.discriminatedUnion("mode", [
  decodeFormSchema,
  reverseLookupFormSchema,
]);

export type ResistorColorCodeFormValues = z.infer<typeof resistorColorCodeFormSchema>;
