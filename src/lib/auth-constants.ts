/*===== Auth Constants =====*/
// Browser-safe values shared by the auth server (`auth.server.ts`) and the forms that call it.

/** The longest display name, after normalization. The server checks it whenever a name is set. */
export const NAME_MAX_LENGTH = 60;

/** Error code returned by the sign-in hook for a blocked account. */
export const ACCOUNT_BLOCKED_CODE = "ACCOUNT_BLOCKED";

/** Error codes returned by the update-user hook for a display name that is empty or too long. */
export const NAME_REQUIRED_CODE = "NAME_REQUIRED";
export const NAME_TOO_LONG_CODE = "NAME_TOO_LONG";
