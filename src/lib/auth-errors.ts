import {
  ACCOUNT_BLOCKED_CODE,
  NAME_MAX_LENGTH,
  NAME_REQUIRED_CODE,
  NAME_TOO_LONG_CODE,
  PASSWORD_CHANGE_FORBIDDEN_CODE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "#/lib/auth-constants";
import { m } from "#/paraglide/messages";

/*===== Types =====*/
type AuthErrorLike = { code?: string | undefined; status: number };

/*===== Mapping =====*/
/**
 * Translates a Better-Auth client error into a message, in the page's locale, that says what to do next. Better-Auth
 * answers with codes, not text the page could show. Unknown errors become a general message, so the person always sees
 * something actionable.
 */
export function describeAuthError(error: AuthErrorLike): string {
  switch (error.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return m.auth_error_invalid_credentials();
    case ACCOUNT_BLOCKED_CODE:
      return m.auth_error_account_blocked();
    case NAME_REQUIRED_CODE:
      return m.auth_form_name_required();
    case NAME_TOO_LONG_CODE:
      return m.auth_form_name_too_long({ max: NAME_MAX_LENGTH });
    case "INVALID_PASSWORD":
      return m.password_error_current_wrong();
    case "PASSWORD_TOO_SHORT":
      return m.password_form_too_short({ min: PASSWORD_MIN_LENGTH });
    case "PASSWORD_TOO_LONG":
      return m.password_form_too_long({ max: PASSWORD_MAX_LENGTH });
    case PASSWORD_CHANGE_FORBIDDEN_CODE:
      return m.password_error_forbidden();
    case "UNAUTHORIZED":
      return m.password_error_signed_out();
  }
  if (error.status === 429) return m.common_rate_limited();
  return m.auth_error_unknown();
}
