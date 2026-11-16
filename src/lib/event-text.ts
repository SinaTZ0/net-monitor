import { formatDate, formatNumber } from "#/lib/locale";
import type { EventType } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Event Text =====*/
// Browser-safe: an event's details in the reader's language, for the audit log, the device page and the CSV export.
// The channels' messages are written separately, always in Persian (`src/orpc/notification/render.ts`).

export type DescribableEvent = {
  type: EventType;
  actorUser: string | null;
  actorIp: string | null;
  data: Record<string, unknown>;
};

const asString = (value: unknown) => (typeof value === "string" ? value : "");
const asNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** Who did it: `admin from 192.168.1.10`, or null for an event nobody did. */
export function eventActor(event: DescribableEvent): string | null {
  if (!event.actorUser) return null;
  return event.actorIp ? m.event_actor({ user: event.actorUser, ip: event.actorIp }) : event.actorUser;
}

/** A configuration change's commands, in the order they were typed. */
export function eventCommands(event: DescribableEvent): string[] {
  if (event.type !== "config_changed" || !Array.isArray(event.data.commands)) return [];
  return event.data.commands.filter((command): command is string => typeof command === "string");
}

/** The details that matter for the event's type, on one line; empty when there are none. */
export function eventDetails(event: DescribableEvent): string {
  const { data } = event;
  switch (event.type) {
    case "login_failed": {
      const attempts = asNumber(data.attempts);
      return attempts > 1 ? m.event_detail_attempts({ count: formatNumber(attempts) }) : "";
    }
    case "config_changed": {
      if (data.unlogged === true) {
        return m.event_detail_unlogged({
          added: formatNumber(asNumber(data.added)),
          removed: formatNumber(asNumber(data.removed)),
        });
      }
      const count = eventCommands(event).length;
      const commands =
        count > 0 ? m.event_detail_commands({ count: formatNumber(count) }) : m.event_detail_no_commands();
      return data.incomplete === true ? `${commands} · ${m.event_detail_incomplete()}` : commands;
    }
    case "config_unsaved":
      return m.event_detail_unsaved({
        added: formatNumber(asNumber(data.added)),
        removed: formatNumber(asNumber(data.removed)),
      });
    case "ssh_host_key_changed":
      return m.event_detail_host_key({ key: asString(data.offered) });
    case "port_down":
    case "port_up": {
      const parts = [m.event_detail_port({ port: asString(data.port) })];
      if (data.admin === true) parts.push(m.event_detail_admin_down());
      if (typeof data.linkId === "number") parts.push(m.event_detail_on_link());
      return parts.join(" · ");
    }
    case "port_errdisabled":
      return m.event_detail_errdisabled({ port: asString(data.port), reason: asString(data.reason) });
    case "syslog_gap":
      return m.event_detail_gap({ count: formatNumber(asNumber(data.to) - asNumber(data.from) + 1) });
    case "collector_stale": {
      const last = asString(data.lastHeartbeatAt);
      return last
        ? m.event_detail_stale({ time: formatDate(new Date(last), { dateStyle: "short", timeStyle: "short" }) })
        : "";
    }
    case "daily_report":
      return m.event_detail_report({
        logins: formatNumber(asNumber(data.logins)),
        failed: formatNumber(asNumber(data.failedLogins)),
        changes: formatNumber(asNumber(data.changes)),
        outages: formatNumber(asNumber(data.outages)),
      });
    default:
      return "";
  }
}
