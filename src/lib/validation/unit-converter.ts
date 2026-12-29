import { z } from "zod";
import { requiredNumericField } from "./numeric-field";

export const unitConverterFormSchema = z.object({
  quantity: z.enum([
    "voltage",
    "current",
    "resistance",
    "power",
    "frequency",
    "capacitance",
    "inductance",
  ]),
  value: requiredNumericField,
  sourcePrefix: z.enum(["p", "n", "u", "m", "base", "k", "M", "G"]),
});

export type UnitConverterFormValues = z.infer<typeof unitConverterFormSchema>;
