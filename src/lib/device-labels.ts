import type { DeviceIcon, DeviceKind, DeviceSide, EventType } from "#/lib/network-constants";
import type { SetupSection } from "#/orpc/setup/plan";
import { m } from "#/paraglide/messages";

/*===== Device Labels =====*/
// The words for the network's kinds and places, shared by the map's sheets and the device page. Message functions, not
// strings, so each render reads the current language (docs/frontend/i18n.md).

export const DEVICE_KIND_LABEL: Record<DeviceKind, () => string> = {
  switch: m.device_kind_switch,
  core: m.device_kind_core,
  other: m.device_kind_other,
};

export const DEVICE_ICON_LABEL: Record<DeviceIcon, () => string> = {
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

export const DEVICE_SIDE_LABEL: Record<DeviceSide, () => string> = {
  south: m.map_side_south,
  north: m.map_side_north,
};

export const EVENT_TYPE_LABEL: Record<EventType, () => string> = {
  login_success: m.event_type_login_success,
  login_failed: m.event_type_login_failed,
  logout: m.event_type_logout,
  config_changed: m.event_type_config_changed,
  config_saved: m.event_type_config_saved,
  config_unsaved: m.event_type_config_unsaved,
  ssh_host_key_changed: m.event_type_ssh_host_key_changed,
  device_down: m.event_type_device_down,
  device_up: m.event_type_device_up,
  device_unreachable: m.event_type_device_unreachable,
  port_down: m.event_type_port_down,
  port_up: m.event_type_port_up,
  port_errdisabled: m.event_type_port_errdisabled,
  mac_flap: m.loop_event_type_mac_flap,
  ip_duplicate: m.loop_event_type_ip_duplicate,
  ip_conflict: m.ipc_event_type,
  syslog_gap: m.event_type_syslog_gap,
  collector_stale: m.event_type_collector_stale,
  daily_report: m.event_type_daily_report,
  device_edited: m.event_type_device_edited,
  terminal_opened: m.event_type_terminal_opened,
};

/** The parts of the monitor's switch template (PLAN.md 4.1): the setup plan's sections, and what a switch lacks. */
export const SETUP_SECTION_LABEL: Record<SetupSection, () => string> = {
  access: m.setup_section_access,
  time: m.setup_section_time,
  logging: m.setup_section_logging,
  logins: m.setup_section_logins,
  archive: m.setup_section_archive,
  snmp: m.setup_section_snmp,
};
