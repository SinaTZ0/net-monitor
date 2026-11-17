/*===== Address Ranges =====*/
// A range of IPv4 addresses an admin gives to add the switches in it (`device.addRange`). Plain arithmetic on checked
// addresses, shared by the form (to count them) and the service (to walk them).

/** Most addresses one range may hold: a /24. Each that answers costs SSH sign-ins. */
export const ADDRESS_RANGE_MAX = 256;

/** A dotted IPv4 address as a number (`192.168.0.1` → 3232235521); the address must already be valid. */
export const ipv4ToNumber = (address: string) =>
  address.split(".").reduce((total, part) => total * 256 + Number(part), 0);

export const numberToIpv4 = (value: number) =>
  [24, 16, 8, 0].map((shift) => Math.floor(value / 2 ** shift) % 256).join(".");

/** How many addresses `from` to `to` holds, both included; zero or less when `to` comes first. */
export const rangeSize = ({ from, to }: { from: string; to: string }) => ipv4ToNumber(to) - ipv4ToNumber(from) + 1;

/** Every address from `from` to `to`, both included, in order; empty when `to` comes first. */
export function addressesBetween({ from, to }: { from: string; to: string }): string[] {
  const start = ipv4ToNumber(from);
  return Array.from({ length: Math.max(0, rangeSize({ from, to })) }, (_, index) => numberToIpv4(start + index));
}
