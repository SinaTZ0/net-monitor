import { Link } from "@tanstack/react-router";

import { formatDate, formatList, formatNumber } from "#/lib/locale";
import type { ConfigChange, ConfigVersionItem } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";
import { CONFIG_TRIGGER_LABEL } from "#/routes/configs_deviceId/labels";

/*===== Versions =====*/
// The device's versions, newest first: when each was fetched and why, how many lines it changed, and who made the
// changes it holds. Each one opens its diff against the version before it.

const dateTime = { dateStyle: "medium", timeStyle: "short" } as const;

/** Who made a change, in a few words: `admin (192.168.1.10)`, or that no syslog told of it. */
export function changeAuthor(change: ConfigChange): string {
  if (change.unlogged) return m.configs_change_unlogged();
  if (!change.actorUser) return m.configs_change_unknown_user();
  return change.actorIp ? m.event_actor({ user: change.actorUser, ip: change.actorIp }) : change.actorUser;
}

export function LineCounts({ added, removed }: { added: number | null; removed: number | null }) {
  if (added === null || removed === null) {
    return <span className="text-caption text-muted-foreground">{m.configs_first_version()}</span>;
  }
  return (
    <span className="text-caption">
      <bdi dir="ltr" aria-hidden>
        <span className="text-success">+{formatNumber(added)}</span>{" "}
        <span className="text-destructive">−{formatNumber(removed)}</span>
      </bdi>
      <span className="sr-only">
        {m.configs_lines_label({ added: formatNumber(added), removed: formatNumber(removed) })}
      </span>
    </span>
  );
}

export function VersionList({
  deviceId,
  versions,
  selectedId,
  full,
}: {
  deviceId: number;
  versions: ConfigVersionItem[];
  selectedId: number | null;
  full: boolean | undefined;
}) {
  return (
    <ol className="flex flex-col overflow-hidden rounded-md border" aria-label={m.configs_versions_title()}>
      {versions.map((version) => {
        const authors = [...new Set(version.changes.map(changeAuthor))];
        return (
          <li key={version.id} className="border-b last:border-b-0">
            <Link
              to="/configs/$deviceId"
              params={{ deviceId: String(deviceId) }}
              search={{ to: version.id, full }}
              aria-current={version.id === selectedId ? "true" : undefined}
              className="flex flex-col gap-1 px-4 py-3 outline-none hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=true]:bg-accent"
            >
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <time dateTime={version.fetchedAt.toISOString()} className="text-body-sm font-medium">
                  {formatDate(version.fetchedAt, dateTime)}
                </time>
                <LineCounts added={version.linesAdded} removed={version.linesRemoved} />
              </span>
              <span className="text-caption text-muted-foreground">
                {CONFIG_TRIGGER_LABEL[version.trigger]()}
                {authors.length > 0 && ` · ${formatList(authors)}`}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
