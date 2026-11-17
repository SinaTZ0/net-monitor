import { z } from "zod";

import { toLatinDigits } from "#/lib/digits";
import { AREA_KINDS } from "#/lib/network-constants";
import { placeNameSchema } from "#/orpc/building/validation";
import { m } from "#/paraglide/messages";

/*===== Floor Form =====*/
// The API's name rules (`validation.ts`), so a mistake shows next to its field before any request. The level is text,
// as typed: on a Persian keyboard its digits are Persian.

export const floorFormSchema = z.object({
  name: z.string(),
  level: z.string(),
  kind: z.enum(AREA_KINDS),
});

export type FloorFormValues = z.infer<typeof floorFormSchema>;

/** The lowest and highest level the API takes (`building.createArea`). */
const LEVEL_MIN = -100;
const LEVEL_MAX = 1000;

/** The level typed, as a whole number in the API's range, or null when it isn't one. */
export function parseLevel(value: string): number | null {
  // Persian numbers come formatted with direction marks and a true minus sign (`formatNumber(-1)`).
  const text = toLatinDigits(value)
    .replace(/[\u200e\u200f\u061c]/g, "")
    .trim()
    .replace(/^[−–]/, "-");
  if (!/^-?\d+$/.test(text)) return null;
  const level = Number(text);
  return level >= LEVEL_MIN && level <= LEVEL_MAX ? level : null;
}

export const floorFormCheck = floorFormSchema.superRefine((values, context) => {
  const parsed = placeNameSchema.safeParse(values);
  for (const issue of parsed.error?.issues ?? []) {
    context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
  if (parseLevel(values.level) === null) {
    context.addIssue({ code: "custom", path: ["level"], message: m.floor_error_level() });
  }
});
