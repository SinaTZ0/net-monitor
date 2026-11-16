import { CircleCheckIcon, CircleDashedIcon, CircleSlashIcon, CircleXIcon, TriangleAlertIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Badge } from "#/components/primitive/badge/badge";
import { cn } from "#/lib/utils";
import type { DeviceState } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Device State =====*/
// How each state looks wherever it shows (PLAN.md 3.7): green up, red down, grey unreachable, amber degraded, dashed
// unknown. The colour always comes with its icon and word (docs/frontend/app-identity.md → Constraints).

type StateLook = {
  /** A message function, called in render. */
  label: () => string;
  icon: LucideIcon;
  /** The state's text colour. */
  text: string;
  /** The state's fill, for a lane stripe or a dot beside the icon. */
  fill: string;
  badge: "success" | "destructive" | "secondary" | "warning" | "outline";
};

export const DEVICE_STATE_LOOK: Record<DeviceState, StateLook> = {
  up: { label: m.device_state_up, icon: CircleCheckIcon, text: "text-success", fill: "bg-success", badge: "success" },
  down: {
    label: m.device_state_down,
    icon: CircleXIcon,
    text: "text-destructive",
    fill: "bg-destructive",
    badge: "destructive",
  },
  unreachable: {
    label: m.device_state_unreachable,
    icon: CircleSlashIcon,
    text: "text-muted-foreground",
    fill: "bg-muted-foreground",
    badge: "secondary",
  },
  degraded: {
    label: m.device_state_degraded,
    icon: TriangleAlertIcon,
    text: "text-warning",
    fill: "bg-warning",
    badge: "warning",
  },
  unknown: {
    label: m.device_state_unknown,
    icon: CircleDashedIcon,
    text: "text-muted-foreground",
    fill: "bg-muted-foreground",
    badge: "outline",
  },
};

/** The state as a pill: icon and word in its colour. */
export function DeviceStateBadge({ state, className }: { state: DeviceState; className?: string }) {
  const look = DEVICE_STATE_LOOK[state];
  const Icon = look.icon;
  return (
    <Badge variant={look.badge} className={className}>
      <Icon data-icon="inline-start" />
      {look.label()}
    </Badge>
  );
}

/** The state's icon alone, in its colour, with the word for screen readers. */
export function DeviceStateIcon({ state, className }: { state: DeviceState; className?: string }) {
  const look = DEVICE_STATE_LOOK[state];
  const Icon = look.icon;
  return (
    <span className="inline-flex shrink-0">
      <Icon aria-hidden className={cn("size-4", look.text, className)} />
      <span className="sr-only">{look.label()}</span>
    </span>
  );
}
