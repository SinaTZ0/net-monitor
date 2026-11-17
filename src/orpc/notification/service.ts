import type { Database } from "#/db/client.server";
import { EVENT_TYPES, NOTIFICATION_CHANNEL_KINDS, NOTIFICATION_STATUSES } from "#/lib/network-constants";
import type { EventType, NotificationChannelKind, NotificationStatus } from "#/lib/network-constants";
import { channelConfigSchema, channelHint } from "#/orpc/notification/channel-config";
import type { ChannelConfig } from "#/orpc/notification/channel-config";
import type { NotificationOverview } from "#/orpc/notification/contract";
import { renderEvent, renderTest } from "#/orpc/notification/render";
import {
  channelsExist,
  countThrottledLike,
  deleteChannelRow,
  findActiveRules,
  findChannel,
  findChannels,
  findDelivery,
  findEventToNotify,
  findLastSentLike,
  findRecentDeliveries,
  findRules,
  insertChannel,
  saveDelivery,
  updateChannelRow,
  updateThrottle,
  upsertRule,
} from "#/orpc/notification/repository";
import { decryptSecret, encryptSecret } from "#/orpc/notification/secret.server";
import { SendError, sendToChannel } from "#/orpc/notification/send.server";

/*===== Notifications =====*/
// PLAN.md 3.6: an event goes to every enabled channel whose rule for its type is on. A rule's throttle sends at most
// one message per device and source address in its window; the ones it holds back are counted in the next message.

/** The channels' language: the app is Persian first, and so are its messages. */
const MESSAGE_LOCALE = "fa";

/** Which types a new channel gets, and with what throttle (PLAN.md 3.6's defaults). */
export const DEFAULT_RULES: Record<EventType, { enabled: boolean; throttleSeconds: number }> = {
  login_success: { enabled: true, throttleSeconds: 0 },
  // One message per device and source per five minutes, with a count: a password guesser doesn't flood the chat.
  login_failed: { enabled: true, throttleSeconds: 300 },
  logout: { enabled: false, throttleSeconds: 0 },
  config_changed: { enabled: true, throttleSeconds: 0 },
  config_saved: { enabled: false, throttleSeconds: 0 },
  // Recorded by the nightly fetch only, once per switch per night while its changes stay unsaved.
  config_unsaved: { enabled: true, throttleSeconds: 0 },
  // Recorded once per new key, however often the fetch is retried.
  ssh_host_key_changed: { enabled: true, throttleSeconds: 0 },
  device_down: { enabled: true, throttleSeconds: 0 },
  device_up: { enabled: true, throttleSeconds: 0 },
  // The parent that went down already alerts (PLAN.md 3.3).
  device_unreachable: { enabled: false, throttleSeconds: 0 },
  port_down: { enabled: true, throttleSeconds: 0 },
  port_up: { enabled: true, throttleSeconds: 0 },
  // Storm-control errdisables an access port and recovers it 30 s later, over and over (PLAN.md 3.8).
  port_errdisabled: { enabled: false, throttleSeconds: 900 },
  // One event per switch and port pair while the flapping lasts (a new one each hour of a loop that goes on); a
  // quarter-hour throttle keeps several port pairs of one loop to one message (PLAN.md 3.12).
  mac_flap: { enabled: true, throttleSeconds: 900 },
  // The switch's own address taken by another machine: rare and worth knowing, but it repeats until someone acts.
  ip_duplicate: { enabled: true, throttleSeconds: 3600 },
  // Two machines on one IP: deduplicated per IP where it is raised (one per 6 hours), so no throttle here, which would
  // hold back a second IP flipping on the same core.
  ip_conflict: { enabled: true, throttleSeconds: 0 },
  syslog_gap: { enabled: false, throttleSeconds: 3600 },
  collector_stale: { enabled: true, throttleSeconds: 0 },
  daily_report: { enabled: true, throttleSeconds: 0 },
  // An admin's own change in the app, kept in the log; a channel can turn it on.
  device_edited: { enabled: false, throttleSeconds: 0 },
  // An admin's terminal on a switch, kept in the log; a channel can turn it on.
  terminal_opened: { enabled: false, throttleSeconds: 0 },
};

/**
 * An event older than this when its run comes is recorded but not sent: after the app was down for a day, a flood of
 * yesterday's logins helps nobody, and the audit log has them all.
 */
const MAX_AGE_MS = 12 * 60 * 60_000;

/** Port events are sent only for ports on the map's links: an access port going up and down is a PC switching off. */
const LINK_ONLY: ReadonlySet<EventType> = new Set(["port_down", "port_up"]);

const asEventType = (value: string) => (EVENT_TYPES.includes(value as EventType) ? value : null) as EventType | null;

/*===== Delivery =====*/
export type DeliverySummary = { sent: number; throttled: number; failed: number; skipped: number };

/**
 * Sends one event to the channels its rules name, recording each delivery in `notification`. Safe to run again (the
 * job's retry): a channel that already got it, or whose throttle held it, is skipped.
 *
 * @param send Replaces the real sending, for tests.
 * @throws When a channel failed, after recording it, so the job retries the ones that failed.
 */
export async function deliverEvent({
  db,
  eventId,
  origin,
  now = new Date(),
  send = sendToChannel,
}: {
  db: Database;
  eventId: number;
  origin: string;
  now?: Date;
  send?: typeof sendToChannel;
}): Promise<DeliverySummary> {
  const summary: DeliverySummary = { sent: 0, throttled: 0, failed: 0, skipped: 0 };
  const row = await findEventToNotify({ db, eventId });
  const type = row ? asEventType(row.type) : null;
  if (!row || !type || row.isSystem) return summary;
  if (LINK_ONLY.has(type) && typeof row.data.linkId !== "number") return summary;
  if (now.getTime() - row.at.getTime() > MAX_AGE_MS) return summary;

  const event = {
    type,
    id: row.id,
    at: row.at,
    device: row.deviceId !== null && row.deviceName !== null ? { id: row.deviceId, name: row.deviceName } : null,
    sourceIp: row.sourceIp,
    actorUser: row.actorUser,
    actorIp: row.actorIp,
    data: row.data,
  };
  const failures: string[] = [];

  for (const rule of await findActiveRules({ db, eventType: type })) {
    const previous = await findDelivery({ db, eventId, channelId: rule.channelId });
    if (previous && previous.status !== "failed" && previous.status !== "pending") {
      summary.skipped += 1;
      continue;
    }
    const likeness = { channelId: rule.channelId, type, deviceId: row.deviceId, actorIp: row.actorIp };
    const base = { db, id: previous?.id ?? null, eventId, channelId: rule.channelId };

    /*------ Throttle ------*/
    const lastSent = await findLastSentLike({ db, ...likeness });
    if (rule.throttleSeconds > 0 && lastSent && now.getTime() - lastSent.getTime() < rule.throttleSeconds * 1000) {
      await saveDelivery({ ...base, status: "throttled", attempts: previous?.attempts ?? 0, error: null });
      summary.throttled += 1;
      continue;
    }
    const throttled =
      rule.throttleSeconds > 0 && lastSent ? await countThrottledLike({ db, ...likeness, since: lastSent }) : 0;

    /*------ Send ------*/
    const attempts = (previous?.attempts ?? 0) + 1;
    try {
      const config = readConfig(rule.configEncrypted);
      await send({
        config,
        text: renderEvent({ event, locale: MESSAGE_LOCALE, origin, throttled }),
        event: { id: eventId, type, at: row.at.toISOString(), device: event.device?.name ?? null },
      });
      await saveDelivery({ ...base, status: "sent", attempts, error: null });
      summary.sent += 1;
    } catch (error) {
      const reason = error instanceof SendError ? error.message : "unreadable channel settings";
      await saveDelivery({ ...base, status: "failed", attempts, error: reason });
      failures.push(`channel ${rule.channelId}: ${reason}`);
      summary.failed += 1;
    }
  }

  if (failures.length > 0) throw new Error(`Notification failed: ${failures.join("; ")}`);
  return summary;
}

/** A channel's settings, decrypted and checked. Throws when the key changed or they no longer fit the schema. */
function readConfig(stored: string): ChannelConfig {
  return channelConfigSchema.parse(JSON.parse(decryptSecret(stored)));
}

/*===== Settings =====*/
export async function readNotificationOverview({ db }: { db: Database }): Promise<NotificationOverview> {
  const [channels, rules, deliveries] = await Promise.all([
    findChannels({ db }),
    findRules({ db }),
    findRecentDeliveries({ db, limit: 30 }),
  ]);
  return {
    channels: channels.map((channel) => {
      let hint = "";
      let unreadable = false;
      try {
        hint = channelHint(readConfig(channel.configEncrypted));
      } catch {
        unreadable = true;
      }
      return {
        id: channel.id,
        kind: NOTIFICATION_CHANNEL_KINDS.includes(channel.kind as NotificationChannelKind)
          ? (channel.kind as NotificationChannelKind)
          : "webhook",
        name: channel.name,
        enabled: channel.enabled,
        hint,
        unreadable,
      };
    }),
    rules: EVENT_TYPES.map((eventType) => {
      const ofType = rules.filter((rule) => rule.eventType === eventType);
      return {
        eventType,
        throttleSeconds: ofType[0]?.throttleSeconds ?? DEFAULT_RULES[eventType].throttleSeconds,
        channelIds: ofType.filter((rule) => rule.enabled).map((rule) => rule.channelId),
      };
    }),
    deliveries: deliveries.flatMap((delivery) => {
      const eventType = asEventType(delivery.eventType);
      if (!eventType) return [];
      const status = NOTIFICATION_STATUSES.includes(delivery.status as NotificationStatus)
        ? (delivery.status as NotificationStatus)
        : "pending";
      return [{ ...delivery, eventType, status }];
    }),
  };
}

/** Adds a channel with a rule for every event type: the defaults, at the throttles the other channels already use. */
export async function createChannel({ db, name, config }: { db: Database; name: string; config: ChannelConfig }) {
  const existing = await findRules({ db });
  const id = await insertChannel({
    db,
    kind: config.kind,
    name,
    configEncrypted: encryptSecret(JSON.stringify(config)),
    rules: EVENT_TYPES.map((eventType) => ({
      eventType,
      enabled: DEFAULT_RULES[eventType].enabled,
      throttleSeconds:
        existing.find((rule) => rule.eventType === eventType)?.throttleSeconds ??
        DEFAULT_RULES[eventType].throttleSeconds,
    })),
  });
  return { id };
}

export async function updateChannel({
  db,
  id,
  name,
  enabled,
  config,
}: {
  db: Database;
  id: number;
  name?: string;
  enabled?: boolean;
  config?: ChannelConfig;
}): Promise<{ kind: "success" } | { kind: "not-found" }> {
  const found = await updateChannelRow({
    db,
    id,
    values: {
      name,
      enabled,
      ...(config ? { kind: config.kind, configEncrypted: encryptSecret(JSON.stringify(config)) } : {}),
    },
  });
  return found ? { kind: "success" } : { kind: "not-found" };
}

export async function deleteChannel({ db, id }: { db: Database; id: number }): Promise<void> {
  await deleteChannelRow({ db, id });
}

export async function setRule({
  db,
  eventType,
  channelId,
  enabled,
}: {
  db: Database;
  eventType: EventType;
  channelId: number;
  enabled: boolean;
}): Promise<{ kind: "success" } | { kind: "not-found" }> {
  if (!(await channelsExist({ db, ids: [channelId] }))) return { kind: "not-found" };
  const throttle = (await findRules({ db })).find((rule) => rule.eventType === eventType)?.throttleSeconds;
  await upsertRule({
    db,
    eventType,
    channelId,
    enabled,
    throttleSeconds: throttle ?? DEFAULT_RULES[eventType].throttleSeconds,
  });
  return { kind: "success" };
}

/** One throttle per event type, shared by every channel's rule for it. */
export async function setThrottle({ db, eventType, seconds }: { db: Database; eventType: EventType; seconds: number }) {
  await updateThrottle({ db, eventType, seconds });
}

/** Sends the test message to one channel, enabled or not, and says why it failed. Not recorded in `notification`. */
export async function sendTestMessage({
  db,
  channelId,
  send = sendToChannel,
}: {
  db: Database;
  channelId: number;
  send?: typeof sendToChannel;
}): Promise<{ kind: "success" } | { kind: "not-found" } | { kind: "failed"; reason: string }> {
  const channel = await findChannel({ db, id: channelId });
  if (!channel) return { kind: "not-found" };
  try {
    await send({
      config: readConfig(channel.configEncrypted),
      text: renderTest({ locale: MESSAGE_LOCALE }),
      event: null,
    });
    return { kind: "success" };
  } catch (error) {
    return { kind: "failed", reason: error instanceof SendError ? error.message : "unreadable channel settings" };
  }
}
