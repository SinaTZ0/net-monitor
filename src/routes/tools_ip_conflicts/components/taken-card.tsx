import { LayersIcon, TriangleAlertIcon } from "lucide-react";

import { Badge } from "#/components/primitive/badge/badge";
import { formatDate, formatDuration } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { TakenAddress } from "#/orpc/conflict/contract";
import { m } from "#/paraglide/messages";
import { FindHostLink, MachinePlace } from "#/routes/tools_ip_conflicts/components/machine-place";

/*===== Taken Address Card =====*/
// A switch whose own address another machine answers for (`%IP-4-DUPADDR` in its syslog): the switch and the address,
// the other machine's MAC, and where that machine is plugged in, which is where to go.

export function TakenCard({ entry, now }: { entry: TakenAddress; now: Date }) {
  return (
    <article
      className={cn("flex flex-col gap-3 rounded-lg bg-card p-4 ring-1", entry.active ? "ring-warning" : "ring-border")}
    >
      {/*===== Switch =====*/}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-h4 wrap-break-word">
            <bdi dir="ltr">
              {entry.deviceName} · {entry.ip}
            </bdi>
          </h3>
          {(entry.place || entry.interface) && (
            <p className="text-body-sm text-muted-foreground">
              {entry.place}
              {entry.place && entry.interface && " · "}
              {entry.interface && <bdi dir="ltr">{entry.interface}</bdi>}
            </p>
          )}
        </div>
        {entry.active ? (
          <Badge variant="warning">
            <TriangleAlertIcon aria-hidden />
            {m.ipc_active()}
          </Badge>
        ) : (
          <Badge variant="secondary">{m.ipc_stopped()}</Badge>
        )}
      </div>

      {/*===== The Other Machine =====*/}
      <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 ring-1 ring-border">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <p className="text-body-sm">
            <span className="text-muted-foreground">{m.ipc_taken_by()} </span>
            <bdi dir="ltr" className="font-mono break-all">
              {entry.mac}
            </bdi>
          </p>
          {entry.virtual && (
            <Badge variant="secondary">
              <LayersIcon aria-hidden />
              {m.host_virtual()}
            </Badge>
          )}
        </div>
        <MachinePlace place={entry.macPlace} now={now} />
        <FindHostLink mac={entry.mac} />
      </div>

      <p className="flex flex-wrap gap-x-3 text-body-sm text-muted-foreground">
        <span>{m.loop_mac_reports({ count: entry.count })}</span>
        <span>{formatDate(entry.firstAt, { dateStyle: "short", timeStyle: "short" })}</span>
        <time dateTime={entry.lastAt.toISOString()}>
          {m.hub_ago({ duration: formatDuration(now.getTime() - entry.lastAt.getTime()) })}
        </time>
      </p>
    </article>
  );
}
