import { XIcon } from "lucide-react";
import { useCallback } from "react";

import { Button } from "#/components/primitive/button/button";
import { Input } from "#/components/primitive/input/input";
import { Label } from "#/components/primitive/label/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { useSearchText } from "#/hooks/use-search-text";
import { EVENT_TYPE_LABEL } from "#/lib/device-labels";
import { EVENT_TYPES } from "#/lib/network-constants";
import type { EventType } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";
import type { EventsSearch } from "#/routes/events/search-params";

/*===== Filters =====*/
// One row of filters above the log (docs/frontend/search-params.md): choices apply at once, typed text after a pause.
// "Any" is the absent value; it has its own item because a select can't be emptied otherwise.

const ANY = "any";

type Props = {
  search: EventsSearch;
  devices: { id: number; name: string }[];
  onChange: (patch: Partial<EventsSearch>) => void;
};

export function EventFiltersBar({ search, devices, onChange }: Props) {
  const commitUser = useCallback((user: string) => onChange({ user: user || undefined }), [onChange]);
  const commitIp = useCallback((ip: string) => onChange({ ip: ip || undefined }), [onChange]);
  const [user, setUser] = useSearchText({ value: search.user ?? "", onCommit: commitUser });
  const [ip, setIp] = useSearchText({ value: search.ip ?? "", onCommit: commitIp });

  const typeItems = [
    { value: ANY, label: m.events_filter_any_type() },
    ...EVENT_TYPES.map((type) => ({ value: type, label: EVENT_TYPE_LABEL[type]() })),
  ];
  const deviceItems = [
    { value: ANY, label: m.events_filter_any_device() },
    ...devices.map((device) => ({ value: String(device.id), label: device.name })),
  ];
  const any =
    search.type !== undefined ||
    search.device !== undefined ||
    !!search.user ||
    !!search.ip ||
    !!search.from ||
    !!search.to ||
    !!search.hideSystem;

  return (
    <fieldset className="grid gap-3 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border sm:grid-cols-2 lg:grid-cols-4">
      <legend className="sr-only">{m.events_filters()}</legend>

      {/*------ Type and Device ------*/}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-type">{m.events_filter_type()}</Label>
        <Select
          items={typeItems}
          value={search.type ?? ANY}
          onValueChange={(value) => onChange({ type: value === ANY ? undefined : (value as EventType) })}
        >
          <SelectTrigger id="events-type" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {typeItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-device">{m.events_filter_device()}</Label>
        <Select
          items={deviceItems}
          value={search.device === undefined ? ANY : String(search.device)}
          onValueChange={(value) => onChange({ device: value === ANY || !value ? undefined : Number(value) })}
        >
          <SelectTrigger id="events-device" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {deviceItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/*------ Who ------*/}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-user">{m.events_filter_user()}</Label>
        <Input id="events-user" dir="ltr" value={user} onChange={(event) => setUser(event.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-ip">{m.events_filter_ip()}</Label>
        <Input
          id="events-ip"
          dir="ltr"
          inputMode="decimal"
          placeholder="192.168."
          value={ip}
          onChange={(event) => setIp(event.target.value.replace(/[^\d.]/g, ""))}
        />
      </div>

      {/*------ When ------*/}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-from">{m.events_filter_from()}</Label>
        <Input
          id="events-from"
          type="date"
          value={search.from ?? ""}
          onChange={(event) => onChange({ from: event.target.value || undefined })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="events-to">{m.events_filter_to()}</Label>
        <Input
          id="events-to"
          type="date"
          value={search.to ?? ""}
          onChange={(event) => onChange({ to: event.target.value || undefined })}
        />
      </div>
      <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
        <Button
          variant="outline"
          aria-pressed={!!search.hideSystem}
          onClick={() => onChange({ hideSystem: search.hideSystem ? undefined : true })}
        >
          {m.events_filter_hide_system()}
        </Button>
        {any && (
          <Button
            variant="ghost"
            onClick={() =>
              onChange({
                type: undefined,
                device: undefined,
                user: undefined,
                ip: undefined,
                from: undefined,
                to: undefined,
                hideSystem: undefined,
              })
            }
          >
            <XIcon data-icon="inline-start" />
            {m.events_filter_clear()}
          </Button>
        )}
      </div>
    </fieldset>
  );
}
