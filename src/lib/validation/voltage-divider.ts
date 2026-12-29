import { z } from "zod";
import { requiredNumericField } from "./numeric-field";

/**
 * Unlike Ohm's Law/Power (where some fields are optional because the
 * user solves for whichever is missing), Voltage Divider always
 * requires all three inputs — it only ever solves for Vout.
 */

export const voltageDividerFormSchema = z.object({
  vin: requiredNumericField,
  r1: requiredNumericField,
  r2: requiredNumericField,
});

export type VoltageDividerFormValues = z.infer<typeof voltageDividerFormSchema>;
