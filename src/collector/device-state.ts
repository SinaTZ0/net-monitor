import type { DeviceState, EventType } from "#/lib/network-constants";

/*===== Device State Machine =====*/
// Pure: what one ping round does to one device's state (PLAN.md 3.3). The pinger feeds it every device once per round,
// parents before their children, so a child sees its parent's state from the same round.

/** Misses in a row before a device that was up counts as down (~30 s at one round per 10 s). */
export const DOWN_AFTER_MISSES = 3;
/** Answers in a row before a device that was down counts as up again. One flap doesn't make two alerts. */
export const UP_AFTER_HITS = 2;

/** A device's state as the pinger keeps it between rounds. */
export type DeviceCounters = {
  state: DeviceState;
  /** Misses in a row; persisted as `device_status.consecutive_fail`. */
  misses: number;
  /** Answers in a row; kept in memory only, so a restart asks a down device for two answers again. */
  hits: number;
};

export type Transition = {
  next: DeviceCounters;
  /** The event the change records, when the state changed in a way worth recording. */
  event: Extract<EventType, "device_down" | "device_up" | "device_unreachable"> | null;
};

/** States in which a device cuts its children off: they can't be told apart from down, so they're `unreachable`. */
export function blocksChildren(state: DeviceState): boolean {
  return state === "down" || state === "unreachable";
}

/**
 * The next state of one device after one ping.
 *
 * - `unknown` (never pinged, or just added) takes the first answer as `up` without an event, since nothing recovered.
 *   Misses count as for an `up` device, so a device that's off from the start still turns `down`, with an event.
 * - `up` (and `degraded`, which only SNMP sets and clears) turns `down` after `DOWN_AFTER_MISSES` misses, or
 *   `unreachable` when its parent is down or unreachable by then: only the parent alerts.
 * - `down` and `unreachable` turn `up` after `UP_AFTER_HITS` answers. An `unreachable` device whose parent came back
 *   but which itself still doesn't answer turns `down`: now it's its own fault.
 */
export function nextDeviceState({
  current,
  answered,
  parentBlocked,
}: {
  current: DeviceCounters;
  answered: boolean;
  /** Whether the device's parent is `down` or `unreachable` after this round. */
  parentBlocked: boolean;
}): Transition {
  /*------ Answered ------*/
  if (answered) {
    const counters = { misses: 0, hits: current.hits + 1 };
    switch (current.state) {
      case "unknown":
        return { next: { state: "up", ...counters }, event: null };
      case "down":
      case "unreachable":
        return counters.hits >= UP_AFTER_HITS
          ? { next: { state: "up", ...counters }, event: "device_up" }
          : { next: { state: current.state, ...counters }, event: null };
      default:
        return { next: { state: current.state, ...counters }, event: null };
    }
  }

  /*------ Missed ------*/
  const counters = { misses: current.misses + 1, hits: 0 };
  const settled = counters.misses >= DOWN_AFTER_MISSES;
  switch (current.state) {
    case "down":
      return { next: { state: "down", ...counters }, event: null };
    case "unreachable":
      return parentBlocked
        ? { next: { state: "unreachable", ...counters }, event: null }
        : { next: { state: "down", ...counters }, event: "device_down" };
    default: {
      if (!settled) return { next: { state: current.state, ...counters }, event: null };
      return parentBlocked
        ? { next: { state: "unreachable", ...counters }, event: "device_unreachable" }
        : { next: { state: "down", ...counters }, event: "device_down" };
    }
  }
}

/*===== Round Order =====*/
/**
 * Device ids ordered so every parent comes before its children, which lets one pass decide each child against its
 * parent's state from the same round. A parent that isn't in the list, or a loop of parents (a mistake in the
 * topology), doesn't stop anything: those devices come last, in id order.
 */
export function parentsFirst(devices: { id: number; parentId: number | null }[]): number[] {
  const ids = new Set(devices.map((device) => device.id));
  const children = new Map<number, number[]>();
  const roots: number[] = [];
  for (const device of devices) {
    if (device.parentId === null || !ids.has(device.parentId)) {
      roots.push(device.id);
    } else {
      const list = children.get(device.parentId) ?? [];
      list.push(device.id);
      children.set(device.parentId, list);
    }
  }

  const order: number[] = [];
  const seen = new Set<number>();
  const queue = roots.toSorted((a, b) => a - b);
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    order.push(id);
    queue.push(...(children.get(id) ?? []).toSorted((a, b) => a - b));
  }
  // Only devices in a parent loop are left.
  const rest = devices.map((device) => device.id).filter((id) => !seen.has(id));
  return [...order, ...rest.toSorted((a, b) => a - b)];
}
