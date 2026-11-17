/*===== ARP Tables =====*/
// What find a host reads from a core (PLAN.md 3.12, item 3): `show ip arp`, the IP each MAC has. Kept pure, so it is
// tested against text.

export type ArpEntry = {
  ip: string;
  /** Cisco's dotted form, lower case. */
  mac: string;
  /** As the core prints it (`Vlan10`); empty when the line has none. */
  interface: string;
  /** From a `VlanN` interface; null for a routed port. */
  vlan: number | null;
  /** The core's own address: IOS prints its age as `-`. */
  own: boolean;
};

/**
 * One entry line, as IOS 12.2–15.x and IOS-XE print it:
 * `Internet  192.168.0.24           12   0011.2233.4455  ARPA   Vlan1`. `Incomplete` entries (an ARP request no one
 * answered) have no MAC and don't match, nor do the header and other protocols.
 */
const ENTRY =
  /^\s*Internet\s+(\d{1,3}(?:\.\d{1,3}){3})\s+(-|\d+)\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})\s+\S+(?:\s+(\S+))?\s*$/i;

/** The entries of `show ip arp`, one per IP (the first if a table somehow lists one twice). */
export function parseArpTable(output: string): ArpEntry[] {
  const entries = new Map<string, ArpEntry>();
  for (const line of output.split(/\r?\n/)) {
    const found = ENTRY.exec(line);
    if (!found || entries.has(found[1])) continue;
    const name = found[4] ?? "";
    const vlan = /^Vl(?:an)?(\d{1,4})$/i.exec(name);
    entries.set(found[1], {
      ip: found[1],
      mac: found[3].toLowerCase(),
      interface: name,
      vlan: vlan ? Number(vlan[1]) : null,
      own: found[2] === "-",
    });
  }
  return [...entries.values()];
}
