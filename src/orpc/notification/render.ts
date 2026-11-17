import { deviceEditChanges } from "#/lib/event-text";
import { APP_TIME_ZONE } from "#/lib/locale";
import { readConflictData } from "#/lib/ip-conflict";
import { isLoopEpisode, readDuplicateData, readFlapData } from "#/lib/mac-flap";
import type { EventType } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";
import type { Locale } from "#/paraglide/runtime";

/*===== Notification Text =====*/
// One event as the message a channel gets (PLAN.md 3.6): a headline with the device, the details that matter for its
// type, the time and a link into the app. Plain text: Bale and Telegram show it as it is, and a webhook gets it beside
// the event's fields. Written in the locale given (Persian for the channels), not the one of whoever is signed in.

export type RenderableEvent = {
  id: number;
  type: EventType;
  at: Date;
  device: { id: number; name: string } | null;
  /** The sender's address, for an event from a device that isn't in the database. */
  sourceIp: string | null;
  actorUser: string | null;
  actorIp: string | null;
  data: Record<string, unknown>;
};

/** How many commands a config-change message lists before "and N more". */
const MAX_COMMANDS = 25;

const asString = (value: unknown) => (typeof value === "string" ? value : "");
const asNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

export function renderEvent({
  event,
  locale,
  origin,
  throttled = 0,
}: {
  event: RenderableEvent;
  locale: Locale;
  /** The app's address, for the link; empty leaves the link out. */
  origin: string;
  /** Events like this one that a rule's throttle held back since the last message. */
  throttled?: number;
}): string {
  const o = { locale };
  const number = new Intl.NumberFormat(locale);
  const time = new Intl.DateTimeFormat(locale, { timeZone: APP_TIME_ZONE, dateStyle: "medium", timeStyle: "short" });
  const { data } = event;
  const device = event.device?.name ?? m.notify_unknown_device({ ip: event.sourceIp ?? "?" }, o);
  const port = asString(data.port);
  const actor = event.actorUser
    ? event.actorIp
      ? m.notify_actor({ user: event.actorUser, ip: event.actorIp }, o)
      : m.notify_actor_no_ip({ user: event.actorUser }, o)
    : null;

  /*------ Headline and Details ------*/
  const lines: (string | null)[] = [];
  switch (event.type) {
    case "login_success":
      lines.push(m.notify_login_success({ device }, o), actor);
      break;
    case "login_failed": {
      const attempts = asNumber(data.attempts);
      lines.push(m.notify_login_failed({ device }, o), actor);
      if (attempts > 1) lines.push(m.notify_attempts({ count: number.format(attempts) }, o));
      break;
    }
    case "logout":
      lines.push(m.notify_logout({ device }, o), actor);
      break;
    case "config_changed": {
      if (data.unlogged === true) {
        // Found by a fetch with no syslog about it (PLAN.md 3.5): who did it is unknown, the diff says what.
        lines.push(m.notify_config_unlogged({ device }, o));
        lines.push(
          m.notify_config_lines(
            { added: number.format(asNumber(data.added)), removed: number.format(asNumber(data.removed)) },
            o,
          ),
          data.trigger === "manual" ? m.notify_found_manual(o) : m.notify_found_scheduled(o),
        );
        break;
      }
      const commands = Array.isArray(data.commands) ? data.commands.filter((c) => typeof c === "string") : [];
      lines.push(m.notify_config_changed({ device }, o), actor);
      if (commands.length === 0) lines.push(m.notify_no_commands(o));
      else {
        lines.push(m.notify_commands({ count: number.format(commands.length) }, o));
        lines.push(...commands.slice(0, MAX_COMMANDS).map((command) => `  ${command}`));
        if (commands.length > MAX_COMMANDS) {
          lines.push(m.notify_more_commands({ count: number.format(commands.length - MAX_COMMANDS) }, o));
        }
      }
      if (data.incomplete === true) lines.push(m.notify_incomplete(o));
      break;
    }
    case "config_saved":
      lines.push(m.notify_config_saved({ device }, o), actor);
      break;
    case "config_unsaved":
      lines.push(
        m.notify_config_unsaved({ device }, o),
        m.notify_unsaved_lines(
          { added: number.format(asNumber(data.added)), removed: number.format(asNumber(data.removed)) },
          o,
        ),
      );
      break;
    case "ssh_host_key_changed": {
      const pinned = asString(data.pinned);
      lines.push(
        m.notify_host_key_changed({ device }, o),
        pinned ? m.notify_host_key_pinned({ key: pinned }, o) : null,
        m.notify_host_key_offered({ key: asString(data.offered) }, o),
      );
      break;
    }
    case "device_down":
      lines.push(m.notify_device_down({ device }, o));
      break;
    case "device_up":
      lines.push(m.notify_device_up({ device }, o));
      break;
    case "device_unreachable":
      lines.push(m.notify_device_unreachable({ device }, o));
      break;
    case "port_down":
      lines.push(m.notify_port_down({ device, port }, o));
      break;
    case "port_up":
      lines.push(m.notify_port_up({ device, port }, o));
      break;
    case "port_errdisabled":
      lines.push(m.notify_port_errdisabled({ device, port, reason: asString(data.reason) }, o));
      break;
    case "mac_flap": {
      const flap = readFlapData(data);
      if (!flap) break;
      const [a, b] = flap.ports;
      const macs = new Set(flap.macs.map((entry) => entry.mac)).size;
      lines.push(
        isLoopEpisode(flap)
          ? m.loop_notify_loop({ device, count: number.format(macs) + (flap.truncated ? "+" : ""), a, b }, o)
          : m.loop_notify_flap({ device, mac: flap.mac, vlan: String(flap.vlan), a, b }, o),
        flap.count > 1 ? m.loop_notify_reports({ count: number.format(flap.count) }, o) : null,
      );
      break;
    }
    case "ip_duplicate": {
      const duplicate = readDuplicateData(data);
      if (!duplicate) break;
      lines.push(
        m.loop_notify_duplicate({ device, ip: duplicate.ip, mac: duplicate.mac, iface: duplicate.interface }, o),
      );
      break;
    }
    case "ip_conflict": {
      const conflict = readConflictData(data);
      if (!conflict) break;
      lines.push(
        m.ipc_notify({ device, ip: conflict.ip, count: number.format(conflict.machines.length) }, o),
        ...conflict.machines.map((machine) => {
          if (!machine.port) return m.ipc_notify_machine_unknown({ mac: machine.mac }, o);
          const where = [machine.jack && m.jack_named({ label: machine.jack }, o), machine.place]
            .filter(Boolean)
            .join(" · ");
          return where
            ? m.ipc_notify_machine_where({ mac: machine.mac, port: machine.port, where }, o)
            : m.ipc_notify_machine({ mac: machine.mac, port: machine.port }, o);
        }),
        m.ipc_notify_changes({ count: number.format(conflict.changes) }, o),
      );
      break;
    }
    case "syslog_gap": {
      const count = asNumber(data.to) - asNumber(data.from) + 1;
      lines.push(m.notify_syslog_gap({ device, count: number.format(count) }, o));
      break;
    }
    case "collector_stale": {
      const last = asString(data.lastHeartbeatAt);
      lines.push(m.notify_collector_stale({ time: last ? time.format(new Date(last)) : "?" }, o));
      break;
    }
    case "daily_report":
      lines.push(...renderReport({ data, locale, number }));
      break;
    case "device_edited":
      lines.push(m.notify_device_edited({ device }, o), actor, ...deviceEditChanges(data, locale));
      break;
    case "terminal_opened":
      lines.push(m.notify_terminal_opened({ device }, o), actor);
      break;
  }

  /*------ Footer ------*/
  if (throttled > 0) lines.push(m.notify_throttled({ count: number.format(throttled) }, o));
  if (event.type !== "daily_report") lines.push(time.format(event.at));
  if (origin) {
    const prefix = locale === "fa" ? "" : `/${locale}`;
    // A configuration change opens its diff (the version holding it is fetched about 90 s after the change), unsaved
    // changes their diff against the startup-config, and a changed SSH key the page that trusts it.
    const path = !event.device
      ? "/events"
      : event.type === "config_changed"
        ? `/configs/${event.device.id}?event=${event.id}`
        : event.type === "mac_flap"
          ? "/tools/loops"
          : event.type === "ip_duplicate" || event.type === "ip_conflict"
            ? "/tools/ip-conflicts"
            : event.type === "config_unsaved"
              ? `/configs/${event.device.id}?from=startup`
              : event.type === "ssh_host_key_changed"
                ? `/configs/${event.device.id}`
                : `/devices/${event.device.id}`;
    lines.push(`${origin}${prefix}${path}`);
  }
  return lines.filter((line): line is string => line !== null && line !== "").join("\n");
}

/*===== Daily Report =====*/
/** What `report.daily` stores in its event (`src/orpc/report/service.ts`). */
export type DailyReportData = {
  /** The Tehran day the report covers, as `YYYY-MM-DD`. */
  day: string;
  logins: number;
  failedLogins: number;
  changes: number;
  /** Devices that went down, and how many times in all. */
  outages: number;
  /** Share of device-time up, 0–1, or null without devices. */
  availability: number | null;
  /** The devices down the longest, longest first. */
  worst: { name: string; downMinutes: number }[];
  /** Changes per device, most first. */
  changedDevices: { name: string; count: number }[];
};

function renderReport({
  data,
  locale,
  number,
}: {
  data: Record<string, unknown>;
  locale: Locale;
  number: Intl.NumberFormat;
}): string[] {
  const o = { locale };
  const report = data as Partial<DailyReportData>;
  const day = report.day
    ? new Intl.DateTimeFormat(locale, { timeZone: "UTC", dateStyle: "long" }).format(
        new Date(`${report.day}T12:00:00Z`),
      )
    : "?";
  // Truncated, not rounded: a day with outages must not read as 100%.
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2, roundingMode: "trunc" });
  const lines = [
    m.notify_report_title({ day }, o),
    m.notify_report_logins(
      { ok: number.format(report.logins ?? 0), failed: number.format(report.failedLogins ?? 0) },
      o,
    ),
    m.notify_report_changes({ count: number.format(report.changes ?? 0) }, o),
    ...(report.changedDevices ?? []).slice(0, 5).map((entry) => `  ${entry.name}: ${number.format(entry.count)}`),
    m.notify_report_outages({ count: number.format(report.outages ?? 0) }, o),
    ...(report.worst ?? [])
      .slice(0, 5)
      .map(
        (entry) =>
          `  ${m.notify_report_down_for({ device: entry.name, minutes: number.format(entry.downMinutes) }, o)}`,
      ),
  ];
  if (report.availability != null) {
    lines.push(m.notify_report_availability({ percent: percent.format(report.availability) }, o));
  }
  return lines;
}

/** The message "send test" sends. */
export function renderTest({ locale }: { locale: Locale }): string {
  return m.notify_test_message({}, { locale });
}
