/*===== Unique Violation =====*/
/**
 * Whether a database error is Postgres's unique violation (23505): a row taken between a service's check and its
 * write. Drizzle wraps the driver's error in `cause`; a raw driver error carries the code itself.
 */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "cause" in error
    ? (error.cause as { code?: string } | undefined)?.code === "23505"
    : (error as { code?: string } | null)?.code === "23505";
}
