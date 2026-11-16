/*===== User Constants =====*/
// Browser-safe values shared by auth, the seed and the route guards. Stored as plain text (see `src/db/schema.ts`), so
// adding a role is a code change, not a migration.

/**
 * `viewer` sees the maps, events and configs; `admin` also edits devices, notifications and users. There is no public
 * sign-up: an admin (or the seed) creates every account, and only server code sets the role.
 */
export const USER_ROLES = ["viewer", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Blocked users can't use the API, and their sessions are revoked when a guarded page sees them. */
export const USER_STATUSES = ["active", "blocked"] as const;

export type UserStatus = (typeof USER_STATUSES)[number];
