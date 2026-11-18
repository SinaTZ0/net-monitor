import { createHash } from "node:crypto";

import { isApIcon } from "#/lib/network-constants";
import { shortPortName } from "#/lib/port-names";

/*===== Simulated SNMP: the Model =====*/
// What the simulated switches report over SNMP (PLAN.md 6), worked out from the devices and links in the database:
// each switch's ports, the traffic on them, and its CDP neighbours. Pure: the agents (`src/sim/snmp.server.ts`) ask it
// for a counter at a moment and serve the answer.
//
// Traffic comes from "users": each connected access port and each access point downloads and uploads on a daily curve
// (busy late morning, quiet at night) with a little wobble of its own. A port toward the core carries everything
// behind it, so an uplink's counters are the sum of the users below it, the way the real ones are. Counters are the
// integral of those rates, worked out in closed form, so a counter read at any moment is exact and only ever grows.

/*===== Input =====*/
export type ModelDevice = {
  id: number;
  name: string;
  kind: string;
  /** An other device's icon: `wifi` is an access point, whose wireless clients make the traffic on its port. */
  icon?: string | null;
  address: string;
  model: string | null;
  parentId: number | null;
};

export type ModelLink = {
  aDeviceId: number;
  aPort: string;
  bDeviceId: number | null;
  bPort: string | null;
  bLabel: string | null;
  members: { a: string[]; b: string[] } | null;
};

/** A large file copy `pnpm sim burst` started: extra download to one of the device's users. */
export type ModelBurst = { device: string; mbps: number; from: number; until: number };

/*===== Output =====*/
/**
 * One user's traffic, which every port between it and the core carries: a user on an access port or behind an access
 * point, or a burst on a switch. `device` is where it lives; it stops while that device is off.
 */
export type Flow = { kind: "user"; device: string; key: string; peakBytes: number } | { kind: "burst"; device: string };

/**
 * The flows a port carries. `down`: users away from the core through this port (their download goes out of it, their
 * upload comes in). `up`: users on this side, toward the core through it (the other way round). `share`: the part a
 * port-channel member carries.
 */
export type PortTraffic = { down: Flow[]; up: Flow[]; share: number };

export type SimPort = {
  ifIndex: number;
  name: string;
  alias: string;
  speedMbps: number;
  /** Whose traffic the port carries; null for a port with nothing plugged in. */
  traffic: PortTraffic | null;
  /** The device at the far end, when it is one we simulate: the port is down while that device is off. */
  peerDeviceId: number | null;
  /** Input errors per second: a few ports have a bad cable. */
  errorRate: number;
  /** Output errors per second: some of those also have a duplex mismatch (late collisions on the way out). */
  outErrorRate: number;
  /** A port-channel member's channel (`dot3adAggPortAttachedAggID`); absent for a port in none. */
  channelIfIndex?: number;
};

export type SimCdpNeighbor = {
  localPort: string;
  deviceId: string;
  address: string;
  port: string;
  platform: string;
};

export type SimSwitch = {
  device: ModelDevice;
  sysDescr: string;
  ports: SimPort[];
  cdp: SimCdpNeighbor[];
};

/*===== Constants =====*/
/** Seconds are counted from here, so the closed-form integrals stay far inside a double's exact range. */
const EPOCH_MS = Date.UTC(2026, 0, 1);
const DAY_SECONDS = 86_400;
/** Peak load at 11:00 Tehran time (07:30 UTC). */
const PEAK_SECONDS = 7.5 * 3600;
const DAILY = (2 * Math.PI) / DAY_SECONDS;

/** Ports per model, as the switch names them, before the ones the links add. */
const MODEL_PORTS: Record<string, string[]> = {
  "WS-C2960G-24TC-L": range("Gi0/", 1, 24),
  "WS-C2960-24TT-L": [...range("Fa0/", 1, 24), ...range("Gi0/", 1, 2)],
  "WS-C2960X-24TS-L": range("Gi1/0/", 1, 28),
  "WS-C3750X-48": [
    ...range("Gi1/0/", 1, 48),
    ...range("Gi2/0/", 1, 48),
    ...range("Te1/1/", 1, 2),
    ...range("Te2/1/", 1, 2),
  ],
  "WS-C3850-24XS": [...range("Gi1/0/", 1, 12), ...range("Te1/1/", 1, 4)],
};

const SYS_DESCR: Record<string, string> = {
  "WS-C2960G-24TC-L":
    "Cisco IOS Software, C2960 Software (C2960-LANBASEK9-M), Version 15.0(2)SE2, RELEASE SOFTWARE (fc1)",
  "WS-C2960-24TT-L":
    "Cisco IOS Software, C2960 Software (C2960-LANBASEK9-M), Version 12.2(55)SE12, RELEASE SOFTWARE (fc2)",
  "WS-C2960X-24TS-L":
    "Cisco IOS Software, C2960X Software (C2960X-UNIVERSALK9-M), Version 15.2(7)E8, RELEASE SOFTWARE (fc2)",
  "WS-C3750X-48":
    "Cisco IOS Software, C3750E Software (C3750E-UNIVERSALK9-M), Version 15.0(2)SE11, RELEASE SOFTWARE (fc3)",
  "WS-C3850-24XS":
    "Cisco IOS Software [Fuji], Catalyst L3 Switch Software (CAT3K_CAA-UNIVERSALK9-M), Version 16.9.8, RELEASE SOFTWARE (fc2)",
};

const LONG_PREFIXES: Record<string, string> = {
  Fa: "FastEthernet",
  Gi: "GigabitEthernet",
  Te: "TenGigabitEthernet",
  Po: "Port-channel",
};

/**
 * Where the real network differs from the database, so the topology check (`/settings/topology`) has something to find:
 * s_111's uplink is really on the core's Gi1/0/16 (the diagram says 15, like s_311's), a switch nobody listed hangs
 * off s_413, and an IP phone answers CDP on n_412.
 */
const CDP_DRIFT = {
  movedPorts: [{ device: "s_111_2960g", port: "Gi0/24", peerPort: "Gi1/0/16" }],
  strangers: [
    {
      device: "s_413_2960g",
      localPort: "Gi0/20",
      deviceId: "s_414_2960g",
      address: "192.168.0.97",
      port: "GigabitEthernet0/24",
      platform: "cisco WS-C2960G-24TC-L",
    },
    {
      device: "n_412_2960g",
      localPort: "Gi0/10",
      deviceId: "SEP0023AB12CD34",
      address: "192.168.5.31",
      port: "Port 1",
      platform: "Cisco IP Phone 7942",
    },
  ],
};

/** The core's CDP device ID carries a domain, as a switch with `ip domain-name` set sends it. */
const CORE_DOMAIN = ".univ.local";

/*===== CDP Over SSH =====*/
/**
 * What `show cdp neighbors detail` lists on a simulated switch: its CDP as its SNMP agent serves it, and for a stranger
 * (an unlisted switch another one sees) the switch that sees it, so the two report each other once it is added.
 */
export function simCdpOf({
  devices,
  links,
  name,
}: {
  devices: ModelDevice[];
  links: ModelLink[];
  name: string;
}): SimCdpNeighbor[] {
  const own = buildSimNetwork({ devices, links }).find((sw) => sw.device.name === name)?.cdp ?? [];
  const back = CDP_DRIFT.strangers.flatMap((stranger): SimCdpNeighbor[] => {
    const seer = stranger.deviceId === name ? devices.find((entry) => entry.name === stranger.device) : undefined;
    if (!seer) return [];
    return [
      {
        localPort: shortPortName(stranger.port),
        deviceId: seer.name,
        address: seer.address,
        port: longPortName(stranger.localPort),
        platform: `cisco ${seer.model ?? "WS-C2960"}`,
      },
    ];
  });
  return [...own, ...back];
}

/*===== Helpers =====*/
function range(prefix: string, from: number, to: number): string[] {
  return Array.from({ length: to - from + 1 }, (_, index) => `${prefix}${from + index}`);
}

/** A number in [0, 1) fixed by `key`: the same port gets the same users on every run. */
function unit(key: string): number {
  return createHash("sha256").update(key).digest().readUInt32BE(0) / 2 ** 32;
}

function speedOf(port: string): number {
  if (port.startsWith("Fa")) return 100;
  if (port.startsWith("Te")) return 10_000;
  return 1000;
}

export function longPortName(port: string): string {
  const prefix = /^[A-Za-z]+/.exec(port)?.[0] ?? "";
  return LONG_PREFIXES[prefix] ? LONG_PREFIXES[prefix] + port.slice(prefix.length) : port;
}

/*===== Errors =====*/
const NO_ERRORS = { errorRate: 0, outErrorRate: 0 };

/**
 * The errors a connected access port makes on its own, for the error-port list (PLAN.md 3.12, item 5): about one in
 * twenty has a bad cable (input errors, a little over one a minute), and a third of those a duplex mismatch as well
 * (output errors too). Fixed by the port's key, so the same ports err on every run; `pnpm sim errors` adds more.
 */
function builtInErrors({ key, plugged }: { key: string; plugged: boolean }) {
  if (!plugged || unit(`${key}:errors`) >= 0.05) return NO_ERRORS;
  return { errorRate: 0.02, outErrorRate: unit(`${key}:duplex`) < 0.33 ? 0.008 : 0 };
}

/*===== Rates =====*/
type Wave = { amplitude: number; omega: number; phase: number };
const wobbles = new Map<string, Wave[]>();

/** A user's wobble: two waves of its own, a minute to ten long, on top of the shared daily curve. */
function wobble(key: string): Wave[] {
  let waves = wobbles.get(key);
  if (!waves) {
    waves = [
      {
        amplitude: 0.06,
        omega: (2 * Math.PI) / (120 + unit(`${key}:p1`) * 480),
        phase: unit(`${key}:f1`) * 2 * Math.PI,
      },
      {
        amplitude: 0.04,
        omega: (2 * Math.PI) / (45 + unit(`${key}:p2`) * 120),
        phase: unit(`${key}:f2`) * 2 * Math.PI,
      },
    ];
    wobbles.set(key, waves);
  }
  return waves;
}

/**
 * Bytes a user has moved from the epoch to `seconds`, for a peak rate of 1 byte/s: the integral of
 * 0.5 + 0.3·sin(daily) + 0.1·sin(twice daily) + wobble, which never goes below zero.
 */
function userIntegral(key: string, seconds: number): number {
  const dailyPhase = Math.PI / 2 - DAILY * PEAK_SECONDS;
  let total =
    0.5 * seconds -
    (0.3 / DAILY) * Math.cos(DAILY * seconds + dailyPhase) -
    (0.1 / (2 * DAILY)) * Math.cos(2 * DAILY * seconds + 2 * dailyPhase);
  for (const wave of wobble(key)) total -= (wave.amplitude / wave.omega) * Math.cos(wave.omega * seconds + wave.phase);
  return total;
}

/** A user uploads about a quarter of what it downloads; a file copy sends back only acknowledgements. */
export function uploadShare(flow: Flow): number {
  return flow.kind === "user" ? 0.25 : 0.02;
}

/** Bytes `flow` downloaded between two moments (milliseconds). */
export function flowBytes({
  flow,
  fromMs,
  toMs,
  bursts,
}: {
  flow: Flow;
  fromMs: number;
  toMs: number;
  bursts: ModelBurst[];
}): number {
  if (toMs <= fromMs) return 0;
  if (flow.kind === "user") {
    const from = (fromMs - EPOCH_MS) / 1000;
    const to = (toMs - EPOCH_MS) / 1000;
    return flow.peakBytes * (userIntegral(flow.key, to) - userIntegral(flow.key, from));
  }
  let bytes = 0;
  for (const burst of bursts) {
    if (burst.device !== flow.device) continue;
    const overlap = Math.min(toMs, burst.until) - Math.max(fromMs, burst.from);
    if (overlap > 0) bytes += ((burst.mbps * 1e6) / 8) * (overlap / 1000);
  }
  return bytes;
}

/*===== Building the Model =====*/
/**
 * Every simulated switch (devices of kind `switch` or `core`) with its ports and CDP neighbours. `download` flows go
 * away from the core, `upload` flows toward it.
 */
export function buildSimNetwork({ devices, links }: { devices: ModelDevice[]; links: ModelLink[] }): SimSwitch[] {
  const byId = new Map(devices.map((entry) => [entry.id, entry]));
  const children = new Map<number, ModelDevice[]>();
  for (const entry of devices) {
    if (entry.parentId === null) continue;
    children.set(entry.parentId, [...(children.get(entry.parentId) ?? []), entry]);
  }
  const isSwitch = (entry: ModelDevice) => entry.kind === "switch" || entry.kind === "core";

  /*------ Ports Used by Links ------*/
  type LinkEnd = {
    port: string;
    members: string[];
    peer: ModelDevice | null;
    peerPort: string | null;
    peerMembers: string[];
    label: string | null;
  };
  const ends = new Map<number, LinkEnd[]>();
  const addEnd = (deviceId: number, end: LinkEnd) => ends.set(deviceId, [...(ends.get(deviceId) ?? []), end]);
  for (const entry of links) {
    const a = byId.get(entry.aDeviceId);
    const b = entry.bDeviceId === null ? null : (byId.get(entry.bDeviceId) ?? null);
    if (!a) continue;
    addEnd(a.id, {
      port: entry.aPort,
      members: entry.members?.a ?? [],
      peer: b,
      peerPort: entry.bPort,
      peerMembers: entry.members?.b ?? [],
      label: entry.bLabel,
    });
    if (b) {
      addEnd(b.id, {
        port: entry.bPort ?? "?",
        members: entry.members?.b ?? [],
        peer: a,
        peerPort: entry.aPort,
        peerMembers: entry.members?.a ?? [],
        label: null,
      });
    }
  }
  const linkPorts = (deviceId: number) =>
    new Set((ends.get(deviceId) ?? []).flatMap((end) => [end.port, ...end.members]));

  /*------ Users ------*/
  /** The users on a switch's free ports: about 60% of them have something plugged in. */
  const accessPorts = (entry: ModelDevice) => {
    const used = linkPorts(entry.id);
    return (MODEL_PORTS[entry.model ?? ""] ?? range("Gi0/", 1, 24)).filter((port) => !used.has(port));
  };
  const userOf = (entry: ModelDevice, port: string): Flow | null => {
    const key = `${entry.name}:${port}`;
    if (unit(`${key}:plugged`) > 0.6) return null;
    // Most users are light; a few move a lot (a lab PC, a server in a closet). Peak 1–40 Mbps.
    const peakMbps = 1 + 39 * unit(`${key}:size`) ** 3;
    return { kind: "user", device: entry.name, key, peakBytes: (peakMbps * 1e6) / 8 };
  };
  /** An access point's users together, peak 20–80 Mbps. */
  const apUser = (entry: ModelDevice): Flow => ({
    kind: "user",
    device: entry.name,
    key: entry.name,
    peakBytes: ((20 + 60 * unit(`${entry.name}:size`)) * 1e6) / 8,
  });

  /** Every flow at and behind a device: what its port toward the core carries. */
  const subtreeCache = new Map<number, Flow[]>();
  const subtree = (entry: ModelDevice, seen = new Set<number>()): Flow[] => {
    const cached = subtreeCache.get(entry.id);
    if (cached) return cached;
    if (seen.has(entry.id)) return [];
    seen.add(entry.id);
    const own: Flow[] = isApIcon(entry.icon ?? null)
      ? [apUser(entry)]
      : isSwitch(entry)
        ? [...accessPorts(entry).flatMap((port) => userOf(entry, port) ?? []), { kind: "burst", device: entry.name }]
        : [];
    const flows = [...own, ...(children.get(entry.id) ?? []).flatMap((child) => subtree(child, seen))];
    subtreeCache.set(entry.id, flows);
    return flows;
  };

  /*------ Switches ------*/
  return devices.filter(isSwitch).map((entry) => {
    const ports: SimPort[] = [];
    let nextIndex = 10_001;
    const used = linkPorts(entry.id);
    const byName = new Map<string, SimPort>();
    const addPort = (name: string, port: Omit<SimPort, "ifIndex" | "name">) => {
      const ifIndex = name.startsWith("Po") ? 5000 + Number(name.slice(2)) : nextIndex++;
      const created = { ifIndex, name, ...port };
      ports.push(created);
      byName.set(name, created);
      return created;
    };

    /*------ Access Ports ------*/
    const base = MODEL_PORTS[entry.model ?? ""] ?? range("Gi0/", 1, 24);
    for (const name of base) {
      const user = used.has(name) ? null : userOf(entry, name);
      addPort(name, {
        alias: "",
        speedMbps: speedOf(name),
        traffic: user ? { down: [user], up: [], share: 1 } : null,
        peerDeviceId: null,
        ...builtInErrors({ key: `${entry.name}:${name}`, plugged: user !== null }),
      });
    }
    // The management VLAN: a trickle of SNMP, SSH and syslog.
    addPort("Vl1", { alias: "", speedMbps: 1000, traffic: null, peerDeviceId: null, ...NO_ERRORS });
    byName.get("Vl1")!.ifIndex = 1;

    /*------ Link Ports ------*/
    for (const end of ends.get(entry.id) ?? []) {
      const peer = end.peer;
      // Toward the core when the far end is this device's parent; away from it when this device is the far end's.
      const upstream = peer !== null && entry.parentId === peer.id;
      const downstream = peer !== null && peer.parentId === entry.id;
      const portTraffic: PortTraffic | null = downstream
        ? { down: subtree(peer), up: [], share: 1 }
        : upstream
          ? { down: [], up: subtree(entry), share: 1 }
          : null;
      const alias = peer
        ? `${isApIcon(peer.icon ?? null) ? "Accesspoint" : "Uplink"}_${peer.name}_port${(end.peerPort ?? "").split("/").at(-1)}`
        : `To_${end.label ?? "?"}`;
      const physical = end.members.length > 0 ? end.members : [end.port];

      physical.forEach((name, index) => {
        const share = end.members.length > 0 ? (index === 0 ? 0.56 : 0.44 / (end.members.length - 1)) : 1;
        const existing = byName.get(name);
        const port =
          existing ??
          addPort(name, { alias, speedMbps: speedOf(name), traffic: null, ...NO_ERRORS, peerDeviceId: null });
        port.alias = alias;
        port.peerDeviceId = peer?.id ?? null;
        port.traffic = portTraffic ? mergeTraffic(port.traffic, { ...portTraffic, share }) : port.traffic;
      });
      if (end.members.length > 0) {
        const channel =
          byName.get(end.port) ??
          addPort(end.port, { alias, speedMbps: 0, traffic: null, peerDeviceId: null, ...NO_ERRORS });
        channel.speedMbps = end.members.reduce((sum, member) => sum + speedOf(member), 0);
        for (const member of physical) byName.get(member)!.channelIfIndex = channel.ifIndex;
        channel.peerDeviceId = peer?.id ?? null;
        channel.traffic = portTraffic ? { ...portTraffic, share: 1 } : null;
      }
    }

    /*------ CDP ------*/
    const cdp: SimCdpNeighbor[] = [];
    for (const end of ends.get(entry.id) ?? []) {
      const peer = end.peer;
      if (!peer || !isSwitch(peer)) continue;
      const mine = end.members.length > 0 ? end.members : [end.port];
      const theirs = end.peerMembers.length > 0 ? end.peerMembers : [end.peerPort ?? "?"];
      mine.forEach((localPort, index) => {
        let remotePort = theirs[index] ?? theirs[0];
        const moved = CDP_DRIFT.movedPorts.find((drift) => drift.device === entry.name && drift.port === localPort);
        if (moved) remotePort = moved.peerPort;
        const movedHere = CDP_DRIFT.movedPorts.find((drift) => drift.device === peer.name && drift.port === remotePort);
        const reportedLocal = movedHere ? movedHere.peerPort : localPort;
        if (!byName.has(reportedLocal))
          addPort(reportedLocal, {
            alias: "",
            speedMbps: speedOf(reportedLocal),
            traffic: null,
            peerDeviceId: null,
            ...NO_ERRORS,
          });
        cdp.push({
          localPort: reportedLocal,
          deviceId: peer.kind === "core" ? `${peer.name}${CORE_DOMAIN}` : peer.name,
          address: peer.address,
          port: longPortName(remotePort),
          platform: `cisco ${peer.model ?? "WS-C2960"}`,
        });
      });
    }
    for (const stranger of CDP_DRIFT.strangers) {
      if (stranger.device === entry.name) cdp.push(stranger);
    }

    return { device: entry, sysDescr: SYS_DESCR[entry.model ?? ""] ?? SYS_DESCR["WS-C2960G-24TC-L"], ports, cdp };
  });
}

/** Two APs on one port (through a small unmanaged switch) add up. */
function mergeTraffic(current: PortTraffic | null, next: PortTraffic): PortTraffic {
  if (!current) return next;
  return { down: [...current.down, ...next.down], up: [...current.up, ...next.up], share: next.share };
}
