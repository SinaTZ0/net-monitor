import { formatDate, formatRelativeDays } from "#/lib/locale";
import type { UnusedPort } from "#/orpc/ports/contract";
import { daysBetween } from "#/orpc/ports/unused";
import { m } from "#/paraglide/messages";

/*===== Port Chips =====*/
// A switch's ports as small tiles that wrap: the port, how long since it was up, and its wall jack or description
// when known, so a whole floor's unused ports fit on a phone screen.

type Props = {
  ports: UnusedPort[];
  /** The server's clock, for "how long ago". */
  now: Date;
  /** Names the list for screen readers («Unused ports of s_413»). */
  label: string;
};

export function PortChips({ ports, now, label }: Props) {
  return (
    <ul aria-label={label} className="flex flex-wrap gap-2">
      {ports.map((entry) => {
        const where = entry.jack ? m.ports_jack({ label: entry.jack }) : entry.description;
        return (
          <li
            key={entry.port}
            className="flex max-w-full min-w-0 flex-col gap-0.5 rounded-md bg-muted px-2.5 py-1.5 ring-1 ring-border"
          >
            <span className="flex flex-wrap items-baseline gap-x-2">
              <bdi dir="ltr" className="font-mono text-body-sm">
                {entry.port}
              </bdi>
              <span className="text-caption text-muted-foreground">
                {entry.lastUpAt ? (
                  <time
                    dateTime={entry.lastUpAt.toISOString()}
                    title={formatDate(entry.lastUpAt, { dateStyle: "medium" })}
                  >
                    {formatRelativeDays(-daysBetween({ from: entry.lastUpAt, to: now }))}
                  </time>
                ) : (
                  m.unused_never()
                )}
              </span>
            </span>
            {where && (
              <span className="max-w-48 truncate text-caption text-muted-foreground" dir="auto">
                {where}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
