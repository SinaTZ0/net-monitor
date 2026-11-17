import { z } from "zod";

import { DEVICE_KINDS, kindNeedsSetup } from "#/lib/network-constants";
import { deviceFieldsSchema } from "#/orpc/device/validation";
import { m } from "#/paraglide/messages";

/*===== Device Form =====*/
// The API's own field rules (`validation.ts`), so a mistake shows next to its field before any request. The choices
// are ids as text, `""` for none: what a select holds.
export const deviceFormSchema = z.object({
  name: z.string(),
  mgmtIp: z.string(),
  model: z.string(),
  kind: z.enum(DEVICE_KINDS),
  buildingId: z.string(),
  areaId: z.string(),
  parentDeviceId: z.string(),
});

export type DeviceFormValues = z.infer<typeof deviceFormSchema>;

/**
 * The form's checks: the free text by the API's rules, the choices as they are. A switch or core may go without a
 * name, which "Add" reads from the switch; "Add without activating" without one is refused by the API.
 */
export const deviceFormCheck = deviceFormSchema.superRefine((values, context) => {
  const parsed = deviceFieldsSchema.safeParse(values);
  for (const issue of parsed.error?.issues ?? []) {
    context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
  if (values.name.trim() === "" && !kindNeedsSetup(values.kind)) {
    context.addIssue({ code: "custom", path: ["name"], message: m.device_error_name_required() });
  }
});
