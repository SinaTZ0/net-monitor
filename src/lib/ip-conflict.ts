/*===== IP Conflict Events =====*/
// An `ip_conflict` event (PLAN.md 3.12, item 4): a core's ARP table found an IP flip-flopping between machines. Raised
// by the ARP read, once per IP per few hours; its data says where each machine was plugged in at the time, so the
// message is useful on its own. Read by the audit log's text and the notification text.

export type IpConflictMachineData = {
  /** Dotted, lower case. */
  mac: string;
  /** `switch · port` of the access port it was seen on last, or null when on none. */
  port: string | null;
  /** The wall jack's name, when the jack finder named it. */
  jack: string | null;
  /** `Building · Floor`, when the switch is placed. */
  place: string | null;
};

export type IpConflictData = {
  ip: string;
  /** The core's interface the IP is on (`Vlan20`), empty when unknown. */
  interface: string;
  /** Changes of the IP's MAC in the flipping so far. */
  changes: number;
  machines: IpConflictMachineData[];
};

const asString = (value: unknown) => (typeof value === "string" ? value : "");
const asNullable = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);

/** An `ip_conflict` event's data, or null without an address. */
export function readConflictData(data: Record<string, unknown>): IpConflictData | null {
  const ip = asString(data.ip);
  if (!ip) return null;
  const machines = Array.isArray(data.machines) ? data.machines : [];
  return {
    ip,
    interface: asString(data.interface),
    changes: typeof data.changes === "number" ? data.changes : 0,
    machines: machines.flatMap((entry: unknown): IpConflictMachineData[] => {
      if (typeof entry !== "object" || entry === null) return [];
      const row = entry as Record<string, unknown>;
      const mac = asString(row.mac);
      return mac ? [{ mac, port: asNullable(row.port), jack: asNullable(row.jack), place: asNullable(row.place) }] : [];
    }),
  };
}
