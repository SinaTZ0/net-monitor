import { ArrowRightLeftIcon, CableIcon, RepeatIcon, TagIcon, TriangleAlertIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { formatDate, formatDuration, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { LoopGroup, LoopPort } from "#/orpc/loop/contract";
import { m } from "#/paraglide/messages";

/*===== Flap Card =====*/
// One switch and port pair, read on a phone: which ports and what is known about them (wall jack, description, map
// link), whether it looks like a loop or a machine moving, how often and when, and the MACs on request. A loop is
// drawn in the warning tone; a machine moving stays quiet.

type Props = {
  group: LoopGroup;
  /** The server's clock, for "how long ago". */
  now: Date;
};

/** "Tue 14:20": a week's flaps are told apart by the weekday. */
const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", hour: "2-digit", minute: "2-digit" };

/** A link on the map or a trunk: where MACs from the rest of the network normally are. */
const isUplink = (port: LoopPort) => port.linkTo !== null || port.trunk;

export function FlapCard({ group, now }: Props) {
  const ago = (at: Date) => m.hub_ago({ duration: formatDuration(now.getTime() - at.getTime()) });
  const [a, b] = group.ports;
  // A loop on an access port drags the MACs the switch knows from its uplink onto that port: they flap between the
  // uplink and the looped port, which is where to go.
  const lookAt = isUplink(a) && !isUplink(b) ? b : isUplink(b) && !isUplink(a) ? a : null;

  return (
    <article
      className={cn(
        "flex flex-col gap-3 rounded-lg bg-card p-4 ring-1",
        group.loop ? "ring-warning/60" : "ring-border",
      )}
    >
      {/*===== Ports =====*/}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-h4 break-words">
            <bdi dir="ltr">
              {group.deviceName} · {a.name} ⇄ {b.name}
            </bdi>
          </h3>
          {group.place && <p className="text-body-sm text-muted-foreground">{group.place}</p>}
        </div>
        {group.loop ? (
          <Badge variant="warning">
            <TriangleAlertIcon aria-hidden />
            {m.loop_kind_loop()}
          </Badge>
        ) : (
          <Badge variant="secondary">
            <ArrowRightLeftIcon aria-hidden />
            {m.loop_kind_move()}
          </Badge>
        )}
      </div>

      <p className="text-body-sm">
        {group.loop
          ? m.loop_why_loop({ count: group.peakMacs })
          : group.peakMacs > 1
            ? m.loop_why_moves({ count: group.peakMacs })
            : m.loop_why_move()}
      </p>
      {group.loop && lookAt && (
        <p className="flex items-start gap-2 text-body-sm font-medium text-warning">
          <RepeatIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{m.loop_look_here({ port: lookAt.name })}</span>
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {group.ports.map((port) => (
          <li key={port.name}>
            <PortLine port={port} />
          </li>
        ))}
      </ul>

      {/*===== Facts =====*/}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
        <Fact label={m.loop_fact_reports()}>
          <span className="text-h4 tabular-nums">{formatNumber(group.count)}</span>
          {group.episodes > 1 && (
            <span className="block text-muted-foreground">{m.loop_bursts({ count: group.episodes })}</span>
          )}
        </Fact>
        <Fact label={m.loop_fact_peak()}>
          <span className="text-h4 tabular-nums">
            {formatNumber(group.peakMacs)}
            {group.truncated && "+"}
          </span>
        </Fact>
        <Fact label={m.loop_fact_first()}>{formatDate(group.firstAt, WHEN)}</Fact>
        <Fact label={m.loop_fact_last()}>
          <time dateTime={group.lastAt.toISOString()}>{ago(group.lastAt)}</time>
        </Fact>
      </dl>

      {group.vlans.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {group.vlans.map((vlan) => (
            <Badge key={vlan} variant="outline">
              {m.hub_vlan({ vlan })}
            </Badge>
          ))}
        </div>
      )}

      {/*===== MACs =====*/}
      <details className="group rounded-lg bg-muted ring-1 ring-border">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
          {m.loop_macs_title({ count: group.macs.length })}
        </summary>
        <ul className="flex flex-col gap-1 px-3 pb-3">
          {group.macs.map((mac) => (
            <li key={`${mac.vlan} ${mac.mac}`} className="flex flex-wrap items-baseline gap-x-3 text-body-sm">
              <bdi dir="ltr" className="font-mono">
                {mac.mac}
              </bdi>
              <span className="text-muted-foreground">{m.hub_vlan({ vlan: mac.vlan })}</span>
              <span className="text-muted-foreground">{m.loop_mac_reports({ count: mac.count })}</span>
            </li>
          ))}
        </ul>
        {group.truncated && <p className="px-3 pb-3 text-body-sm text-muted-foreground">{m.loop_macs_more()}</p>}
      </details>
    </article>
  );
}

/*===== Parts =====*/

/** A port with its wall jack, its description, and whether it is a link on the map or a trunk. */
function PortLine({ port }: { port: LoopPort }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <bdi dir="ltr" className="font-medium">
          {port.name}
        </bdi>
        {port.linkTo !== null && (
          <Badge variant="info">
            <CableIcon aria-hidden />
            {port.linkTo ? (
              <span>
                {m.loop_port_link()} <bdi dir="ltr">{port.linkTo}</bdi>
              </span>
            ) : (
              m.loop_port_link()
            )}
          </Badge>
        )}
        {port.linkTo === null && port.trunk && <Badge variant="outline">{m.loop_port_trunk()}</Badge>}
      </div>
      {port.jack && (
        <p className="flex items-center gap-2 text-body-sm">
          <TagIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span dir="auto">{m.jack_named({ label: port.jack })}</span>
        </p>
      )}
      {port.description && (
        <p className="text-body-sm break-words text-muted-foreground" dir="auto">
          {port.description}
        </p>
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
