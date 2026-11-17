import { z } from "zod";

import { persianText } from "#/lib/persian-text";
import { m } from "#/paraglide/messages";

/*===== Place Names =====*/
// A building's or floor's name, as the map and every list shows it. Messages surface as field errors, so each is a
// function zod calls in the request's locale.

export const PLACE_NAME_MAX_LENGTH = 60;

export const placeNameSchema = z.object({
  name: persianText()
    .min(1, { error: () => m.place_error_name_required() })
    .max(PLACE_NAME_MAX_LENGTH, { error: () => m.place_error_name_too_long({ max: PLACE_NAME_MAX_LENGTH }) }),
});
