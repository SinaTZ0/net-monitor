/*===== Network Constants =====*/
// Browser-safe allowed values for the network tables (`src/db/schema.ts`, PLAN.md 3.8). Stored as plain text, like
// `user.role`, so adding a value is a code change, not a migration. The API's input schemas validate against these.

/*------ Places ------*/
/** A floor of a building, or the "Outside" group for what sits beside it. */
export const AREA_KINDS = ["floor", "outside"] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

/** Which column of a floor a device is drawn in, as on the diagram. */
export const DEVICE_SIDES = ["south", "north"] as const;
export type DeviceSide = (typeof DEVICE_SIDES)[number];

/*------ Devices ------*/
/** Access points are other devices with the `wifi` icon: they're only pinged, and the map links them like the rest. */
export const DEVICE_KINDS = ["switch", "core", "other"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/**
 * Switches and cores are watched over SSH and SNMP, so they need the monitor's lines (PLAN.md 3.10, 4.1); other devices
 * are only pinged.
 */
export const kindNeedsSetup = (kind: DeviceKind) => kind === "switch" || kind === "core";

/** The Cisco switches (switches and cores): the ones an admin can open a terminal on (`terminal.open`). */
export const kindHasTerminal = (kind: string) => kind === "switch" || kind === "core";

/**
 * Where the add flow stopped for a switch (`device.setup_stage`): `kind` waits for an admin to confirm what it is,
 * `setup` for the monitor's lines, `check` for its first ping and SNMP answers.
 */
export const SETUP_STAGES = ["kind", "setup", "check"] as const;
export type SetupStage = (typeof SETUP_STAGES)[number];

/**
 * The icons an other device can have, by lucide name. `network` is a hub or unmanaged switch: other devices link to it
 * the way they link to a switch. `wifi` is an access point. The hub finder leaves out the ports of both, since many
 * MACs behind them is expected (`portRoles`). `box` is the default.
 */
export const DEVICE_ICONS = [
  "box",
  "printer",
  "cctv",
  "hard-drive",
  "server",
  "monitor",
  "phone",
  "battery-charging",
  "shield",
  "router",
  "network",
  "wifi",
  "door-closed",
  "clock",
] as const;
export type DeviceIcon = (typeof DEVICE_ICONS)[number];

/** An other device that is a hub or unmanaged switch: other devices link to it as to a switch. */
export const isHubIcon = (icon: string | null) => icon === "network";
/** An other device that is an access point: its wireless clients' MACs show on its switch port. */
export const isApIcon = (icon: string | null) => icon === "wifi";

/** A stored icon the app knows; anything else (or none) draws the default. */
export const knownIcon = (icon: string | null): DeviceIcon | null =>
  DEVICE_ICONS.includes(icon as DeviceIcon) ? (icon as DeviceIcon) : null;

/** Where a device row came from: CDP discovery, the draw.io diagram, or typed in (PLAN.md 3.9). */
export const DEVICE_SOURCES = ["discovery", "diagram", "manual"] as const;
export type DeviceSource = (typeof DEVICE_SOURCES)[number];

/**
 * A device's state (PLAN.md 3.3). `unreachable`: its parent is down, so its own state is unknown. `degraded`: it
 * answers ping, but SNMP has failed for several polls. `unknown`: not polled yet.
 */
export const DEVICE_STATES = ["unknown", "up", "down", "unreachable", "degraded"] as const;
export type DeviceState = (typeof DEVICE_STATES)[number];

/*------ Links ------*/
/** `uplink`: toward the core, or from an other device to its switch or hub. `chain`: switch to switch on one path. */
export const LINK_KINDS = ["uplink", "chain"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

/**
 * A link's own state, from its ports (PLAN.md 3.7). `down`: a port on it was up before and isn't now. `not-connected`:
 * its port has never been up (planned, or nothing plugged in yet). `unknown`: no switch on it has answered SNMP lately.
 */
export const LINK_STATES = ["up", "down", "not-connected", "unknown"] as const;
export type LinkState = (typeof LINK_STATES)[number];

/** Which end of a link its traffic is read from (PLAN.md 3.4): normally the polled switch end. */
export const LINK_SIDES = ["a", "b"] as const;
export type LinkSide = (typeof LINK_SIDES)[number];

/*------ Events ------*/
/**
 * What an event records (PLAN.md 3.8). `logout` is kept for switches that log it, though IOS 15.0(2)SE2 doesn't for
 * SSH sessions (PLAN.md 3.2). `config_unsaved` and `ssh_host_key_changed` come from the config archive's fetches. `daily_report` is the morning summary (`report.daily`), recorded as an event so it goes
 * out through the same rules and retries as the rest, and its absence shows the monitor itself is down.
 * `device_edited`: an admin changed a device's kind, address or upstream device in the app (`device.update`).
 * `terminal_opened`: an admin opened a terminal on a switch in the app (`terminal.open`). It signs in with the monitor's
 * own account, whose logins and changes are the system's and never alert, so this is the record of who it was.
 * `mac_flap`: a MAC learned on two ports in turn (`%SW_MATM-4-MACFLAP_NOTIF`), one event per switch and port pair while
 * the lines keep coming (`src/lib/mac-flap.ts`); many MACs at once is a loop. `ip_duplicate`: another machine answers
 * for one of the switch's own addresses (`%IP-4-DUPADDR`). `ip_conflict`: a core's ARP table found an IP flip-flopping
 * between machines (`src/lib/ip-conflict.ts`), raised by the ARP read once per IP per few hours.
 */
export const EVENT_TYPES = [
  "login_success",
  "login_failed",
  "logout",
  "config_changed",
  "config_saved",
  "config_unsaved",
  "ssh_host_key_changed",
  "device_down",
  "device_up",
  "device_unreachable",
  "port_down",
  "port_up",
  "port_errdisabled",
  "mac_flap",
  "ip_duplicate",
  "ip_conflict",
  "syslog_gap",
  "collector_stale",
  "daily_report",
  "device_edited",
  "terminal_opened",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/*------ Config Archive ------*/
/** What made a config fetch run: a `CONFIG_I` message, the nightly fetch-all, an admin's button, or the setup page. */
export const CONFIG_TRIGGERS = ["syslog", "scheduled", "manual", "setup"] as const;
export type ConfigTrigger = (typeof CONFIG_TRIGGERS)[number];

/*------ Notifications ------*/
/** Email (SMTP) is planned and not built yet: a channel can't be made with it. */
export const NOTIFICATION_CHANNEL_KINDS = ["bale", "telegram", "email", "webhook"] as const;
export type NotificationChannelKind = (typeof NOTIFICATION_CHANNEL_KINDS)[number];

/** One delivery of one event to one channel. `throttled`: a rule's `throttle_seconds` held it back. */
export const NOTIFICATION_STATUSES = ["pending", "sent", "failed", "throttled"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

/*------ Collector ------*/
/**
 * A collector heartbeat older than this means the collector is gone (stopped, crashed, or cut off from the database):
 * the map's data is stale, and `collector.watchdog` records a `collector_stale` event. It writes one every 10 s.
 */
export const COLLECTOR_STALE_MS = 60_000;
