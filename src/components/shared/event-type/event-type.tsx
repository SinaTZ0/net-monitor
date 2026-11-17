import {
  ArrowLeftRightIcon,
  BanIcon,
  CircleArrowDownIcon,
  CircleArrowUpIcon,
  CircleSlashIcon,
  ClipboardListIcon,
  CopyIcon,
  FingerprintIcon,
  KeyRoundIcon,
  LogOutIcon,
  MessageSquareWarningIcon,
  PencilLineIcon,
  PlugIcon,
  RepeatIcon,
  SaveIcon,
  SaveOffIcon,
  SettingsIcon,
  SquareTerminalIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
  UnplugIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { EVENT_TYPE_LABEL } from "#/lib/device-labels";
import type { EventType } from "#/lib/network-constants";
import { cn } from "#/lib/utils";

/*===== Event Type =====*/
// An event's type as an icon and its word, wherever events are listed (the audit log, the device page, the map's
// sheet). Bad news is red, a warning amber, a recovery green; the word always comes with the colour
// (docs/frontend/app-identity.md → Constraints).

export const EVENT_TYPE_LOOK: Record<EventType, { icon: LucideIcon; text: string }> = {
  login_success: { icon: KeyRoundIcon, text: "text-foreground" },
  login_failed: { icon: ShieldAlertIcon, text: "text-destructive" },
  logout: { icon: LogOutIcon, text: "text-muted-foreground" },
  config_changed: { icon: PencilLineIcon, text: "text-foreground" },
  config_saved: { icon: SaveIcon, text: "text-muted-foreground" },
  config_unsaved: { icon: SaveOffIcon, text: "text-warning" },
  ssh_host_key_changed: { icon: FingerprintIcon, text: "text-destructive" },
  device_edited: { icon: SettingsIcon, text: "text-muted-foreground" },
  terminal_opened: { icon: SquareTerminalIcon, text: "text-foreground" },
  device_down: { icon: CircleArrowDownIcon, text: "text-destructive" },
  device_up: { icon: CircleArrowUpIcon, text: "text-success" },
  device_unreachable: { icon: CircleSlashIcon, text: "text-muted-foreground" },
  port_down: { icon: UnplugIcon, text: "text-destructive" },
  port_up: { icon: PlugIcon, text: "text-success" },
  port_errdisabled: { icon: BanIcon, text: "text-warning" },
  mac_flap: { icon: RepeatIcon, text: "text-warning" },
  ip_duplicate: { icon: CopyIcon, text: "text-destructive" },
  ip_conflict: { icon: ArrowLeftRightIcon, text: "text-destructive" },
  syslog_gap: { icon: MessageSquareWarningIcon, text: "text-warning" },
  collector_stale: { icon: TriangleAlertIcon, text: "text-warning" },
  daily_report: { icon: ClipboardListIcon, text: "text-muted-foreground" },
};

/** The type's icon in its colour, then its word in the text colour. */
export function EventTypeLabel({ type, className }: { type: EventType; className?: string }) {
  const look = EVENT_TYPE_LOOK[type];
  const Icon = look.icon;
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <Icon aria-hidden className={cn("size-4 shrink-0", look.text)} />
      {EVENT_TYPE_LABEL[type]()}
    </span>
  );
}
