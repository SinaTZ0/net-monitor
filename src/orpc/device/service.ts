import type { Database } from "#/db/client.server";
import { isUniqueViolation } from "#/db/unique-violation";
import { issuesToErrorData } from "#/lib/schema-issues";
import { DEVICE_KINDS, SETUP_STAGES, kindNeedsSetup, knownIcon } from "#/lib/network-constants";
import type { DeviceKind, DeviceSide, DeviceState, EventType, SetupStage } from "#/lib/network-constants";
import { limiter, settleEach } from "#/lib/concurrency";
import { createLogger } from "#/lib/logger.server";
import { archiveAccount } from "#/orpc/config/service";
import type { SshCredentials } from "#/orpc/config/ssh.server";
import { addressesBetween } from "#/orpc/device/address-range";
import type {
  DeviceAddOtherInput,
  DeviceAddRangeInput,
  DeviceAddSwitchInput,
  DeviceAddSwitchOutput,
  DeviceCreateInput,
  DeviceCreateOutput,
  DeviceDetail,
  DeviceEditField,
  DeviceEditOptions,
  DeviceFormOptions,
  DeviceMoveInput,
  DevicePort,
  DeviceUpdateInput,
  RangeAddress,
} from "#/orpc/device/contract";
import { identifySwitch } from "#/orpc/device/discover.server";
import {
  areaInBuilding,
  buildingExists,
  deleteDevice,
  deleteDevices,
  deviceExists,
  findDeviceByIp,
  findDevicesByIps,
  findDeviceLinks,
  findDeviceNames,
  findDeviceRows,
  findDeviceSummary,
  findEditableDevice,
  findFormOptions,
  findPorts,
  findRecentEvents,
  insertDevice,
  updateDeviceFields,
  updatePlacement,
  updateSetupStage,
} from "#/orpc/device/repository";
import { addressRangeSchema, deviceFieldsSchema } from "#/orpc/device/validation";
import { recordEvents } from "#/orpc/event/record.server";
import { isSetupSection } from "#/orpc/setup/plan";
import { activateWithMonitorAccount, readCdpOverSsh } from "#/orpc/setup/service";
import { applyNetworkTree } from "#/orpc/topology/service";
import { m } from "#/paraglide/messages";

const log = createLogger("device");

/*===== Device Detail =====*/
const RECENT_EVENTS = 20;

/** `Gi0/2` before `Gi0/10`; physical ports first, then port-channels, then VLANs. */
function portOrder(name: string): [number, string] {
  const group = name.startsWith("Po") ? 1 : name.startsWith("Vl") ? 2 : 0;
  return [group, name];
}
const collator = new Intl.Collator("en", { numeric: true });

/** The device page in one call: the device, its ports with their links and traffic now, and its latest events. */
export async function readDeviceDetail({
  db,
  deviceId,
}: {
  db: Database;
  deviceId: number;
}): Promise<{ kind: "success"; detail: DeviceDetail } | { kind: "not-found" }> {
  const summary = await findDeviceSummary({ db, deviceId });
  if (!summary) return { kind: "not-found" };
  const [ports, links, events] = await Promise.all([
    findPorts({ db, deviceId }),
    findDeviceLinks({ db, deviceId }),
    findRecentEvents({ db, deviceId, limit: RECENT_EVENTS }),
  ]);

  /*------ Each Port's Far End ------*/
  // A link names this device's port on its own end; a port-channel's members point at the same far end.
  const peers = new Map<string, DevicePort["peer"]>();
  let uplinkPort: string | null = null;
  for (const row of links) {
    const mine = row.aDeviceId === deviceId ? "a" : "b";
    const port = mine === "a" ? row.aPort : row.bPort;
    const peer =
      mine === "a"
        ? { linkId: row.id, deviceId: row.bDeviceId, name: row.bName ?? row.bLabel ?? "?", port: row.bPort }
        : { linkId: row.id, deviceId: row.aDeviceId, name: row.aName, port: row.aPort };
    for (const name of [port, ...(row.members?.[mine] ?? [])]) if (name) peers.set(name, peer);
    if (port && peer.deviceId !== null && peer.deviceId === summary.parentDeviceId) uplinkPort = port;
  }

  const sorted = ports.toSorted((a, b) => {
    const [groupA, nameA] = portOrder(a.name);
    const [groupB, nameB] = portOrder(b.name);
    return groupA - groupB || collator.compare(nameA, nameB);
  });

  const { parentDeviceId: _parent, ...device } = summary;
  return {
    kind: "success",
    detail: {
      device: {
        ...device,
        kind: device.kind as DeviceKind,
        side: device.side as DeviceSide | null,
        icon: knownIcon(device.icon),
        setupStage: knownStage(device.setupStage),
        state: (device.state ?? "unknown") as DeviceState,
        since: device.since ?? null,
        rttMs: device.rttMs ?? null,
        lastPingAt: device.lastPingAt ?? null,
        lastSnmpAt: device.lastSnmpAt ?? null,
        uptimeSeconds: device.uptimeSeconds ?? null,
      },
      ports: sorted.map(({ ifIndex: _ifIndex, ...port }) => ({ ...port, peer: peers.get(port.name) ?? null })),
      uplinkPortId: sorted.find((port) => port.name === uplinkPort)?.id ?? null,
      events: events.map((row) => ({ ...row, type: row.type as EventType })),
    },
  };
}

/** A stored kind as one the app knows; a value written by hand into the database counts as `other`. */
const knownKind = (kind: string): DeviceKind =>
  DEVICE_KINDS.includes(kind as DeviceKind) ? (kind as DeviceKind) : "other";

/** A stored add-flow stage the app knows; anything else counts as finished. */
const knownStage = (stage: string | null): SetupStage | null =>
  SETUP_STAGES.includes(stage as SetupStage) ? (stage as SetupStage) : null;

/** Every device's ID, name and kind, by name. */
export async function listDevices({ db }: { db: Database }) {
  const rows = await findDeviceNames({ db });
  return rows.map((row) => ({ ...row, kind: knownKind(row.kind) }));
}

/** The devices page: every device, a device the collector hasn't seen yet as `unknown`. */
export async function listDeviceRows({ db }: { db: Database }) {
  const rows = await findDeviceRows({ db });
  return rows.map((row) => ({
    ...row,
    kind: knownKind(row.kind),
    state: (row.state ?? "unknown") as DeviceState,
    missing: (row.missing ?? []).filter(isSetupSection),
    setupStage: knownStage(row.setupStage),
    icon: knownIcon(row.icon),
  }));
}

/*===== Adding a Device =====*/
/** The add form's choices: buildings with their floors, and every device as a possible parent. */
export async function readDeviceFormOptions({ db }: { db: Database }): Promise<DeviceFormOptions> {
  const { buildings, areas, devices } = await findFormOptions({ db });
  return {
    buildings: buildings.map((row) => ({
      ...row,
      areas: areas.filter((entry) => entry.buildingId === row.id).map(({ id, name }) => ({ id, name })),
    })),
    devices: devices.map((row) => ({ ...row, kind: knownKind(row.kind) })),
  };
}

type CreateDeviceResult = DeviceCreateOutput | { kind: "invalid"; fields: Record<string, string> };

/** Field messages for a building, floor or parent that doesn't exist or doesn't fit; empty when they all do. */
async function checkPlace({
  db,
  place,
}: {
  db: Database;
  place: { buildingId: number; areaId: number | null; parentDeviceId: number | null };
}): Promise<Record<string, string>> {
  const [building, area, parent] = await Promise.all([
    buildingExists({ db, buildingId: place.buildingId }),
    place.areaId === null ? true : areaInBuilding({ db, areaId: place.areaId, buildingId: place.buildingId }),
    place.parentDeviceId === null ? true : deviceExists({ db, deviceId: place.parentDeviceId }),
  ]);
  const fields: Record<string, string> = {};
  if (!building) fields.buildingId = m.device_error_building();
  else if (!area) fields.areaId = m.device_error_area();
  if (!parent) fields.parentDeviceId = m.device_error_parent();
  return fields;
}

/**
 * Stores a device an admin typed in (`source` `manual`). Without a floor it waits in the map's devices panel.
 *
 * - An access point or other device is only pinged, from the collector's next round.
 * - A switch or core is added only if the monitor's own SSH sign-in works (PLAN.md 3.10). The monitor first reads its
 *   `show version` at the address, which names a switch left without a name by its hostname; when that fails nothing
 *   is stored and `not-ready` says why. Then the device is stored and the monitor signs in again by the row (backing
 *   its config up, reading the template's lines it lacks): a simulated switch's SSH server is found by the device's
 *   ID. Should that second sign-in fail, the device is deleted again.
 *
 * @param account The monitor's own account; null when it isn't set (`not-ready` `off` for a switch).
 * @param identify Replaces the first look at the address (tests, or a range that has looked already).
 * @param activate Replaces the monitor's sign-in by the row and the start of monitoring (tests).
 * @returns `invalid` with per-field messages: a name or address that breaks a rule, an address another device has, a
 * building, floor or parent that doesn't exist or doesn't fit.
 */
export async function createDevice({
  db,
  input,
  account = archiveAccount(),
  identify = identifySwitch,
  activate = activateWithMonitorAccount,
}: {
  db: Database;
  input: DeviceCreateInput;
  account?: SshCredentials | null;
  identify?: typeof identifySwitch;
  activate?: typeof activateWithMonitorAccount;
}): Promise<CreateDeviceResult> {
  const setup = kindNeedsSetup(input.kind);
  const parsed = deviceFieldsSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  const { mgmtIp } = parsed.data;
  let { name, model } = parsed.data;
  const named = name !== "";

  /*------ References ------*/
  const [fields, taken] = await Promise.all([checkPlace({ db, place: input }), findDeviceByIp({ db, mgmtIp })]);
  if (!named && !setup) fields.name = m.device_error_name_required();
  if (taken) fields.mgmtIp = m.device_error_ip_taken({ name: taken.name });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  /*------ The Monitor's First Look ------*/
  if (setup) {
    if (!account) return { kind: "not-ready", cause: "off", reason: "" };
    const found = await identify({ address: mgmtIp, account });
    if (found.kind === "silent")
      return { kind: "not-ready", cause: "failed", reason: "nothing answered SSH (port 22)" };
    if (found.kind === "failed") return { kind: "not-ready", cause: "failed", reason: found.reason };
    if (!named) name = found.facts.hostname;
    model ??= found.facts.model;
  }

  /*------ Row ------*/
  let id: number;
  try {
    const row = await insertDevice({
      db,
      values: {
        name,
        model,
        mgmtIp,
        kind: input.kind,
        buildingId: input.buildingId,
        areaId: input.areaId,
        parentDeviceId: input.parentDeviceId,
        // The monitor's sign-in by the row turns these on.
        snmpEnabled: false,
        sshEnabled: false,
        source: "manual",
      },
    });
    id = row.id;
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "invalid", fields: { mgmtIp: m.device_error_ip_in_use() } };
    throw error;
  }
  if (!setup) return { kind: "added", id, name, missing: [] };

  /*------ The Monitor's Sign-In by the Row ------*/
  const checked = await activate({ db, deviceId: id });
  if (checked.kind === "ready") return { kind: "added", id, name, missing: checked.missing };
  await deleteDevice({ db, deviceId: id });
  if (checked.kind === "failed") return { kind: "not-ready", cause: "failed", reason: checked.reason };
  return { kind: "not-ready", cause: "off", reason: "" };
}

/*===== The Add Flow: a Switch =====*/
/**
 * Models that are usually a campus or building core: a chassis, or a stackable that routes. Only a first guess: the
 * admin confirms the kind in the flow's second stage.
 */
const CORE_MODEL = /WS-C4[59]\d{2}|C9[45]\d{2}|WS-C3[78][57]0|WS-C6[58]\d{2}|C68\d{2}|N[3-9]K-/i;

export const guessSwitchKind = (model: string | null): "switch" | "core" =>
  model && CORE_MODEL.test(model) ? "core" : "switch";

/** Field messages for a building that doesn't exist; empty without one or when it does. */
async function checkBuilding({
  db,
  buildingId,
}: {
  db: Database;
  buildingId: number | null;
}): Promise<Record<string, string>> {
  if (buildingId === null || (await buildingExists({ db, buildingId }))) return {};
  return { buildingId: m.device_error_building() };
}

/**
 * The add flow's first stage (`device.addSwitch`). The monitor signs in at the address with its own account and reads
 * `show version`; the switch is stored named by its hostname, its kind guessed from its model, unfinished (stage
 * `kind`). Then the monitor signs in by the row as `activateWithMonitorAccount` does (backing the config up, pinning
 * the host key, finding the template's sections it lacks), reads its CDP over SSH, and the network tree runs. When the
 * sign-in by the row fails, the row goes again.
 *
 * @param identify Replaces the first look at the address (tests).
 * @param activate Replaces the monitor's sign-in by the row (tests).
 * @param readCdp Replaces the CDP read over SSH (tests).
 * @returns `invalid` with per-field messages: an address that isn't one or is another device's, a building that
 * doesn't exist. `unfinished` when an unfinished switch already has the address.
 */
export async function addSwitch({
  db,
  input,
  account = archiveAccount(),
  identify = identifySwitch,
  activate = activateWithMonitorAccount,
  readCdp = readCdpOverSsh,
}: {
  db: Database;
  input: DeviceAddSwitchInput;
  account?: SshCredentials | null;
  identify?: typeof identifySwitch;
  activate?: typeof activateWithMonitorAccount;
  readCdp?: typeof readCdpOverSsh;
}): Promise<DeviceAddSwitchOutput | { kind: "invalid"; fields: Record<string, string> }> {
  const parsed = deviceFieldsSchema.pick({ mgmtIp: true }).safeParse(input);
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  const { mgmtIp } = parsed.data;

  /*------ References ------*/
  const [fields, taken] = await Promise.all([
    checkBuilding({ db, buildingId: input.buildingId }),
    findDeviceByIp({ db, mgmtIp }),
  ]);
  if (taken?.setupStage) return { kind: "unfinished", deviceId: taken.id, name: taken.name };
  if (taken) Object.assign(fields, { mgmtIp: m.device_error_ip_taken({ name: taken.name }) });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  /*------ The Monitor's First Look ------*/
  if (!account) return { kind: "not-ready", cause: "off", reason: "" };
  const found = await identify({ address: mgmtIp, account });
  if (found.kind === "silent") return { kind: "not-ready", cause: "silent", reason: "" };
  if (found.kind === "failed") return { kind: "not-ready", cause: "failed", reason: found.reason };
  const { hostname: name, model } = found.facts;

  /*------ Row ------*/
  let deviceId: number;
  try {
    const row = await insertDevice({
      db,
      values: {
        name,
        model,
        mgmtIp,
        kind: guessSwitchKind(model),
        buildingId: input.buildingId,
        // The monitor's sign-in by the row turns these on.
        snmpEnabled: false,
        sshEnabled: false,
        setupStage: "kind",
        source: "manual",
      },
    });
    deviceId = row.id;
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "invalid", fields: { mgmtIp: m.device_error_ip_in_use() } };
    throw error;
  }

  /*------ The Monitor's Sign-In by the Row ------*/
  const checked = await activate({ db, deviceId });
  if (checked.kind !== "ready") {
    await deleteDevice({ db, deviceId });
    if (checked.kind === "failed") return { kind: "not-ready", cause: "failed", reason: checked.reason };
    return { kind: "not-ready", cause: "off", reason: "" };
  }

  /*------ Where It Hangs ------*/
  // Without its CDP, the tree still places it from its neighbours' reports, after their next hourly read.
  const cdp = await readCdp({ db, deviceId, account });
  if (cdp.kind === "failed") log.warn({ deviceId, reason: cdp.reason }, "reading cdp over ssh failed");
  const moved = await applyNetworkTree({ db });
  if (moved.length > 0) log.info({ changes: moved }, "upstream devices set from the network tree");

  log.info({ deviceId, name, mgmtIp }, "switch added");
  return { kind: "added", deviceId, name };
}

/**
 * Confirms an unfinished switch's kind (`device.confirmKind`) and moves it on to the set-up stage. Then the network
 * tree runs: a new core can complete it.
 */
export async function confirmSwitchKind({
  db,
  deviceId,
  kind,
}: {
  db: Database;
  deviceId: number;
  kind: "switch" | "core";
}): Promise<boolean> {
  if (!(await updateSetupStage({ db, deviceId, stage: "setup", kind }))) return false;
  const moved = await applyNetworkTree({ db });
  if (moved.length > 0) log.info({ changes: moved }, "upstream devices set from the network tree");
  return true;
}

/** Moves an unfinished switch on to the check stage, or marks it finished (`device.setStage`). */
export async function setSetupStage({
  db,
  deviceId,
  stage,
}: {
  db: Database;
  deviceId: number;
  stage: "check" | "done";
}): Promise<boolean> {
  const found = await updateSetupStage({ db, deviceId, stage: stage === "done" ? null : stage });
  if (found && stage === "done") log.info({ deviceId }, "switch finished");
  return found;
}

/*===== The Add Flow: Another Device =====*/
/**
 * Stores an access point or other device an admin typed in (`device.addOther`, `source` `manual`), only pinged, from
 * the collector's next round. It hangs from nothing until it is linked to a switch.
 *
 * @returns `invalid` with per-field messages: a missing or long name, an address that isn't one or is another
 * device's, a building that doesn't exist.
 */
export async function addOtherDevice({
  db,
  input,
}: {
  db: Database;
  input: DeviceAddOtherInput;
}): Promise<{ kind: "added"; deviceId: number; name: string } | { kind: "invalid"; fields: Record<string, string> }> {
  const parsed = deviceFieldsSchema.safeParse({ ...input, model: "" });
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  const { name, mgmtIp } = parsed.data;

  const [fields, taken] = await Promise.all([
    checkBuilding({ db, buildingId: input.buildingId }),
    findDeviceByIp({ db, mgmtIp }),
  ]);
  if (name === "") Object.assign(fields, { name: m.device_error_name_required() });
  if (taken) Object.assign(fields, { mgmtIp: m.device_error_ip_taken({ name: taken.name }) });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  try {
    const row = await insertDevice({
      db,
      values: {
        name,
        mgmtIp,
        kind: input.kind,
        icon: input.kind === "other" ? input.icon : null,
        buildingId: input.buildingId,
        snmpEnabled: false,
        sshEnabled: false,
        source: "manual",
      },
    });
    log.info({ deviceId: row.id, name, mgmtIp, kind: input.kind }, "device added");
    return { kind: "added", deviceId: row.id, name };
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "invalid", fields: { mgmtIp: m.device_error_ip_in_use() } };
    throw error;
  }
}

/*===== Adding a Range =====*/
/** Addresses checked at once: most of a range is silent, and each silent one waits out the probe. */
const RANGE_PROBES = 32;
/** Switches signed in to and added at once: each holds SSH sessions and a few database connections. */
const RANGE_SIGN_INS = 4;

type RangeCheck =
  | { kind: "invalid"; fields: Record<string, string> }
  | { kind: "off" }
  | { kind: "ready"; addresses: string[]; account: SshCredentials };

/** Checks a range before any address is tried: the addresses, the place the switches go, the monitor's account. */
export async function checkDeviceRange({
  db,
  input,
}: {
  db: Database;
  input: DeviceAddRangeInput;
}): Promise<RangeCheck> {
  const parsed = addressRangeSchema.safeParse(input);
  const fields = parsed.success ? {} : issuesToErrorData(parsed.error.issues).fields;
  Object.assign(fields, await checkPlace({ db, place: input }));
  if (!parsed.success || Object.keys(fields).length > 0) return { kind: "invalid", fields };
  const account = archiveAccount();
  if (!account) return { kind: "off" };
  return { kind: "ready", addresses: addressesBetween(parsed.data), account };
}

const outcome = (address: string, rest: Partial<RangeAddress> & Pick<RangeAddress, "outcome">): RangeAddress => ({
  address,
  name: null,
  deviceId: null,
  missing: [],
  reason: "",
  ...rest,
});

/**
 * Adds every switch in a checked range (`checkDeviceRange`) the monitor's own account signs in to, as `createDevice`
 * adds one: named by its hostname, monitored, its config backed up. Addresses a device already has are left alone;
 * where nothing answers, or the sign-in fails, nothing is stored.
 *
 * @param identify Replaces the first look at each address (tests).
 * @param activate Replaces the monitor's sign-in by the row and the start of monitoring (tests).
 */
export async function* addDeviceRange({
  db,
  input,
  addresses,
  account,
  identify = identifySwitch,
  activate = activateWithMonitorAccount,
}: {
  db: Database;
  input: DeviceAddRangeInput;
  addresses: string[];
  account: SshCredentials;
  identify?: typeof identifySwitch;
  activate?: typeof activateWithMonitorAccount;
}): AsyncGenerator<RangeAddress> {
  const known = await findDevicesByIps({ db, addresses });
  const signIn = limiter(RANGE_SIGN_INS);

  const one = async (address: string): Promise<RangeAddress> => {
    const existing = known.get(address);
    if (existing) return outcome(address, { outcome: "exists", name: existing.name, deviceId: existing.id });
    try {
      // The probe waits out silence on its own; the sign-in and the add wait their turn.
      const found = await identify({ address, account });
      if (found.kind === "silent") return outcome(address, { outcome: "silent" });
      if (found.kind === "failed") return outcome(address, { outcome: "failed", reason: found.reason });
      const name = found.facts.hostname;
      const created = await signIn(() =>
        createDevice({
          db,
          input: {
            name,
            mgmtIp: address,
            kind: "switch",
            buildingId: input.buildingId,
            areaId: input.areaId,
            parentDeviceId: input.parentDeviceId,
            model: "",
          },
          account,
          // Looked at already: the switch isn't asked twice.
          identify: async () => found,
          activate,
        }),
      );
      switch (created.kind) {
        case "added":
          return outcome(address, { outcome: "added", name, deviceId: created.id, missing: created.missing });
        case "not-ready":
          return outcome(address, { outcome: "failed", name, reason: created.reason });
        case "invalid":
          // Another request took the address meanwhile, or the hostname breaks a name rule.
          return outcome(address, { outcome: "failed", name, reason: Object.values(created.fields).join(" ") });
      }
    } catch (error) {
      // One address going wrong mustn't end the others, which may still be adding.
      log.error({ err: error, address }, "adding an address of a range failed");
      return outcome(address, { outcome: "failed", reason: "an unexpected error (see the server log)" });
    }
  };

  yield* settleEach({ items: addresses, size: RANGE_PROBES, work: one });
}

/*===== Group Actions =====*/
/** Removes the selected devices (`device.remove`). The collector drops them from its next round. */
export async function removeDevices({ db, deviceIds }: { db: Database; deviceIds: number[] }): Promise<number> {
  const removed = await deleteDevices({ db, deviceIds: [...new Set(deviceIds)] });
  log.info({ deviceIds, removed }, "devices removed");
  return removed;
}

/**
 * Moves the selected devices to one building and floor (`device.move`). Their upstream devices stay: the network tree
 * sets those.
 *
 * @returns `invalid` with per-field messages: the building or floor don't exist or don't fit.
 */
export async function moveDevices({
  db,
  input,
}: {
  db: Database;
  input: DeviceMoveInput;
}): Promise<{ kind: "moved"; moved: number } | { kind: "invalid"; fields: Record<string, string> }> {
  const deviceIds = [...new Set(input.deviceIds)];
  const fields = await checkPlace({
    db,
    place: { buildingId: input.buildingId, areaId: input.areaId, parentDeviceId: null },
  });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  const moved = await updatePlacement({ db, ...input, deviceIds });
  log.info({ deviceIds, buildingId: input.buildingId, areaId: input.areaId, moved }, "devices moved");
  return { kind: "moved", moved };
}

/*===== Editing a Device =====*/
/** The edit sheet: the device's fields now, and where it is and hangs, which it only shows. */
export async function readDeviceEditOptions({
  db,
  deviceId,
}: {
  db: Database;
  deviceId: number;
}): Promise<{ kind: "success"; options: DeviceEditOptions } | { kind: "not-found" }> {
  const row = await findEditableDevice({ db, deviceId });
  if (!row) return { kind: "not-found" };
  return { kind: "success", options: { device: { ...row, kind: knownKind(row.kind), icon: knownIcon(row.icon) } } };
}

/** One field of a `device_edited` event: the values before and after. */
type DeviceEditChange = { field: DeviceEditField; from: string | null; to: string | null };

type UpdateDeviceResult =
  | { kind: "updated"; changed: DeviceEditField[] }
  | { kind: "not-found" }
  | { kind: "invalid"; fields: Record<string, string> };

/**
 * Saves the edit sheet (`device.update`) and records what changed as one `device_edited` event, each field with its
 * value before and after. A switch or core keeps its stored name and model: they are its own (`show version`). The
 * monitoring flags stay as they are, so a switch marked a core by mistake keeps being polled when marked back. Then the
 * network tree runs: a new core, or an address CDP now matches, can complete it.
 *
 * @param actor Who saved it, for the event: the account's name.
 * @returns `invalid` with per-field messages: a name or address that breaks a rule, an address another device has, an
 * access point without a name.
 */
export async function updateDevice({
  db,
  input,
  actor,
}: {
  db: Database;
  input: DeviceUpdateInput;
  actor: string;
}): Promise<UpdateDeviceResult> {
  const current = await findEditableDevice({ db, deviceId: input.deviceId });
  if (!current) return { kind: "not-found" };
  const ownName = kindNeedsSetup(input.kind);
  const parsed = deviceFieldsSchema.safeParse(
    ownName ? { ...input, name: current.name, model: current.model ?? "" } : input,
  );
  if (!parsed.success) return { kind: "invalid", fields: issuesToErrorData(parsed.error.issues).fields };
  const { name, mgmtIp, model } = parsed.data;

  /*------ References ------*/
  const fields: Record<string, string> = {};
  if (name === "") fields.name = m.device_error_name_required();
  const taken = await findDeviceByIp({ db, mgmtIp });
  if (taken && taken.id !== input.deviceId) fields.mgmtIp = m.device_error_ip_taken({ name: taken.name });
  if (Object.keys(fields).length > 0) return { kind: "invalid", fields };

  /*------ What Changed ------*/
  // Only an other device has an icon.
  const next = { kind: input.kind, mgmtIp, name, model, icon: input.kind === "other" ? input.icon : null };
  const changes = (Object.keys(next) as Array<keyof typeof next>).flatMap((field): DeviceEditChange[] =>
    (current[field] ?? null) === (next[field] ?? null)
      ? []
      : [{ field, from: current[field] ?? null, to: next[field] ?? null }],
  );
  if (changes.length === 0) return { kind: "updated", changed: [] };

  /*------ Save ------*/
  try {
    await db.transaction(async (tx) => {
      await updateDeviceFields({ db: tx, deviceId: input.deviceId, values: next });
      await recordEvents({
        db: tx,
        events: [{ type: "device_edited", deviceId: input.deviceId, actorUser: actor, data: { changes } }],
      });
    });
  } catch (error) {
    if (isUniqueViolation(error)) return { kind: "invalid", fields: { mgmtIp: m.device_error_ip_in_use() } };
    throw error;
  }
  log.info({ deviceId: input.deviceId, changed: changes.map((change) => change.field) }, "device edited");
  const moved = await applyNetworkTree({ db });
  if (moved.length > 0) log.info({ changes: moved }, "upstream devices set from the network tree");
  return { kind: "updated", changed: changes.map((change) => change.field) };
}
