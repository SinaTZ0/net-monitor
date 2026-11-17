import { createHash } from "node:crypto";

import { shortPortName } from "#/lib/port-names";
import type { SimPlug } from "#/sim/network";

/*===== Simulated MAC Tables =====*/
// What a simulated switch answers to `show mac address-table dynamic` (PLAN.md 6), for the hub finder: one PC on most
// access ports, none on a few, the network's MACs on the uplink, and on some switches the usual cases, the same on
// every read: a hub under a desk, a PC running virtual machines, an IP phone with a PC behind it. `pnpm sim plug`
// puts one of those on any port.

/** A number from 0 to 2³²−1, the same for the same text. */
const hashOf = (text: string) => createHash("sha1").update(text).digest().readUInt32BE(0);

/** `0050.56` + three bytes from the seed: Cisco's dotted form. */
function macOf(prefix: string, seed: string): string {
  const hex = createHash("sha1").update(seed).digest("hex");
  const digits = (prefix.replace(".", "") + hex).slice(0, 12);
  return `${digits.slice(0, 4)}.${digits.slice(4, 8)}.${digits.slice(8, 12)}`;
}

/** PC makers' prefixes (Dell, HP, Lenovo, Intel), a Cisco IP phone's, and VMware's. */
const PC_PREFIXES = ["f8bc.12", "3024.a9", "5c26.0a", "a4bb.6d"];
const PHONE_PREFIX = "0024.c4";
const VM_PREFIX = "0050.56";
/** The voice VLAN a simulated phone sits in. */
const VOICE_VLAN = 300;

const pc = (seed: string) => macOf(PC_PREFIXES[hashOf(seed) % PC_PREFIXES.length], seed);

type SimPort = { port: string; vlan: number; trunk: boolean; shutdown: boolean; channel: number | null };

/** The physical ports of a running-config, with what decides their MACs. */
function portsOf(config: string): SimPort[] {
  const ports: SimPort[] = [];
  let current: SimPort | null = null;
  for (const line of config.split("\n")) {
    if (!line.startsWith(" ")) {
      const found = /^interface (\S+)$/.exec(line);
      current = null;
      if (found && /^(Gi|Fa|Te)/.test(shortPortName(found[1]))) {
        current = { port: shortPortName(found[1]), vlan: 1, trunk: false, shutdown: false, channel: null };
        ports.push(current);
      }
      continue;
    }
    if (!current) continue;
    const setting = line.trim();
    if (setting === "switchport mode trunk") current.trunk = true;
    else if (setting === "shutdown") current.shutdown = true;
    const vlan = /^switchport access vlan (\d+)$/.exec(setting);
    if (vlan) current.vlan = Number(vlan[1]);
    const channel = /^channel-group (\d+)/.exec(setting);
    if (channel) current.channel = Number(channel[1]);
  }
  return ports;
}

/** The MACs one access port holds: its plug if `pnpm sim plug` gave it one, else a PC or nothing. */
function accessMacs({ name, port, kind }: { name: string; port: SimPort; kind: SimPlug["kind"] | null }) {
  const seed = `${name}:${port.port}`;
  const own = { vlan: port.vlan, mac: pc(seed) };
  switch (kind) {
    case "hub":
      return [0, 1, 2, 3].map((index) => ({ vlan: port.vlan, mac: pc(`${seed}:hub:${index}`) }));
    case "vms":
      return [
        own,
        { vlan: port.vlan, mac: macOf(VM_PREFIX, `${seed}:vm:1`) },
        { vlan: port.vlan, mac: macOf(VM_PREFIX, `${seed}:vm:2`) },
      ];
    case "phone":
      return [own, { vlan: VOICE_VLAN, mac: macOf(PHONE_PREFIX, `${seed}:phone`) }];
    default:
      // Two ports in ten have nothing plugged in, or a PC that is off.
      return hashOf(seed) % 10 < 2 ? [] : [own];
  }
}

/** The switch's built-in cases: on some switches one port each, picked from its name. */
function builtIn(name: string, access: SimPort[]): Map<string, SimPlug["kind"]> {
  const cases = new Map<string, SimPlug["kind"]>();
  if (access.length < 3) return cases;
  const seed = hashOf(name);
  const pick = (offset: number) => access[(seed + offset * 7) % access.length].port;
  // About one switch in eight has a hub, one in six a PC with VMs, one in four a phone with a PC.
  if (seed % 8 === 0) cases.set(pick(0), "hub");
  if (seed % 6 === 1) cases.set(pick(1), "vms");
  if (seed % 4 === 2) cases.set(pick(2), "phone");
  return cases;
}

type SimMacRow = { vlan: number; mac: string; port: string };

/** The MACs on the switch's access ports, port by port: what the core's ARP table gives IPs (`src/sim/arp-table.ts`). */
export function simAccessMacs({
  name,
  config,
  plugs,
}: {
  name: string;
  config: string;
  plugs: SimPlug[];
}): SimMacRow[] {
  const access = portsOf(config).filter((port) => !port.shutdown && !port.trunk);
  const cases = builtIn(name, access);
  for (const plug of plugs) if (plug.device === name) cases.set(shortPortName(plug.port), plug.kind);

  const rows: SimMacRow[] = [];
  for (const port of access) {
    for (const entry of accessMacs({ name, port, kind: cases.get(port.port) ?? null })) {
      rows.push({ ...entry, port: port.port });
    }
  }
  return rows;
}

/** `show mac address-table dynamic` as a 2960 on IOS 15.0 prints it. */
export function simMacTable({ name, config, plugs }: { name: string; config: string; plugs: SimPlug[] }): string {
  const ports = portsOf(config).filter((port) => !port.shutdown);
  const rows = simAccessMacs({ name, config, plugs });
  // The rest of the network, learned on the uplink: the port-channel when the trunks form one.
  const uplink = ports.find((port) => port.trunk);
  if (uplink) {
    const port = uplink.channel === null ? uplink.port : `Po${uplink.channel}`;
    for (let index = 0; index < 12; index++) {
      rows.push({ vlan: [1, 2, 10, 50][index % 4], mac: pc(`${name}:uplink:${index}`), port });
    }
  }

  const lines = rows
    .toSorted((a, b) => a.vlan - b.vlan || a.mac.localeCompare(b.mac))
    .map((row) => `${String(row.vlan).padStart(4)}    ${row.mac}    DYNAMIC     ${row.port}`);
  return [
    "          Mac Address Table",
    "-------------------------------------------",
    "",
    "Vlan    Mac Address       Type        Ports",
    "----    -----------       --------    -----",
    ...lines,
    `Total Mac Addresses for this criterion: ${rows.length}`,
    "",
  ].join("\r\n");
}
