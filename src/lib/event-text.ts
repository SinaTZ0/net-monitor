import { formatDate, formatNumber } from "#/lib/locale";
import { readConflictData } from "#/lib/ip-conflict";
import { isLoopEpisode, readDuplicateData, readFlapData } from "#/lib/mac-flap";
import { DEVICE_ICONS, DEVICE_KINDS } from "#/lib/network-constants";
import type { DeviceIcon, DeviceKind, EventType } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";
import type { Locale } from "#/paraglide/runtime";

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
/** A Latin run (ports, MACs, addresses) isolated left-to-right inside a sentence of either direction. */
const ltr = (text: string) => `\u2066${text}\u2069`;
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

/*------ Device Edits ------*/
const EDIT_FIELD_LABEL: Record<string, (inputs: Record<string, never>, options: { locale?: Locale }) => string> = {
  kind: m.device_edit_kind,
  mgmtIp: m.device_field_address,
  parentDeviceId: m.device_field_parent,
  name: m.device_edit_name,
  model: m.device_field_model,
  icon: m.device_edit_field_icon,
};

const KIND_LABEL: Record<DeviceKind, (inputs: Record<string, never>, options: { locale?: Locale }) => string> = {
  switch: m.device_kind_switch,
  core: m.device_kind_core,
  other: m.device_kind_other,
};

const ICON_LABEL: Record<DeviceIcon, (inputs: Record<string, never>, options: { locale?: Locale }) => string> = {
  box: m.device_icon_box,
  printer: m.device_icon_printer,
  cctv: m.device_icon_cctv,
  "hard-drive": m.device_icon_hard_drive,
  server: m.device_icon_server,
  monitor: m.device_icon_monitor,
  phone: m.device_icon_phone,
  "battery-charging": m.device_icon_battery_charging,
  shield: m.device_icon_shield,
  router: m.device_icon_router,
  network: m.device_icon_network,
  wifi: m.device_icon_wifi,
  "door-closed": m.device_icon_door_closed,
  clock: m.device_icon_clock,
};

/**
 * A `device_edited` event's changes (`device.update`), one per field: `Type: Switch → Core`. Shared with the channels'
 * messages, which pass their own locale.
 */
export function deviceEditChanges(data: Record<string, unknown>, locale?: Locale): string[] {
  const o = locale ? { locale } : {};
  if (!Array.isArray(data.changes)) return [];
  return data.changes.flatMap((change: unknown) => {
    if (typeof change !== "object" || change === null) return [];
    const { field, from, to } = change as Record<string, unknown>;
    const label = typeof field === "string" ? EDIT_FIELD_LABEL[field] : undefined;
    if (!label) return [];
    const value = (raw: unknown) => {
      if (typeof raw !== "string" || raw === "") return m.device_edit_value_none({}, o);
      if (field === "kind" && DEVICE_KINDS.includes(raw as DeviceKind)) return KIND_LABEL[raw as DeviceKind]({}, o);
      // Edits made while access points were a kind of their own.
      if (field === "kind" && raw === "ap") return ICON_LABEL.wifi({}, o);
      if (field === "icon" && DEVICE_ICONS.includes(raw as DeviceIcon)) return ICON_LABEL[raw as DeviceIcon]({}, o);
      return raw;
    };
    return [m.event_detail_edit_change({ field: label({}, o), from: value(from), to: value(to) }, o)];
  });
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
    case "mac_flap": {
      const flap = readFlapData(data);
      if (!flap) return "";
      // Latin runs isolated left-to-right (LRI … PDI), or the Persian sentence reorders the ports and the count.
      const ports = ltr(`${flap.ports[0]} ⇄ ${flap.ports[1]}`);
      const macs = new Set(flap.macs.map((entry) => entry.mac)).size;
      return isLoopEpisode(flap)
        ? m.loop_detail_loop({ ports, macs, reports: flap.count })
        : m.loop_detail_flap({ ports, mac: ltr(flap.mac), vlan: flap.vlan, reports: flap.count });
    }
    case "ip_duplicate": {
      const duplicate = readDuplicateData(data);
      return duplicate
        ? m.loop_detail_duplicate({ ip: ltr(duplicate.ip), mac: ltr(duplicate.mac), reports: duplicate.count })
        : "";
    }
    case "ip_conflict": {
      const conflict = readConflictData(data);
      return conflict
        ? m.ipc_detail({
            ip: ltr(conflict.ip),
            macs: ltr(conflict.machines.map((machine) => machine.mac).join(" ⇄ ")),
            changes: conflict.changes,
          })
        : "";
    }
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
    case "device_edited":
      return deviceEditChanges(data).join(" · ");
    default:
      return "";
  }
}
