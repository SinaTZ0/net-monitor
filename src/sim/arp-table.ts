import { createHash } from "node:crypto";

import { simAccessMacs } from "#/sim/mac-table";
import type { SimPlug } from "#/sim/network";

/*===== Simulated ARP Tables =====*/
// What a simulated core answers to `show ip arp` (PLAN.md 6), for find a host and the IP-conflicts tool: an IP for
// every MAC its switches print on access ports (`src/sim/mac-table.ts`), the same on every read, plus the management
// addresses of the devices under it and its own addresses. `pnpm sim dupip` makes two machines share one IP: the IP's
// MAC alternates between them from one read to the next.
//
// The address plan is made up: VLAN 1 is the core's management /24; any other VLAN v is the /22 at `A.B.(4·(v mod 64))`
// of the core's /16, its gateway the `.1` there.

/** A number from 0 to 2³²−1, the same for the same text. */
const hashOf = (text: string) => createHash("sha1").update(text).digest().readUInt32BE(0);

/** `prefix` + bytes from the seed, in Cisco's dotted form. */
function macOf(prefix: string, seed: string): string {
  const hex = createHash("sha1").update(seed).digest("hex");
  const digits = (prefix.replace(".", "") + hex).slice(0, 12);
  return `${digits.slice(0, 4)}.${digits.slice(4, 8)}.${digits.slice(8, 12)}`;
}

/** Cisco switches' own MACs; the machine `dupip` adds behind a shared IP (a Dell). */
const SWITCH_PREFIX = "001b.d4";
const INTRUDER_PREFIX = "b8ca.3a";

const toNumber = (ip: string) => ip.split(".").reduce((sum, part) => sum * 256 + Number(part), 0);
const toIp = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join(".");

type Subnet = { vlan: number; base: number; size: number; gateway: number };

/** The subnet of a VLAN under the core at `coreIp`. */
function subnetOf({ coreIp, vlan }: { coreIp: string; vlan: number }): Subnet {
  const core = toNumber(coreIp);
  if (vlan === 1) {
    const base = core - (core % 256);
    return { vlan, base, size: 256, gateway: core };
  }
  const base = core - (core % 65_536) + 4 * (vlan % 64) * 256;
  return { vlan, base, size: 1024, gateway: base + 1 };
}

type Row = { ip: number; mac: string; vlan: number; own: boolean };

/** Each run of reads, per core: `dupip` alternates by it. Kept in the collector's memory, gone on its restart. */
const readCounts = new Map<string, number>();

/** Counts a read of the core's ARP table, returning the count before it (0 for the first). */
export function nextSimArpRead(core: string): number {
  const count = readCounts.get(core) ?? 0;
  readCounts.set(core, count + 1);
  return count;
}

/**
 * `show ip arp` as a core on IOS 15 prints it.
 *
 * @param switches The switches and cores under this core (itself included), with their configs, whose access-port
 *   MACs get IPs.
 * @param others The other devices under it (access points, printers): their management addresses only.
 * @param duplicates IPs `pnpm sim dupip` turned on; each one in the core's /16 alternates between two MACs by `read`.
 */
export function simArpTable({
  core,
  switches,
  others,
  plugs,
  duplicates,
  read,
}: {
  core: { name: string; address: string };
  switches: { name: string; address: string; config: string }[];
  others: { name: string; address: string }[];
  plugs: SimPlug[];
  duplicates: string[];
  read: number;
}): string {
  const coreMac = macOf(SWITCH_PREFIX, core.name);
  const subnets = new Map<number, Subnet>();
  const subnet = (vlan: number) => {
    const known = subnets.get(vlan) ?? subnetOf({ coreIp: core.address, vlan });
    subnets.set(vlan, known);
    return known;
  };
  const used = new Set<number>([toNumber(core.address)]);
  const rows: Row[] = [];

  /*------ Management Addresses ------*/
  for (const entry of [...switches, ...others]) {
    if (entry.address === core.address) continue;
    const ip = toNumber(entry.address);
    used.add(ip);
    rows.push({ ip, mac: macOf(SWITCH_PREFIX, entry.name), vlan: 1, own: false });
  }

  /*------ Hosts on Access Ports ------*/
  // In a fixed order, so each host lands on the same address every read; a taken address moves it to the next free one.
  const hosts = switches
    .flatMap((entry) => simAccessMacs({ name: entry.name, config: entry.config, plugs }))
    .toSorted((a, b) => a.mac.localeCompare(b.mac));
  for (const host of hosts) {
    const net = subnet(host.vlan);
    used.add(net.gateway);
    let offset = 10 + (hashOf(host.mac) % (net.size - 20));
    let tries = 0;
    while (used.has(net.base + offset) || [0, 255].includes((net.base + offset) % 256)) {
      offset = offset + 1 >= net.size - 1 ? 10 : offset + 1;
      tries++;
      if (tries > net.size) break;
    }
    // A full subnet leaves the rest without an address, as a DHCP pool that ran out would.
    if (tries > net.size) continue;
    used.add(net.base + offset);
    rows.push({ ip: net.base + offset, mac: host.mac, vlan: host.vlan, own: false });
  }

  /*------ Own Addresses ------*/
  for (const net of subnets.values()) rows.push({ ip: net.gateway, mac: coreMac, vlan: net.vlan, own: true });
  rows.push({ ip: toNumber(core.address), mac: coreMac, vlan: 1, own: true });

  /*------ Shared IPs ------*/
  const coreNet = toNumber(core.address) - (toNumber(core.address) % 65_536);
  for (const text of duplicates) {
    const ip = toNumber(text);
    if (ip - (ip % 65_536) !== coreNet) continue;
    const index = rows.findIndex((row) => row.ip === ip && !row.own);
    const owner = index === -1 ? macOf(INTRUDER_PREFIX, `${text}:first`) : rows[index].mac;
    const mac = read % 2 === 0 ? owner : macOf(INTRUDER_PREFIX, text);
    const vlan = [...subnets.values()].find((net) => ip >= net.base && ip < net.base + net.size)?.vlan ?? 1;
    if (index === -1) rows.push({ ip, mac, vlan, own: false });
    else rows[index] = { ...rows[index], mac };
  }

  const lines = [...new Map(rows.map((row) => [row.ip, row])).values()]
    .toSorted((a, b) => a.ip - b.ip)
    .map((row) => {
      const age = row.own ? "-" : String(hashOf(`${row.mac}:${read}`) % 240);
      return `Internet  ${toIp(row.ip).padEnd(15)} ${age.padStart(9)}   ${row.mac}  ARPA   Vlan${row.vlan}`;
    });
  return ["Protocol  Address          Age (min)  Hardware Addr   Type   Interface", ...lines, ""].join("\r\n");
}
