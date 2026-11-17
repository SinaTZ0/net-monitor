/*===== MAC Flaps and Duplicate Addresses =====*/
// Browser-safe: what a `mac_flap` and an `ip_duplicate` event store (PLAN.md 3.12, items 4 and 5), shared by the
// collector that writes them, the audit log and the channels that show them, and the loop page that judges them.
//
// A switch logs `%SW_MATM-4-MACFLAP_NOTIF` when it learns the same MAC on two ports in turn. A machine moving (a laptop
// from its dock to Wi-Fi, a virtual machine migrating) does it for one MAC, briefly. A loop (a cable from one wall jack
// to another, a small switch plugged into itself) makes every MAC behind it flap between the same two ports, over and
// over, every few seconds. So the listener folds the lines of one switch and port pair into one event while they keep
// coming, with each MAC and how often it was reported, and the number of MACs tells a loop from a move.

/** This many different MACs flapping between the same two ports in one episode is a loop, not machines moving. */
export const LOOP_MIN_MACS = 5;

/** The MACs one event lists; past this, a loop's further MACs are counted in `count` but not listed. */
export const FLAP_MAX_MACS = 200;

export type FlapMac = {
  /** Cisco's dotted form, lower case (`0050.56a1.0001`). */
  mac: string;
  vlan: number;
  /** How many lines reported this MAC. */
  count: number;
};

/** A `mac_flap` event's `data`: one episode of flapping between two ports of one switch. */
export type MacFlapData = {
  /** The first MAC reported, and its VLAN. */
  mac: string;
  vlan: number;
  /** The two ports, short names (`Gi0/5`, `Po1`), sorted so the same pair always reads the same. */
  ports: [string, string];
  /** Every flap line folded into the event. */
  count: number;
  /** Each MAC reported, in the order first seen, at most `FLAP_MAX_MACS`. */
  macs: FlapMac[];
  /** More MACs flapped than `macs` lists. */
  truncated: boolean;
  /** When the last line arrived (the event's `at` is the first). */
  lastAt: string;
};

/** An `ip_duplicate` event's `data`: another machine answers for an address of the switch's own. */
export type IpDuplicateData = {
  ip: string;
  /** The switch's interface the address is on, as it writes it (`Vlan1`). */
  interface: string;
  /** The other machine's MAC, dotted, lower case. */
  mac: string;
  /** Lines folded into the event: IOS logs the conflict again each time the other machine speaks up. */
  count: number;
  lastAt: string;
};

/*===== MAC Form =====*/
/** `00:1A:A0:E6:A3:2F` (Catalyst 4500), `001a.a0e6.a32f` (IOS) → `001a.a0e6.a32f`; null when it isn't a MAC. */
export function dottedMac(raw: string): string | null {
  const hex = raw.toLowerCase().replace(/[.:-]/g, "");
  if (!/^[0-9a-f]{12}$/.test(hex)) return null;
  return `${hex.slice(0, 4)}.${hex.slice(4, 8)}.${hex.slice(8)}`;
}

/*===== Folding =====*/
/** The two ports of a flap in the order every event stores them. */
export function portPair(a: string, b: string): [string, string] {
  return a.localeCompare(b, "en", { numeric: true }) <= 0 ? [a, b] : [b, a];
}

/** The first line of an episode. */
export function startFlap({ mac, vlan, ports, at }: { mac: string; vlan: number; ports: [string, string]; at: Date }) {
  const data: MacFlapData = {
    mac,
    vlan,
    ports,
    count: 1,
    macs: [{ mac, vlan, count: 1 }],
    truncated: false,
    lastAt: at.toISOString(),
  };
  return data;
}

/** The episode with one more line folded in. Pure: returns a new object. */
export function addFlapLine({ data, mac, vlan, at }: { data: MacFlapData; mac: string; vlan: number; at: Date }) {
  const known = data.macs.some((entry) => entry.mac === mac && entry.vlan === vlan);
  const room = data.macs.length < FLAP_MAX_MACS;
  const macs = known
    ? data.macs.map((entry) =>
        entry.mac === mac && entry.vlan === vlan ? { ...entry, count: entry.count + 1 } : entry,
      )
    : room
      ? [...data.macs, { mac, vlan, count: 1 }]
      : data.macs;
  const next: MacFlapData = {
    ...data,
    count: data.count + 1,
    macs,
    truncated: data.truncated || (!known && !room),
    lastAt: at.toISOString(),
  };
  return next;
}

/** Whether an episode is a loop: enough different MACs (a MAC in two VLANs counts once). */
export function isLoopEpisode(data: Pick<MacFlapData, "macs" | "truncated">): boolean {
  return data.truncated || new Set(data.macs.map((entry) => entry.mac)).size >= LOOP_MIN_MACS;
}

/*===== Reading Stored Data =====*/
// `event.data` is free JSON; rows written by an older version or by hand must not break a page.

const asString = (value: unknown) => (typeof value === "string" ? value : "");
const asCount = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 1);

/** A `mac_flap` event's data, or null when it doesn't have two ports. */
export function readFlapData(data: Record<string, unknown>): MacFlapData | null {
  const ports = Array.isArray(data.ports) ? data.ports.filter((port): port is string => typeof port === "string") : [];
  if (ports.length !== 2) return null;
  const vlan = typeof data.vlan === "number" ? data.vlan : 0;
  const macs = Array.isArray(data.macs)
    ? data.macs.flatMap((entry: unknown): FlapMac[] => {
        if (typeof entry !== "object" || entry === null) return [];
        const row = entry as Record<string, unknown>;
        if (typeof row.mac !== "string") return [];
        return [{ mac: row.mac, vlan: typeof row.vlan === "number" ? row.vlan : vlan, count: asCount(row.count) }];
      })
    : [];
  const mac = asString(data.mac);
  return {
    mac,
    vlan,
    ports: portPair(ports[0], ports[1]),
    count: asCount(data.count),
    macs: macs.length > 0 ? macs : mac ? [{ mac, vlan, count: 1 }] : [],
    truncated: data.truncated === true,
    lastAt: asString(data.lastAt),
  };
}

/** An `ip_duplicate` event's data, or null without an address. */
export function readDuplicateData(data: Record<string, unknown>): IpDuplicateData | null {
  const ip = asString(data.ip);
  if (!ip) return null;
  return {
    ip,
    interface: asString(data.interface),
    mac: asString(data.mac),
    count: asCount(data.count),
    lastAt: asString(data.lastAt),
  };
}
