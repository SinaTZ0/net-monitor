import type { UserRole } from "#/lib/user-constants";

/*===== Auth Constants =====*/
// Browser-safe values shared by the auth server (`auth.server.ts`) and the forms that call it.

/** The longest display name, after normalization. The server checks it whenever a name is set. */
export const NAME_MAX_LENGTH = 60;

/** Error code returned by the sign-in hook for a blocked account. */
export const ACCOUNT_BLOCKED_CODE = "ACCOUNT_BLOCKED";

/** Error codes returned by the update-user hook for a display name that is empty or too long. */
export const NAME_REQUIRED_CODE = "NAME_REQUIRED";
export const NAME_TOO_LONG_CODE = "NAME_TOO_LONG";

/** Password bounds, set on Better-Auth (`auth.server.ts`) and checked by the change-password form. */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/**
 * The roles that may change their own password. Admins only for now; the server refuses the rest
 * (`PASSWORD_CHANGE_FORBIDDEN_CODE`) and the account menu hides the item from them.
 */
export const PASSWORD_CHANGE_ROLES: readonly UserRole[] = ["admin"];

/** Error code returned by the change-password hook for a role that may not change its password. */
export const PASSWORD_CHANGE_FORBIDDEN_CODE = "PASSWORD_CHANGE_FORBIDDEN";
