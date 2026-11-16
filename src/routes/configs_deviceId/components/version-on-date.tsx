import { useId, useState } from "react";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { formatDate } from "#/lib/locale";
import type { ConfigVersionItem } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";

/*===== The Config on a Day =====*/
// "What did it look like a week ago?": the version that was in use then, the newest fetched before that moment. A
// version holds from its fetch until the next one's, so it's the config of every day in between.

const AGES = [
  { value: "1", days: 1, label: m.configs_age_day },
  { value: "7", days: 7, label: m.configs_age_week },
  { value: "30", days: 30, label: m.configs_age_month },
  { value: "90", days: 90, label: m.configs_age_quarter },
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const dateTime = { dateStyle: "medium", timeStyle: "short" } as const;

export function VersionOnDate({
  versions,
  onPick,
}: {
  /** Newest first. */
  versions: ConfigVersionItem[];
  onPick: (versionId: number) => void;
}) {
  const id = useId();
  const [age, setAge] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const items = AGES.map((entry) => ({ value: entry.value, label: entry.label() }));

  const pick = (value: string | null) => {
    setAge(value);
    const chosen = AGES.find((entry) => entry.value === value);
    if (!chosen) return;
    const moment = new Date(Date.now() - chosen.days * DAY_MS);
    const version = versions.find((entry) => entry.fetchedAt <= moment);
    if (!version) {
      const oldest = versions.at(-1);
      setNote(oldest ? m.configs_age_none({ time: formatDate(oldest.fetchedAt, dateTime) }) : null);
      return;
    }
    setNote(m.configs_age_shown({ time: formatDate(moment, dateTime) }));
    onPick(version.id);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-body-sm text-muted-foreground">
        {m.configs_age_label()}
      </label>
      <Select items={items} value={age} onValueChange={pick}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder={m.configs_age_placeholder()} />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {note && (
        <p className="text-caption text-muted-foreground" aria-live="polite">
          {note}
        </p>
      )}
    </div>
  );
}
