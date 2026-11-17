import { z } from "zod";

import { toLatinDigits } from "#/lib/digits";
import { persianText } from "#/lib/persian-text";
import { ADDRESS_RANGE_MAX, rangeSize } from "#/orpc/device/address-range";
import { m } from "#/paraglide/messages";

/*===== Device Fields =====*/
// Domain rules for a device an admin adds. Messages surface as field errors, so each is a function zod calls in the
// request's locale. The address is typed on a Persian keyboard as often as not, so its digits are made Latin first.

export const DEVICE_NAME_MAX_LENGTH = 100;

const ipv4Address = () =>
  z
    .string()
    .transform((value) => toLatinDigits(value).trim())
    .pipe(z.ipv4({ error: () => m.device_error_ip_invalid() }));

// The name may be empty here: a switch added with the monitor's sign-in takes its own hostname. Whoever adds without
// a sign-in (an access point, a switch left waiting) requires it (`createDevice`, the form's check).
export const deviceFieldsSchema = z.object({
  name: persianText().max(DEVICE_NAME_MAX_LENGTH, {
    error: () => m.device_error_name_too_long({ max: DEVICE_NAME_MAX_LENGTH }),
  }),
  mgmtIp: ipv4Address(),
  model: persianText()
    .max(DEVICE_NAME_MAX_LENGTH, { error: () => m.device_error_model_too_long({ max: DEVICE_NAME_MAX_LENGTH }) })
    .transform((value) => value || null),
});

/*===== Address Range =====*/
/** A range of switches to add: two addresses, the first not after the last, at most `ADDRESS_RANGE_MAX` of them. */
export const addressRangeSchema = z.object({ from: ipv4Address(), to: ipv4Address() }).superRefine((range, context) => {
  const size = rangeSize(range);
  if (size < 1) context.addIssue({ code: "custom", path: ["to"], message: m.device_range_error_order() });
  else if (size > ADDRESS_RANGE_MAX) {
    context.addIssue({
      code: "custom",
      path: ["to"],
      message: m.device_range_error_too_many({ max: ADDRESS_RANGE_MAX }),
    });
  }
});
