/*===== Host Queries =====*/
// What a person types on find a host (PLAN.md 3.12, item 3), read the same way on the server and in the page: a MAC in
// any of the forms tools and stickers print it, a part of one, or an IPv4 address. Kept pure, so it is tested as text.

/** The fewest hex digits a part of a MAC may have: fewer match half the network. */
export const HOST_PARTIAL_MIN_DIGITS = 4;

export type HostQuery =
  /** A whole MAC, in Cisco's dotted form (`aabb.ccdd.eeff`). */
  | { kind: "mac"; mac: string }
  /** A part of one, as hex digits without separators (`eeff`, `ddeeff`). */
  | { kind: "partial"; digits: string }
  | { kind: "ip"; ip: string }
  /** Empty, or neither of the above. */
  | { kind: "invalid" };

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
/** The separators MACs are written with: `aa:bb`, `aa-bb`, `aabb.ccdd`, and spaces from a copy. */
const SEPARATORS = /[\s.:-]/g;

/** `aabbccddeeff` → `aabb.ccdd.eeff`. */
export const dottedMac = (digits: string) => `${digits.slice(0, 4)}.${digits.slice(4, 8)}.${digits.slice(8, 12)}`;

/**
 * Reads a query: an IPv4 address (each part 0–255) first, since `10.20.8.15` would also pass as hex digits; then a MAC,
 * upper or lower case, with `:`, `-`, `.` or no separators; then a part of one with at least
 * `HOST_PARTIAL_MIN_DIGITS` hex digits.
 */
export function parseHostQuery(text: string): HostQuery {
  const trimmed = text.trim();
  const ip = IPV4.exec(trimmed);
  if (ip) {
    const parts = ip.slice(1).map(Number);
    return parts.every((part) => part <= 255) ? { kind: "ip", ip: parts.join(".") } : { kind: "invalid" };
  }
  const digits = trimmed.replace(SEPARATORS, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(digits)) return { kind: "invalid" };
  if (digits.length === 12) return { kind: "mac", mac: dottedMac(digits) };
  if (digits.length >= HOST_PARTIAL_MIN_DIGITS && digits.length < 12) return { kind: "partial", digits };
  return { kind: "invalid" };
}
