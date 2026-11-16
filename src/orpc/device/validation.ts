import { z } from "zod";

import { toLatinDigits } from "#/lib/digits";
import { persianText } from "#/lib/persian-text";
import { m } from "#/paraglide/messages";

/*===== Device Fields =====*/
// Domain rules for a device an admin adds. Messages surface as field errors, so each is a function zod calls in the
// request's locale. The address is typed on a Persian keyboard as often as not, so its digits are made Latin first.

export const DEVICE_NAME_MAX_LENGTH = 100;

export const deviceFieldsSchema = z.object({
  name: persianText()
    .min(1, { error: () => m.device_error_name_required() })
    .max(DEVICE_NAME_MAX_LENGTH, { error: () => m.device_error_name_too_long({ max: DEVICE_NAME_MAX_LENGTH }) }),
  mgmtIp: z
    .string()
    .transform((value) => toLatinDigits(value).trim())
    .pipe(z.ipv4({ error: () => m.device_error_ip_invalid() })),
  model: persianText()
    .max(DEVICE_NAME_MAX_LENGTH, { error: () => m.device_error_model_too_long({ max: DEVICE_NAME_MAX_LENGTH }) })
    .transform((value) => value || null),
});
