import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Switch } from "#/components/primitive/switch/switch";
import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { EVENT_TYPE_LABEL } from "#/lib/device-labels";
import { formatNumber } from "#/lib/locale";
import type { EventType } from "#/lib/network-constants";
import { THROTTLE_CHOICES } from "#/orpc/notification/contract";
import type { NotificationOverview } from "#/orpc/notification/contract";
import { m } from "#/paraglide/messages";

/*===== Rules =====*/
// Which event types each channel gets: one row per type, one switch per channel, and the type's throttle (at most one
// message per device and source address in that window, PLAN.md 3.6).

type Throttle = (typeof THROTTLE_CHOICES)[number];

function throttleLabel(seconds: number): string {
  if (seconds === 0) return m.notify_throttle_none();
  if (seconds < 3600) return m.notify_throttle_minutes({ count: formatNumber(seconds / 60) });
  return m.notify_throttle_hours({ count: formatNumber(seconds / 3600) });
}

type Props = {
  overview: NotificationOverview;
  busy: boolean;
  onToggle: (input: { eventType: EventType; channelId: number; enabled: boolean }) => void;
  onThrottle: (input: { eventType: EventType; seconds: Throttle }) => void;
};

export function RulesTable({ overview, busy, onToggle, onThrottle }: Props) {
  const throttleItems = THROTTLE_CHOICES.map((seconds) => ({ value: String(seconds), label: throttleLabel(seconds) }));
  return (
    <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
      <table className="w-full text-body-sm">
        <caption className="sr-only">{m.notify_rules_title()}</caption>
        <thead className="bg-muted text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
          <tr>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.notify_rules_type()}
            </th>
            {overview.channels.map((channel) => (
              <th key={channel.id} scope="col" className="px-4 py-2 text-center font-medium">
                {channel.name}
              </th>
            ))}
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {m.notify_rules_throttle()}
            </th>
          </tr>
        </thead>
        <tbody>
          {overview.rules.map((rule) => (
            <tr key={rule.eventType} className="border-t">
              <th scope="row" className="px-4 py-2 text-start font-normal whitespace-nowrap">
                <EventTypeLabel type={rule.eventType} />
              </th>
              {overview.channels.map((channel) => (
                <td key={channel.id} className="px-4 py-2 text-center">
                  <Switch
                    size="sm"
                    disabled={busy}
                    checked={rule.channelIds.includes(channel.id)}
                    onCheckedChange={(enabled) =>
                      onToggle({ eventType: rule.eventType, channelId: channel.id, enabled })
                    }
                    aria-label={m.notify_rule_toggle({
                      type: EVENT_TYPE_LABEL[rule.eventType](),
                      channel: channel.name,
                    })}
                  />
                </td>
              ))}
              <td className="px-4 py-2">
                <Select
                  items={throttleItems}
                  value={String(rule.throttleSeconds)}
                  disabled={busy}
                  onValueChange={(value) =>
                    value !== null && onThrottle({ eventType: rule.eventType, seconds: Number(value) as Throttle })
                  }
                >
                  <SelectTrigger
                    size="sm"
                    className="min-w-32"
                    aria-label={m.notify_rule_throttle({ type: EVENT_TYPE_LABEL[rule.eventType]() })}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {throttleItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
