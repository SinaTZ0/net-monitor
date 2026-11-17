import { CircleCheckIcon, LayersIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { formatDate, formatDuration } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { ConflictMachine, IpConflict } from "#/orpc/conflict/contract";
import { m } from "#/paraglide/messages";
import { ConflictNoteForm } from "#/routes/tools_ip_conflicts/components/conflict-note-form";
import { FindHostLink, MachinePlace } from "#/routes/tools_ip_conflicts/components/machine-place";

/*===== Conflict Card =====*/
// One IP two (or more) machines fight over, read on a phone: the IP large, whether it is going on now, how often its
// MAC flipped, and each machine with the switch port and wall jack it is plugged into, so both can be walked to.

type Props = {
  entry: IpConflict;
  /** The server's clock, for "how long ago". */
  now: Date;
  /** Admins may mark a conflict as known. */
  canNote: boolean;
};

/** "Tue 14:20": when a conflict started is a weekday and an hour more than a date. */
const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", hour: "2-digit", minute: "2-digit" };

export function ConflictCard({ entry, now, canNote }: Props) {
  const [noting, setNoting] = useState(false);
  const ago = (at: Date) => m.hub_ago({ duration: formatDuration(now.getTime() - at.getTime()) });
  const warn = entry.active && !entry.note;
  const where = [entry.coreName, entry.interface].filter(Boolean).join(" · ");
  const holder = holderOf(entry);

  return (
    <article className={cn("flex flex-col gap-3 rounded-lg bg-card p-4 ring-1", warn ? "ring-warning" : "ring-border")}>
      {/*===== IP =====*/}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-h3">
            <bdi dir="ltr" className="font-mono">
              {entry.ip}
            </bdi>
          </h3>
          <p className="text-body-sm text-muted-foreground">
            {m.ipc_seen_on()}{" "}
            <bdi dir="ltr" className="break-all">
              {where}
            </bdi>
          </p>
        </div>
        {entry.note ? (
          <Badge variant="success">
            <CircleCheckIcon aria-hidden />
            {m.ipc_known()}
          </Badge>
        ) : entry.active ? (
          <Badge variant="warning">
            <TriangleAlertIcon aria-hidden />
            {m.ipc_active()}
          </Badge>
        ) : (
          <Badge variant="secondary">{m.ipc_stopped()}</Badge>
        )}
      </div>

      <p className="text-body-sm">{m.ipc_why({ count: entry.machines.length })}</p>
      {entry.note && (
        <p className="text-body-sm" dir="auto">
          {m.ipc_noted({ note: entry.note.text })}
        </p>
      )}

      {/*===== Facts =====*/}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm sm:grid-cols-3">
        <Fact label={m.ipc_fact_changes()}>
          <span className="text-h4 tabular-nums">{m.ipc_changes({ count: entry.changes })}</span>
        </Fact>
        <Fact label={m.ipc_fact_last()}>{ago(entry.lastAt)}</Fact>
        <Fact label={m.ipc_fact_first()}>{formatDate(entry.firstAt, WHEN)}</Fact>
      </dl>

      {/*===== Machines =====*/}
      <ul className="flex flex-col gap-3" aria-label={m.ipc_machines()}>
        {entry.machines.map((machine) => (
          <li key={machine.mac}>
            <Machine machine={machine} holds={machine.mac === holder} now={now} />
          </li>
        ))}
      </ul>

      {/*===== Note =====*/}
      {canNote &&
        (noting ? (
          <ConflictNoteForm ip={entry.ip} note={entry.note?.text ?? ""} onDone={() => setNoting(false)} />
        ) : (
          <Button variant="outline" className="w-full sm:w-fit" onClick={() => setNoting(true)}>
            <CircleCheckIcon data-icon="inline-start" />
            {entry.note ? m.ipc_note_edit() : m.ipc_note_action()}
          </Button>
        ))}
    </article>
  );
}

/*===== Parts =====*/

/** One machine: its MAC, whether it holds the IP now, how often it took it, and where it is. */
function Machine({ machine, holds, now }: { machine: ConflictMachine; holds: boolean; now: Date }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted p-3 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-body-sm">
          <span className="text-muted-foreground">{m.host_mac()} </span>
          <bdi dir="ltr" className="font-mono break-all">
            {machine.mac}
          </bdi>
        </p>
        <div className="flex flex-wrap gap-2">
          {holds && <Badge variant="info">{m.ipc_holds()}</Badge>}
          {machine.virtual && (
            <Badge variant="secondary">
              <LayersIcon aria-hidden />
              {m.host_virtual()}
            </Badge>
          )}
        </div>
      </div>
      <p className="text-body-sm text-muted-foreground">{m.ipc_takes({ count: machine.takes })}</p>
      <MachinePlace place={machine.place} now={now} />
      <FindHostLink mac={machine.mac} />
    </div>
  );
}

/**
 * The machine that had the IP at the core's last read: the one seen with it latest, and only if that was the last read
 * (an IP not listed since has no holder). The latest only: two reads running at once can leave both at or after it.
 */
function holderOf(entry: IpConflict): string | null {
  const [latest] = entry.machines.toSorted((a, b) => (b.lastHadAt?.getTime() ?? 0) - (a.lastHadAt?.getTime() ?? 0));
  if (!latest?.lastHadAt || !entry.coreReadAt || latest.lastHadAt < entry.coreReadAt) return null;
  return latest.mac;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
