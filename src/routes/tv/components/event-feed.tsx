import type { CSSProperties } from "react";

import { EVENT_TYPE_LOOK } from "#/components/shared/event-type/event-type";
import { EVENT_TYPE_LABEL } from "#/lib/device-labels";
import { formatDate } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { TvEvent } from "#/orpc/tv/contract";
import { m } from "#/paraglide/messages";
import { TvPanel } from "#/routes/tv/components/tv-panel";

/*===== Event Feed =====*/
// The latest events, newest on top: each its time, its type's icon in its colour and its word, the device and the
// switch account. A new event slides in at the top as the screen polls; the rest keep their places.

export function EventFeed({ events }: { events: TvEvent[] }) {
  return (
    <TvPanel title={m.tv_feed_title()} className="flex-1 overflow-hidden">
      {events.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">{m.tv_feed_empty()}</p>
      ) : (
        <ol className="flex min-h-0 flex-col overflow-hidden">
          {events.map((event, index) => {
            const look = EVENT_TYPE_LOOK[event.type];
            const Icon = look.icon;
            return (
              <li
                key={event.id}
                className="flex tv-feed-in items-center gap-3 border-b border-border/60 py-2 last:border-b-0"
                style={{ "--delay": `${(0.6 + index * 0.09).toFixed(2)}s` } as CSSProperties}
              >
                <time
                  dateTime={event.at.toISOString()}
                  className="w-12 shrink-0 text-caption text-muted-foreground tabular-nums"
                >
                  {formatDate(event.at, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}
                </time>
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-muted ring-1 ring-border">
                  <Icon aria-hidden className={cn("size-4", look.text)} />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-body-sm font-medium">{EVENT_TYPE_LABEL[event.type]()}</span>
                  <span className="flex min-w-0 gap-2 text-caption text-muted-foreground">
                    {event.deviceName && (
                      <span dir="ltr" className="truncate font-mono">
                        {event.deviceName}
                      </span>
                    )}
                    {event.actorUser && (
                      <span dir="ltr" className="truncate">
                        {event.actorUser}
                      </span>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </TvPanel>
  );
}
