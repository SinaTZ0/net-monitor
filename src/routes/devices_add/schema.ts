import { z } from "zod";

import { addressRangeSchema } from "#/orpc/device/validation";

/*===== Range Form =====*/
// The API's own range rules (`validation.ts`), so a mistake shows next to its field before anything is tried.
export const rangeFormSchema = z.object({ from: z.string(), to: z.string() });

export type RangeFormValues = z.infer<typeof rangeFormSchema>;

export const rangeFormCheck = rangeFormSchema.superRefine((values, context) => {
  const parsed = addressRangeSchema.safeParse(values);
  for (const issue of parsed.error?.issues ?? []) {
    context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});
