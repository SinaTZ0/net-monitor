import { createHash } from "node:crypto";

import type { Database } from "#/db/client.server";
import { env } from "#/env.server";
import { settleEach } from "#/lib/concurrency";
import { createLogger } from "#/lib/logger.server";
import { SETUP_STAGES } from "#/lib/network-constants";
import type { DeviceKind, SetupStage } from "#/lib/network-constants";
import { findFetchStatus, findVersion } from "#/orpc/config/repository";
import { archiveAccount, fetchAndStoreConfig, targetOf } from "#/orpc/config/service";
import { ConfigFetchError, execOnce, fetchSwitchConfig, openShell } from "#/orpc/config/ssh.server";
import type { SshCredentials, SshTarget, SwitchShell } from "#/orpc/config/ssh.server";
import type { SetupCheckResult, SetupPlanView, SetupPrepared, SetupStepEvent } from "#/orpc/setup/contract";
import { planSetup, unmetExpectations } from "#/orpc/setup/plan";
import type { SetupChange, SetupNote, SetupPlan, SetupSection, SetupSettings, SwitchState } from "#/orpc/setup/plan";
import { activateDevice, countSyslogSince, findSetupDevice, saveDeviceFacts } from "#/orpc/setup/repository";
import {
  managementInterface,
  parseAccessList,
  parseCdpDetail,
  parseSessionSource,
  parseShowVersion,
  parseSnmpUsers,
  refusalOf,
  vtyAccessClasses,
} from "#/orpc/setup/switch-text";
import type { SnmpUser, SwitchFacts } from "#/orpc/setup/switch-text";
import { saveCdpNeighbors } from "#/orpc/topology/repository";
import { m } from "#/paraglide/messages";
import { waitForSimSsh } from "#/sim/ssh-target";

const log = createLogger("setup");

/*===== Device Setup =====*/
// The setup page's work (PLAN.md 3.10): sign in to a monitored switch with the monitor's own account (every stored
// switch takes it, and it is privilege 15), back it up, plan the template's missing lines (`plan.ts`), type them,
// check them, undo them if anything fails, and monitor it with them.

/*===== Settings =====*/
/** IOS takes a `?` as a request for help and a space as the end of a word: a secret with either can't be typed. */
const typeable = (secret: string) => secret !== "" && !/[\s?]/.test(secret);

/** What the environment gives the page; null `monitor` turns it off. */
export function setupEnvironment() {
  const ntpServer = env.SWITCH_NTP_SERVER || env.MONITOR_ADDRESS;
  const snmp =
    env.SNMP_AUTH_KEY && env.SNMP_PRIV_KEY && typeable(env.SNMP_AUTH_KEY) && typeable(env.SNMP_PRIV_KEY)
      ? { user: env.SNMP_USER, authKey: env.SNMP_AUTH_KEY, privKey: env.SNMP_PRIV_KEY }
      : null;
  return { monitor: env.MONITOR_ADDRESS || null, ntpServer, snmp, account: archiveAccount() };
}

const settingsView = () => {
  const environment = setupEnvironment();
  return {
    monitor: environment.monitor ?? "",
    ntpServer: environment.ntpServer,
    snmp: environment.snmp !== null,
    account: environment.account !== null,
  };
};

/** What the setup signs in with: the monitor's own account, or `no-account` when the server has none set. */
const monitorAccount = (): SshCredentials | { kind: "no-account" } => archiveAccount() ?? { kind: "no-account" };

/*===== Reading =====*/
/** The devices page's settings summary (the switches lacking parts of the template are on its list). */
export function readSetupSettings() {
  return settingsView();
}

export async function readSetupDevice({ db, deviceId }: { db: Database; deviceId: number }) {
  const found = await findSetupDevice({ db, deviceId });
  if (!found) return null;
  const setupStage = SETUP_STAGES.includes(found.setupStage as SetupStage) ? (found.setupStage as SetupStage) : null;
  return { settings: settingsView(), device: { ...found, kind: found.kind as DeviceKind, setupStage } };
}

/*===== Preparing =====*/
export type SetupFailure =
  | { kind: "not-found" }
  | { kind: "off" }
  /** The monitor's own account (`SWITCH_SSH_USER`, `SWITCH_SSH_PASSWORD`) isn't set. */
  | { kind: "no-account" }
  | { kind: "failed"; reason: string };

type SwitchReading = {
  target: SshTarget;
  hostKey: string | null;
  backup: { versionId: number; stored: boolean };
  facts: SwitchFacts;
  settings: SetupSettings;
  plan: SetupPlan;
  planHash: string;
};

/** Why the switch couldn't be read, as the admin reads it: what went wrong, never the password. */
const reasonOf = (error: unknown) => {
  if (error instanceof ConfigFetchError) return error.message;
  throw error;
};

/**
 * Backs the switch up (a config version marked `setup`, which also pins its SSH host key the first time), reads what
 * the plan needs, and plans. Nothing on the switch changes.
 */
async function readSwitch({
  db,
  deviceId,
  account,
  clock,
  trigger = "setup",
}: {
  db: Database;
  deviceId: number;
  account: SshCredentials;
  clock: boolean;
  /** `setup` before the page types anything; `manual` when the monitor only checks the switch with its own account. */
  trigger?: "setup" | "manual";
}): Promise<SwitchReading | SetupFailure> {
  const environment = setupEnvironment();
  if (!environment.monitor) return { kind: "off" };
  const found = await findSetupDevice({ db, deviceId });
  if (!found) return { kind: "not-found" };

  /*------ Backup ------*/
  const backup = await fetchAndStoreConfig({ db, deviceId, trigger, account });
  if (backup.kind === "not-found") return backup;
  if (backup.kind === "off") return { kind: "off" };
  if (backup.kind === "failed") return backup;
  const version = await findVersion({ db, versionId: backup.versionId });
  const status = await findFetchStatus({ db, deviceId });
  const hostKey = status?.hostKey ?? null;
  const target = targetOf(found);
  const config = version!.content;

  /*------ What the Plan Needs ------*/
  try {
    const run = async (command: string) => (await execOnce({ target, credentials: account, command, hostKey })).output;
    const facts = parseShowVersion(await run("show version"));
    const mgmt = managementInterface({ config, address: found.mgmtIp });
    const accessList = mgmt?.accessGroup
      ? parseAccessList({ output: await run(`show ip access-lists ${mgmt.accessGroup}`), name: mgmt.accessGroup })
      : null;
    const vtyAccessLists: SwitchState["vtyAccessLists"] = [];
    for (const name of vtyAccessClasses(config)) {
      vtyAccessLists.push({ name, list: parseAccessList({ output: await run(`show ip access-lists ${name}`), name }) });
    }
    const sessionSource = parseSessionSource(await run("show users"));
    const snmpUsers = environment.snmp ? parseSnmpUsers(await run("show snmp user")) : [];

    const settings: SetupSettings = {
      monitor: environment.monitor,
      self: found.mgmtIp,
      ntpServer: environment.ntpServer,
      clock,
      snmp: environment.snmp,
    };
    const plan = planSetup({ state: { config, accessList, vtyAccessLists, sessionSource, snmpUsers }, settings });
    return {
      target,
      hostKey,
      backup: { versionId: backup.versionId, stored: backup.kind === "stored" },
      facts,
      settings,
      plan,
      planHash: hashPlan({ deviceId, plan }),
    };
  } catch (error) {
    return { kind: "failed", reason: reasonOf(error) };
  }
}

/** Names the plan by what would be typed (secrets included, hashed), so applying knows nothing changed in between. */
const hashPlan = ({ deviceId, plan }: { deviceId: number; plan: SetupPlan }) =>
  createHash("sha256")
    .update(JSON.stringify({ deviceId, changes: plan.changes.map((change) => change.commands) }))
    .digest("hex");

export async function prepareSetup({
  db,
  deviceId,
  clock,
}: {
  db: Database;
  deviceId: number;
  clock: boolean;
}): Promise<SetupPrepared | SetupFailure> {
  const account = monitorAccount();
  if ("kind" in account) return account;
  const reading = await readSwitch({ db, deviceId, account, clock });
  if ("kind" in reading) return reading;
  await saveDeviceFacts({ db, deviceId, facts: reading.facts });
  return {
    facts: reading.facts,
    hostKey: reading.hostKey,
    backup: reading.backup,
    plan: planView(reading.plan),
    planHash: reading.planHash,
  };
}

/*------ The Plan, Worded ------*/
function planView(plan: SetupPlan): SetupPlanView {
  return {
    changes: plan.changes.map((change) => ({ section: change.section, shown: change.shown })),
    present: plan.present,
    notes: plan.notes.map(noteView),
  };
}

function noteView(note: SetupNote): SetupPlanView["notes"][number] {
  switch (note.code) {
    case "no-interface":
      return { level: "warning", text: m.setup_note_no_interface() };
    case "no-access-group":
      return { level: "info", text: m.setup_note_no_access_group({ interface: note.interface }) };
    case "access-list-missing":
      return { level: "info", text: m.setup_note_access_list_missing({ name: note.name }) };
    case "access-list-unsupported":
      return { level: "warning", text: m.setup_note_access_list_unsupported({ name: note.name }) };
    case "access-list-top":
      return { level: "info", text: m.setup_note_access_list_top({ name: note.name }) };
    case "access-list-bottom":
      return { level: "info", text: m.setup_note_access_list_bottom({ name: note.name }) };
    case "access-list-before":
      return { level: "info", text: m.setup_note_access_list_before({ name: note.name, seq: note.seq }) };
    case "access-list-no-room":
      return { level: "warning", text: m.setup_note_access_list_no_room({ name: note.name, seq: note.seq }) };
    case "other-ntp-servers":
      return { level: "info", text: m.setup_note_other_ntp_servers({ servers: note.servers.join("، ") }) };
    case "logging-source-other":
      return { level: "info", text: m.setup_note_logging_source_other({ interface: note.interface }) };
    case "snmp-off":
      return { level: "warning", text: m.setup_note_snmp_off() };
    case "snmp-user-exists":
      return { level: "info", text: m.setup_note_snmp_user_exists({ user: note.user }) };
    case "vty-access-class":
      return { level: "warning", text: m.setup_note_vty_access_class({ name: note.name }) };
    case "vty-access-class-denies":
      return {
        level: "warning",
        text: m.setup_note_vty_access_class_denies({ name: note.name, monitor: note.monitor }),
      };
    case "monitor-address-mismatch":
      return {
        level: "warning",
        text: m.setup_note_monitor_address_mismatch({ seen: note.seen, configured: note.configured }),
      };
    case "vty-access-class-missing":
      return { level: "warning", text: m.setup_note_vty_access_class_missing({ name: note.name }) };
  }
}

/** A failure before anything is typed, as the admin reads it. */
export function failureText(failure: SetupFailure): string {
  switch (failure.kind) {
    case "failed":
      return m.setup_detail_read_failed({ reason: failure.reason });
    case "off":
      return m.setup_error_off();
    case "no-account":
      return m.setup_detail_no_account();
    case "not-found":
      return m.setup_error_not_found();
  }
}

/*===== Applying =====*/
const event = (
  step: SetupStepEvent["step"],
  status: SetupStepEvent["status"],
  detail: string | null = null,
  lines: string[] = [],
): SetupStepEvent => ({ step, status, detail, lines });

/** How long the page waits for the switch's first syslog message once the lines are in. */
const SYSLOG_WAIT_MS = 15_000;

/**
 * Types the plan in, checking as it goes; yields each step as it starts and ends. The access-list lines go first, in a
 * session of their own, and a fresh sign-in must work before anything else is typed. When the switch refuses a line,
 * or a line is missing afterwards, every line typed so far is undone, newest first. Nothing is saved to the
 * startup-config: a reload still returns the switch to what it had.
 *
 * Ends with a `finished` event: `done`, or `failed` with what happened.
 */
export async function* applySetup({
  db,
  deviceId,
  clock,
  planHash,
  now = () => new Date(),
}: {
  db: Database;
  deviceId: number;
  clock: boolean;
  planHash: string;
  now?: () => Date;
}): AsyncGenerator<SetupStepEvent, void> {
  const startedAt = now();

  /*------ The Same Plan ------*/
  yield event("check", "running");
  const signIn = monitorAccount();
  if ("kind" in signIn) {
    yield event("check", "failed", failureText(signIn));
    return yield event("finished", "failed", failureText(signIn));
  }
  const account = signIn;
  const reading = await readSwitch({ db, deviceId, account, clock });
  if ("kind" in reading) {
    yield event("check", "failed", failureText(reading));
    return yield event("finished", "failed", failureText(reading));
  }
  if (reading.planHash !== planHash) {
    yield event("check", "failed", m.setup_detail_plan_changed());
    return yield event("finished", "failed", m.setup_detail_plan_changed());
  }
  yield event("check", "done");

  const { target, hostKey, plan, settings } = reading;
  const access = plan.changes.filter((change) => change.section === "access");
  const rest = plan.changes.filter((change) => change.section !== "access");
  const applied: SetupChange[] = [];

  /** Undoes what was typed, newest first; says what couldn't be. */
  async function* rollBack(reason: string): AsyncGenerator<SetupStepEvent, void> {
    if (applied.length === 0) {
      yield event("rollback", "skipped");
      return yield event("finished", "failed", reason);
    }
    yield event("rollback", "running");
    const undo = applied.toReversed().flatMap((change) => change.undo);
    const result = await typeLines({ target, account, hostKey, commands: undo });
    if (result.error || result.refusals.length > 0) {
      const detail = m.setup_detail_rollback_failed({ reason: result.error ?? result.refusals.join("; ") });
      yield event("rollback", "failed", detail, undo);
      return yield event("finished", "failed", `${reason} ${detail}`);
    }
    yield event("rollback", "done", null, undo);
    return yield event("finished", "failed", `${reason} ${m.setup_detail_rolled_back()}`);
  }

  /*------ Access List, Then a Fresh Sign-In ------*/
  if (access.length > 0) {
    const shown = access.flatMap((change) => change.shown);
    yield event("access", "running", null, shown);
    const result = await typeChanges({ target, account, hostKey, changes: access, applied });
    if (result) {
      yield event("access", "failed", result, shown);
      return yield* rollBack(result);
    }
    yield event("access", "done", null, shown);

    yield event("reach", "running");
    try {
      await execOnce({ target, credentials: account, command: "show clock", hostKey });
      yield event("reach", "done");
    } catch (error) {
      const detail = m.setup_detail_unreachable({ reason: reasonOf(error) });
      yield event("reach", "failed", detail);
      return yield* rollBack(detail);
    }
  } else {
    yield event("access", "skipped");
    yield event("reach", "skipped");
  }

  /*------ The Rest ------*/
  if (rest.length > 0) {
    const shown = rest.flatMap((change) => change.shown);
    yield event("apply", "running", null, shown);
    const result = await typeChanges({ target, account, hostKey, changes: rest, applied });
    if (result) {
      yield event("apply", "failed", result, shown);
      return yield* rollBack(result);
    }
    yield event("apply", "done", null, shown);
  } else {
    yield event("apply", "skipped");
  }

  /*------ Check Every Line ------*/
  if (applied.length > 0) {
    yield event("verify", "running");
    try {
      const { running } = await fetchSwitchConfig({ target, credentials: account, hostKey });
      const needsUsers = applied.some((change) => change.expect.some((entry) => entry.kind === "snmp-user"));
      const snmpUsers: SnmpUser[] = needsUsers
        ? parseSnmpUsers((await execOnce({ target, credentials: account, command: "show snmp user", hostKey })).output)
        : [];
      const missing = applied.filter(
        (change) => unmetExpectations({ expect: change.expect, config: running, snmpUsers }).length > 0,
      );
      if (missing.length > 0) {
        const detail = m.setup_detail_missing({ lines: missing.flatMap((change) => change.shown).join(" | ") });
        yield event("verify", "failed", detail);
        return yield* rollBack(detail);
      }
      yield event("verify", "done");
    } catch (error) {
      const detail = m.setup_detail_read_failed({ reason: reasonOf(error) });
      yield event("verify", "failed", detail);
      return yield* rollBack(detail);
    }
  } else {
    yield event("verify", "skipped");
  }

  /*------ Monitoring Starts ------*/
  yield event("activate", "running");
  await activateDevice({ db, deviceId, snmp: settings.snmp !== null });
  yield event("activate", "done");

  // The archive's own account: the next fetches sign in with it, so it must work now.
  yield event("archive", "running");
  const fetched = await fetchAndStoreConfig({ db, deviceId, trigger: "setup" });
  if (fetched.kind === "stored" || fetched.kind === "unchanged") yield event("archive", "done");
  else {
    const reason = fetched.kind === "failed" ? fetched.reason : m.setup_detail_no_account();
    yield event("archive", "warning", m.setup_detail_archive_failed({ reason }));
  }

  // The monitor's sign-in above is logged; seeing it arrive shows syslog reaches the monitor.
  yield event("syslog", "running");
  if (await waitForSyslog({ db, deviceId, since: startedAt })) yield event("syslog", "done");
  else yield event("syslog", "warning", m.setup_detail_no_syslog({ monitor: settings.monitor }));

  return yield event("finished", "done");
}

/** Waits for a message from the device, checking every second. */
async function waitForSyslog({ db, deviceId, since }: { db: Database; deviceId: number; since: Date }) {
  const deadline = Date.now() + SYSLOG_WAIT_MS;
  while (Date.now() < deadline) {
    if ((await countSyslogSince({ db, deviceId, since })) > 0) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}

/*------ Typing ------*/
/**
 * Types the changes in one configuration session, adding each one the switch took to `applied`. Stops at the first
 * line it refuses. Returns what went wrong, or null.
 */
async function typeChanges({
  target,
  account,
  hostKey,
  changes,
  applied,
}: {
  target: SshTarget;
  account: SshCredentials;
  hostKey: string | null;
  changes: SetupChange[];
  applied: SetupChange[];
}): Promise<string | null> {
  let shell: SwitchShell | null = null;
  try {
    shell = await openShell({ target, credentials: account, hostKey });
    await shell.run("configure terminal");
    for (const change of changes) {
      // Counted as typed from its first line: a half-typed change is undone too (its undo is safe on a part).
      applied.push(change);
      for (const command of change.commands) {
        const refusal = refusalOf(await shell.run(command));
        if (refusal) {
          await shell.run("end").catch(() => "");
          return m.setup_detail_refused({ line: change.shown.join(" "), said: refusal });
        }
      }
    }
    await shell.run("end");
    return null;
  } catch (error) {
    return m.setup_detail_session_failed({ reason: reasonOf(error) });
  } finally {
    shell?.close();
  }
}

/** Types lines in one configuration session, going on past any the switch refuses, which it lists (an undo). */
async function typeLines({
  target,
  account,
  hostKey,
  commands,
}: {
  target: SshTarget;
  account: SshCredentials;
  hostKey: string | null;
  commands: string[];
}): Promise<{ error: string | null; refusals: string[] }> {
  let shell: SwitchShell | null = null;
  const refusals: string[] = [];
  try {
    shell = await openShell({ target, credentials: account, hostKey });
    await shell.run("configure terminal");
    for (const command of commands) {
      const refusal = refusalOf(await shell.run(command));
      if (refusal) refusals.push(`${command}: ${refusal}`);
    }
    await shell.run("end");
    return { error: null, refusals };
  } catch (error) {
    return { error: reasonOf(error), refusals };
  } finally {
    shell?.close();
  }
}

/*===== Saving =====*/
/**
 * `write memory` with the monitor's account: what the setup typed survives a reload from now on. Then the archive reads
 * the switch again, which settles its "unsaved" flag.
 */
export async function saveOnSwitch({
  db,
  deviceId,
}: {
  db: Database;
  deviceId: number;
}): Promise<{ unsaved: boolean | null } | SetupFailure> {
  const account = monitorAccount();
  if ("kind" in account) return account;
  const found = await findSetupDevice({ db, deviceId });
  if (!found) return { kind: "not-found" };
  const status = await findFetchStatus({ db, deviceId });
  try {
    const { output } = await execOnce({
      target: targetOf(found),
      credentials: account,
      command: "write memory",
      hostKey: status?.hostKey ?? null,
    });
    const refusal = refusalOf(output);
    if (refusal || !/\[OK\]/.test(output)) {
      return { kind: "failed", reason: refusal ?? output.trim().split("\n").at(-1)?.trim() ?? "no answer" };
    }
  } catch (error) {
    return { kind: "failed", reason: reasonOf(error) };
  }
  const fetched = await fetchAndStoreConfig({ db, deviceId, trigger: "setup", account });
  if (fetched.kind !== "stored" && fetched.kind !== "unchanged") return { unsaved: null };
  return { unsaved: (await findFetchStatus({ db, deviceId }))?.unsaved ?? null };
}

/*===== With the Monitor's Own Account =====*/
export type MonitorCheck =
  | { kind: "ready"; missing: SetupSection[] }
  /** The monitor's account isn't set (`SWITCH_SSH_USER`, `SWITCH_SSH_PASSWORD`): nothing can sign in. */
  | { kind: "off" }
  /** The switch couldn't be reached, refused the account, or couldn't be read; `reason` is the SSH side's English. */
  | { kind: "failed"; reason: string }
  | { kind: "not-found" };

/**
 * For a switch that should already have the monitor's lines (just added, or set up by hand): signs in with the
 * monitor's own account and, if that works, monitors it. The sign-in backs the config up and pins the host
 * key, `show version` fills in the model, and the template's sections the switch still lacks are kept on the device,
 * which lists it on the setup page until they're added. The clock lines are optional, so they don't count as missing.
 * SNMP is polled only when the switch has the monitor's SNMP user and lets it in.
 *
 * Without `MONITOR_ADDRESS` nothing can be planned: only the sign-in is checked, and nothing counts as missing.
 */
export async function activateWithMonitorAccount({
  db,
  deviceId,
}: {
  db: Database;
  deviceId: number;
}): Promise<MonitorCheck> {
  const environment = setupEnvironment();
  const account = archiveAccount();
  if (!account) return { kind: "off" };
  // A device added a moment ago: the simulation gives it an SSH server within a few seconds.
  if (env.SIM_NETWORK) await waitForSimSsh({ id: deviceId });

  let missing: SetupSection[] = [];
  if (environment.monitor) {
    const reading = await readSwitch({ db, deviceId, account, clock: false, trigger: "manual" });
    if ("kind" in reading) return reading.kind === "off" || reading.kind === "no-account" ? { kind: "off" } : reading;
    await saveDeviceFacts({ db, deviceId, facts: reading.facts });
    missing = [...new Set(reading.plan.changes.map((change) => change.section))];
  } else {
    const fetched = await fetchAndStoreConfig({ db, deviceId, trigger: "manual", account });
    if (fetched.kind === "failed" || fetched.kind === "not-found") return fetched;
    if (fetched.kind === "off") return { kind: "off" };
  }

  // SNMP needs both the user and the access list's permit for the monitor.
  const snmp = environment.snmp !== null && !missing.includes("snmp") && !missing.includes("access");
  const found = await activateDevice({ db, deviceId, snmp, missing });
  return found ? { kind: "ready", missing } : { kind: "not-found" };
}

/*===== CDP Over SSH =====*/
/**
 * Reads the switch's `show cdp neighbors detail` with the monitor's account and stores its neighbours as the collector's
 * SNMP read does, so the network tree places a just-added switch before its first SNMP poll.
 *
 * @returns How many neighbours were stored, or the SSH side's reason it couldn't read them.
 */
export async function readCdpOverSsh({
  db,
  deviceId,
  account,
}: {
  db: Database;
  deviceId: number;
  account: SshCredentials;
}): Promise<{ kind: "read"; count: number } | { kind: "failed"; reason: string } | { kind: "not-found" }> {
  const found = await findSetupDevice({ db, deviceId });
  if (!found) return { kind: "not-found" };
  const status = await findFetchStatus({ db, deviceId });
  try {
    const { output } = await execOnce({
      target: targetOf(found),
      credentials: account,
      command: "show cdp neighbors detail",
      hostKey: status?.hostKey ?? null,
    });
    const now = new Date();
    const rows = parseCdpDetail(output).map((entry) => ({ ...entry, deviceId, lastSeenAt: now }));
    await saveCdpNeighbors({ db, rows });
    return { kind: "read", count: rows.length };
  } catch (error) {
    return { kind: "failed", reason: reasonOf(error) };
  }
}

/*===== Checking Several =====*/
/** Switches signed in to at once: each holds an SSH session and a few database connections. */
const CHECKS_AT_ONCE = 4;

/**
 * Checks each switch again as `activateWithMonitorAccount` does, a few at a time, and yields each one's outcome when it
 * is known. Run only once the monitor's account is known to be set (`archiveAccount()`).
 *
 * @param activate Replaces the monitor's sign-in by the row (tests).
 */
export async function* checkSwitches({
  db,
  deviceIds,
  activate = activateWithMonitorAccount,
}: {
  db: Database;
  deviceIds: number[];
  activate?: typeof activateWithMonitorAccount;
}): AsyncGenerator<SetupCheckResult> {
  const one = async (deviceId: number): Promise<SetupCheckResult> => {
    const result = { deviceId, missing: [], reason: "" };
    try {
      const checked = await activate({ db, deviceId });
      switch (checked.kind) {
        case "ready":
          return { ...result, outcome: checked.missing.length > 0 ? "missing" : "complete", missing: checked.missing };
        case "not-found":
          return { ...result, outcome: "not-found" };
        case "failed":
          return { ...result, outcome: "failed", reason: checked.reason };
        case "off":
          return { ...result, outcome: "failed", reason: "the monitor's SSH account isn't set" };
      }
    } catch (error) {
      // One switch going wrong mustn't end the others, which may still be signing in.
      log.error({ err: error, deviceId }, "checking a switch again failed");
      return { ...result, outcome: "failed", reason: "an unexpected error (see the server log)" };
    }
  };

  yield* settleEach({ items: [...new Set(deviceIds)], size: CHECKS_AT_ONCE, work: one });
}
