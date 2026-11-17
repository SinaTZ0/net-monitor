import { z } from "zod";

/*===== Simulated Network =====*/
// Development without the switches (PLAN.md 6): a made-up network that answers in place of the real one. Its devices
// are the ones in the database (`pnpm db:seed:sim` loads `topology/simulated.json`), and what is "switched off" comes
// from `pnpm sim` (`src/sim/cli.ts`). Never used in production: `SIM_NETWORK` is refused there (`src/env.server.ts`).

/** A device `pnpm sim plug` put behind a switch port, for the hub finder: a hub, a PC with VMs, a phone with a PC. */
export const simPlugSchema = z.object({
  device: z.string(),
  /** Short port name (`Gi0/7`). */
  port: z.string(),
  kind: z.enum(["hub", "vms", "phone"]),
});
export type SimPlug = z.infer<typeof simPlugSchema>;

/** What `pnpm sim` sets, kept in `.sim/state.json`. Devices by name. */
export const simStateSchema = z.object({
  /** Switched off: they don't answer, and neither does anything behind them. */
  off: z.array(z.string()).default([]),
  /** The chance, in percent, that any one ping goes unanswered: flaps the state machine must ride out. */
  lossPercent: z.number().min(0).max(100).default(0),
  /** Now and then a random device goes off by itself for 30 s to 5 min. */
  chaos: z.boolean().default(false),
  /** Switches that answer ping but not SNMP (a wrong key, an ACL): they turn `degraded` after a few polls. */
  snmpOff: z.array(z.string()).default([]),
  /**
   * Large file copies (`pnpm sim burst`): extra download to a user on the switch, which every link between it and the
   * core carries too. For checking that traffic shows on the map within ~30 s (PLAN.md Phase 4's exit check).
   */
  bursts: z
    .array(
      z.object({ device: z.string(), mbps: z.number().positive(), from: z.iso.datetime(), until: z.iso.datetime() }),
    )
    .default([]),
  /** What `pnpm sim plug` put behind access ports (`src/sim/mac-table.ts`). */
  plugs: z.array(simPlugSchema).default([]),
  /**
   * IPs `pnpm sim dupip` gave a second machine (`src/sim/arp-table.ts`): the core's ARP table shows the IP's MAC
   * alternating between the two from one read to the next, for the IP-conflicts tool.
   */
  duplicateIps: z.array(z.string()).default([]),
  /**
   * Input errors `pnpm sim errors` put on ports (a bad cable), per minute, for the error-port list. Replaces the port's
   * own errors (`src/sim/snmp-model.ts`) while set.
   */
  errors: z.array(z.object({ device: z.string(), port: z.string(), perMinute: z.number().positive() })).default([]),
});
export type SimState = z.infer<typeof simStateSchema>;

/** The outages chaos started, written by the collector for `pnpm sim` to show: device name → when it ends. */
export const simOutagesSchema = z.record(z.string(), z.iso.datetime());
export type SimOutages = z.infer<typeof simOutagesSchema>;

export type SimDevice = { id: number; name: string; parentId: number | null };

/**
 * Which devices can answer, and how many hops each is from the top of its tree: a device answers when neither it nor
 * any device between it and the core is off, the way a dead switch also cuts off the switches chained behind it.
 */
export function reachableDevices({ devices, off }: { devices: SimDevice[]; off: Set<string> }): Map<number, number> {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const reachable = new Map<number, number>();
  for (const device of devices) {
    let hops = 0;
    let blocked = false;
    const seen = new Set<number>();
    // A loop in the parents (a typo in a topology file) ends the walk instead of hanging it.
    for (let current: SimDevice | undefined = device; current && !seen.has(current.id); hops++) {
      seen.add(current.id);
      if (off.has(current.name)) {
        blocked = true;
        break;
      }
      current = current.parentId === null ? undefined : byId.get(current.parentId);
    }
    if (!blocked) reachable.set(device.id, hops);
  }
  return reachable;
}
