import { createSocket } from "node:dgram";

import { eq, sql } from "drizzle-orm";

import { hideCommandSecrets, parseSyslogLine, syslogFact } from "#/collector/syslog-parse";
import type { SyslogFact } from "#/collector/syslog-parse";
import { createFolds } from "#/collector/syslog-folds";
import { createConfigSessions, createSequenceTracker } from "#/collector/syslog-tracking";
import type { ConfigSession, SequenceGap } from "#/collector/syslog-tracking";
import { device, event, link, syslogMessage } from "#/db/schema";
import type { Database } from "#/db/client.server";
import { addFlapLine, startFlap } from "#/lib/mac-flap";
import type { IpDuplicateData, MacFlapData } from "#/lib/mac-flap";
import type { Logger } from "pino";
import { recordEvents } from "#/orpc/event/record.server";
import type { NewEvent } from "#/orpc/event/record.server";

/*===== Syslog Listener =====*/
// The collector's UDP syslog receiver (PLAN.md 3.2). Every datagram is stored in `syslog_message`; the ones the audit
// log cares about also become events (logins, configuration changes with their commands, port changes), each with its
// notification queued in the same transaction. Messages are handled one at a time, in arrival order: a session's
// commands must be seen before the `CONFIG_I` that closes it.

/** Failed logins from the same place this close together are one attempt (one line per auth method, PLAN.md 3.2). */
const FAILED_LOGIN_FOLD_MS = 15_000;
/** How often gaps and abandoned configuration sessions are checked. */
const TICK_MS = 5_000;
/** The device and link tables are read again this often, and at most this often when an unknown address writes. */
const DIRECTORY_MAX_AGE_MS = 60_000;
const DIRECTORY_MISS_RETRY_MS = 10_000;
/** Beyond this many messages waiting for the database, new ones are dropped (and counted) instead of eating memory. */
const MAX_BACKLOG = 20_000;

export type SyslogStats = {
  received: number;
  stored: number;
  events: number;
  /** Messages whose sender is no device's address. */
  unknown: number;
  dropped: number;
  failed: number;
  lastAt: string | null;
};

export type SyslogListener = { stats: () => SyslogStats; stop: () => Promise<void> };

type Incoming = { raw: string; source: string; at: Date };

/*===== Devices by Address =====*/
type Directory = {
  devices: Map<string, number>;
  /** Device → port → the link it belongs to: port events on links alert (PLAN.md 3.6). */
  linkPorts: Map<number, Map<string, number>>;
  readAt: number;
};

async function readDirectory(db: Database): Promise<Directory> {
  const devices = await db.select({ id: device.id, address: device.mgmtIp }).from(device);
  const links = await db
    .select({
      id: link.id,
      aDeviceId: link.aDeviceId,
      aPort: link.aPort,
      bDeviceId: link.bDeviceId,
      bPort: link.bPort,
      members: link.members,
    })
    .from(link);
  const linkPorts = new Map<number, Map<string, number>>();
  const add = (deviceId: number | null, port: string | null, linkId: number) => {
    if (deviceId === null || !port) return;
    const ports = linkPorts.get(deviceId) ?? new Map<string, number>();
    ports.set(port, linkId);
    linkPorts.set(deviceId, ports);
  };
  for (const row of links) {
    add(row.aDeviceId, row.aPort, row.id);
    add(row.bDeviceId, row.bPort, row.id);
    for (const port of row.members?.a ?? []) add(row.aDeviceId, port, row.id);
    for (const port of row.members?.b ?? []) add(row.bDeviceId, port, row.id);
  }
  return { devices: new Map(devices.map((row) => [row.address, row.id])), linkPorts, readAt: Date.now() };
}

/*===== Start =====*/
/**
 * Binds the UDP port and starts handling messages.
 *
 * @param systemUser The monitor's own switch account (`SWITCH_SSH_USER`): its logins and changes never alert.
 * @param sourceMap Development only: sender address → the switch it stands for (a relay, PLAN.md 6).
 * @param acceptEnvelope Development only (`SIM_NETWORK`): a datagram starting `@<address> ` is taken as sent from that
 *   address, so `pnpm sim syslog` can speak for any simulated switch from one machine.
 */
export async function startSyslogListener({
  db,
  port,
  log,
  systemUser,
  sourceMap = new Map(),
  acceptEnvelope = false,
}: {
  db: Database;
  port: number;
  log: Logger;
  systemUser: string;
  sourceMap?: Map<string, string>;
  acceptEnvelope?: boolean;
}): Promise<SyslogListener> {
  const stats: SyslogStats = { received: 0, stored: 0, events: 0, unknown: 0, dropped: 0, failed: 0, lastAt: null };
  const sessions = createConfigSessions();
  const sequences = createSequenceTracker();
  /** The open failed-login event per sender, user and address, to fold the next line of the same attempt into. */
  const failedLogins = new Map<string, { eventId: number; at: number }>();
  /** The open MAC-flap event per sender and port pair, and duplicate-address event per sender, address and MAC. */
  const flaps = createFolds<MacFlapData>();
  const duplicates = createFolds<IpDuplicateData>();
  let directory = await readDirectory(db);
  const isSystem = (user: string | null) => systemUser !== "" && user === systemUser;

  async function deviceOf(source: string): Promise<number | null> {
    const age = Date.now() - directory.readAt;
    const known = directory.devices.get(source);
    if (age > DIRECTORY_MAX_AGE_MS || (known === undefined && age > DIRECTORY_MISS_RETRY_MS)) {
      directory = await readDirectory(db);
    }
    return directory.devices.get(source) ?? null;
  }

  /*------ One Message ------*/
  async function handle({ raw, source, at }: Incoming): Promise<void> {
    const parsed = parseSyslogLine(raw);
    const fact = syslogFact(parsed);
    const deviceId = await deviceOf(source);
    if (deviceId === null) stats.unknown += 1;
    if (parsed.seq !== null) sequences.see({ source, seq: parsed.seq, at });

    await db.transaction(async (tx) => {
      const [stored] = await tx
        .insert(syslogMessage)
        .values({
          receivedAt: at,
          deviceId,
          sourceIp: source,
          severity: parsed.severity,
          facility: parsed.facility,
          mnemonic: parsed.mnemonic,
          seq: parsed.seq,
          deviceTimeText: parsed.deviceTime,
          message: raw,
        })
        .returning({ id: syslogMessage.id });
      stats.stored += 1;
      if (!fact) return;
      const made = await eventFor({ tx, fact, deviceId, source, at, syslogMessageId: stored.id });
      stats.events += made;
    });
  }

  /** Records what the fact means; returns how many events it added (0 for a command or a folded failure). */
  async function eventFor({
    tx,
    fact,
    deviceId,
    source,
    at,
    syslogMessageId,
  }: {
    tx: Database;
    fact: SyslogFact;
    deviceId: number | null;
    source: string;
    at: Date;
    syslogMessageId: number;
  }): Promise<number> {
    const common = { at, deviceId, syslogMessageId };
    let entry: NewEvent;
    switch (fact.type) {
      case "config_command":
        sessions.add({ source, user: fact.user, command: fact.command, at });
        return 0;
      case "config_changed":
        entry = {
          ...common,
          type: "config_changed",
          actorUser: fact.user,
          actorIp: fact.ip,
          data: { commands: sessions.close({ source, user: fact.user }), via: fact.via },
        };
        break;
      case "login_failed": {
        const key = `${source} ${fact.user} ${fact.ip ?? ""}`;
        const open = failedLogins.get(key);
        if (open && at.getTime() - open.at < FAILED_LOGIN_FOLD_MS) {
          await tx
            .update(event)
            .set({
              data: sql`jsonb_set(${event.data}, '{attempts}', to_jsonb(coalesce((${event.data}->>'attempts')::int, 1) + 1))`,
            })
            .where(eq(event.id, open.eventId));
          open.at = at.getTime();
          return 0;
        }
        entry = {
          ...common,
          type: "login_failed",
          actorUser: fact.user,
          actorIp: fact.ip,
          data: { attempts: 1, reason: fact.reason },
        };
        const [id] = await recordEvents({ db: tx, events: [{ ...entry, isSystem: isSystem(fact.user) }] });
        failedLogins.set(key, { eventId: id, at: at.getTime() });
        return 1;
      }
      case "login_success":
      case "logout":
        entry = { ...common, type: fact.type, actorUser: fact.user, actorIp: fact.ip };
        break;
      case "config_saved":
        entry = { ...common, type: "config_saved", actorUser: fact.user, actorIp: fact.ip };
        break;
      /*------ Folded Repeats ------*/
      // The first line makes the event (and its notification, sent a little later with the count so far); the next
      // lines of the same episode only update its data (`src/collector/syslog-folds.ts`).
      case "mac_flap": {
        const key = `${source} ${fact.ports.join(" ")}`;
        const open = flaps.find(key, at);
        if (open) {
          const data = addFlapLine({ data: open.data, mac: fact.mac, vlan: fact.vlan, at });
          await tx.update(event).set({ data }).where(eq(event.id, open.eventId));
          flaps.keep(key, { eventId: open.eventId, data, at });
          return 0;
        }
        const data = startFlap({ mac: fact.mac, vlan: fact.vlan, ports: fact.ports, at });
        const [id] = await recordEvents({ db: tx, events: [{ ...common, type: "mac_flap", data }] });
        flaps.keep(key, { eventId: id, data, at });
        return 1;
      }
      case "ip_duplicate": {
        const key = `${source} ${fact.ip} ${fact.mac}`;
        const open = duplicates.find(key, at);
        if (open) {
          const data: IpDuplicateData = { ...open.data, count: open.data.count + 1, lastAt: at.toISOString() };
          await tx.update(event).set({ data }).where(eq(event.id, open.eventId));
          duplicates.keep(key, { eventId: open.eventId, data, at });
          return 0;
        }
        const data: IpDuplicateData = {
          ip: fact.ip,
          interface: fact.interface,
          mac: fact.mac,
          count: 1,
          lastAt: at.toISOString(),
        };
        const [id] = await recordEvents({ db: tx, events: [{ ...common, type: "ip_duplicate", data }] });
        duplicates.keep(key, { eventId: id, data, at });
        return 1;
      }
      case "port_down":
      case "port_up":
      case "port_errdisabled": {
        const linkId = deviceId === null ? null : (directory.linkPorts.get(deviceId)?.get(fact.port) ?? null);
        const data =
          fact.type === "port_errdisabled"
            ? { port: fact.port, reason: fact.reason, linkId }
            : { port: fact.port, admin: fact.admin, linkId };
        entry = { ...common, type: fact.type, data };
        break;
      }
    }
    await recordEvents({ db: tx, events: [{ ...entry, isSystem: isSystem(entry.actorUser ?? null) }] });
    return 1;
  }

  /*------ Gaps and Abandoned Sessions ------*/
  async function settle(now: Date): Promise<void> {
    const gaps: SequenceGap[] = sequences.due(now);
    const abandoned: ConfigSession[] = sessions.expired(now);
    for (const [key, open] of failedLogins)
      if (now.getTime() - open.at > FAILED_LOGIN_FOLD_MS) failedLogins.delete(key);
    flaps.expire(now);
    duplicates.expire(now);
    if (gaps.length === 0 && abandoned.length === 0) return;
    const events: NewEvent[] = [];
    for (const gap of gaps) {
      events.push({ type: "syslog_gap", deviceId: await deviceOf(gap.source), data: { from: gap.from, to: gap.to } });
    }
    for (const session of abandoned) {
      // The `CONFIG_I` was lost (or the session is still open after half an hour): the commands still get recorded.
      events.push({
        type: "config_changed",
        at: session.startedAt,
        deviceId: await deviceOf(session.source),
        actorUser: session.user,
        data: { commands: session.commands, incomplete: true },
        isSystem: isSystem(session.user),
      });
    }
    await db.transaction((tx) => recordEvents({ db: tx, events }));
    stats.events += events.length;
    if (gaps.length > 0) log.warn({ gaps }, "syslog messages lost");
  }

  /*------ Queue ------*/
  // One worker drains the backlog in order. A database hiccup fails that message (logged, counted) and goes on.
  const backlog: (Incoming | { tick: Date })[] = [];
  let draining: Promise<void> | null = null;
  function push(item: Incoming | { tick: Date }) {
    if (backlog.length >= MAX_BACKLOG) {
      stats.dropped += 1;
      return;
    }
    backlog.push(item);
    draining ??= drain().finally(() => {
      draining = null;
    });
  }
  async function drain(): Promise<void> {
    for (let item = backlog.shift(); item; item = backlog.shift()) {
      try {
        if ("tick" in item) await settle(item.tick);
        else await handle(item);
      } catch (error) {
        stats.failed += 1;
        log.error({ err: error }, "syslog message not stored");
      }
    }
  }

  /*------ Socket ------*/
  const socket = createSocket("udp4");
  socket.on("message", (buffer, remote) => {
    stats.received += 1;
    // Before anything keeps it: the raw line is stored too.
    let raw = hideCommandSecrets(buffer.toString("utf8"));
    let source = sourceMap.get(remote.address) ?? remote.address;
    if (acceptEnvelope) {
      const envelope = /^@([\d.]+) /.exec(raw);
      if (envelope) {
        source = envelope[1];
        raw = raw.slice(envelope[0].length);
      }
    }
    const at = new Date();
    stats.lastAt = at.toISOString();
    push({ raw, source, at });
  });
  socket.on("error", (error) => log.error({ err: error }, "syslog socket error"));
  await new Promise<void>((resolve, reject) => {
    socket.once("error", reject);
    socket.bind(port, () => {
      socket.off("error", reject);
      resolve();
    });
  });
  const ticker = setInterval(() => push({ tick: new Date() }), TICK_MS);
  log.info({ port }, "syslog listening");

  return {
    stats: () => ({ ...stats }),
    async stop() {
      clearInterval(ticker);
      await new Promise<void>((resolve) => socket.close(() => resolve()));
      await draining;
    },
  };
}
