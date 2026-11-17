import { shortPortName } from "#/lib/port-names";

/*===== MAC Tables =====*/
// What the hub finder reads from a switch (PLAN.md 3.12, item 2) and how it judges a port, kept pure so both are tested
// against text: `show mac address-table dynamic` parsed into entries, and a port with more than one MAC sorted into a
// likely hub or one of the usual false alarms.

export type MacEntry = { vlan: number; mac: string; port: string };

/**
 * One entry line, as IOS 12.2–15.x and IOS-XE print it:
 * `  185    0050.5689.1234    DYNAMIC     Gi0/23`. Some platforms put a `*` or a flag column in front; both are
 * allowed. Lines of other kinds (headers, `Total Mac Addresses…`, `STATIC` and `CPU` entries) don't match.
 */
const ENTRY = /^\s*\*?\s*(\d{1,4})\s+([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4})\s+dynamic\s+(?:\S+\s+)*?(\S+)\s*$/i;

/** The dynamic entries of `show mac address-table dynamic`, port names short (`Gi0/7`), MACs in lower case. */
export function parseMacTable(output: string): MacEntry[] {
  const entries: MacEntry[] = [];
  for (const line of output.split(/\r?\n/)) {
    const found = ENTRY.exec(line);
    if (!found) continue;
    entries.push({ vlan: Number(found[1]), mac: found[2].toLowerCase(), port: shortPortName(found[3]) });
  }
  return entries;
}

/** The entries by port, each port's MACs in the order the switch listed them. */
export function groupByPort(entries: MacEntry[]): Map<string, { vlan: number; mac: string }[]> {
  const ports = new Map<string, { vlan: number; mac: string }[]>();
  for (const { port, vlan, mac } of entries) {
    const list = ports.get(port) ?? [];
    list.push({ vlan, mac });
    ports.set(port, list);
  }
  return ports;
}

/*===== Judging a Port =====*/

/**
 * The first three bytes of the virtual NICs that hypervisors make up: VMware (three blocks), VirtualBox, Hyper-V,
 * QEMU/KVM, Parallels and Xen. A PC running virtual machines shows one of these beside its own MAC.
 */
const VIRTUAL_OUIS = ["0050.56", "000c.29", "0005.69", "0800.27", "0015.5d", "5254.00", "001c.42", "0016.3e"];

export const isVirtualMac = (mac: string) => VIRTUAL_OUIS.some((prefix) => mac.startsWith(prefix));

/**
 * What a port with more than one MAC most likely has behind it:
 * - `hub`: an unmanaged switch or hub under a desk, the thing the tool looks for;
 * - `phone`: an IP phone with a PC plugged into it (one MAC in the voice VLAN, at most one in the data VLAN);
 * - `vms`: one PC running virtual machines (every MAC but one is a hypervisor's);
 * - `ap`: a wireless access point, whose clients' MACs show on its port (from the map's AP links and CDP).
 */
export const HUB_KINDS = ["hub", "phone", "vms", "ap"] as const;
export type HubKind = (typeof HUB_KINDS)[number];

/**
 * Judges a port from its MACs and what the archived config and the map say about it.
 *
 * The voice VLAN is the port's `switchport voice vlan`, or, without one known, the second of exactly two VLANs when
 * the access VLAN is known: an access port learns MACs only in those two. Two MACs in two VLANs with neither known is
 * a phone too: nothing else puts two VLANs on an access port.
 */
export function judgePort({
  macs,
  accessVlan,
  voiceVlan,
  isAp,
}: {
  macs: { vlan: number; mac: string }[];
  accessVlan: number | undefined;
  voiceVlan: number | undefined;
  isAp: boolean;
}): HubKind {
  if (isAp) return "ap";
  const vlans = new Set(macs.map((entry) => entry.vlan));
  let voice = voiceVlan;
  if (voice === undefined && vlans.size === 2 && accessVlan !== undefined && vlans.has(accessVlan)) {
    voice = [...vlans].find((vlan) => vlan !== accessVlan);
  }
  if (voice === undefined && vlans.size === 2 && macs.length === 2) return "phone";

  const data = voice === undefined ? macs : macs.filter((entry) => entry.vlan !== voice);
  if (data.length <= 1) return "phone";
  if (data.filter((entry) => !isVirtualMac(entry.mac)).length <= 1) return "vms";
  return "hub";
}
