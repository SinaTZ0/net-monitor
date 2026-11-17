import { CircleAlertIcon, CircleCheckIcon, LayersIcon, RouterIcon, TagIcon, WifiIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { formatDate, formatDuration } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { HostMatch, HostPlace } from "#/orpc/host/contract";
import { m } from "#/paraglide/messages";
import { ReadButton } from "#/routes/tools_find_host/components/read-button";

/*===== Host Card =====*/
// One MAC, read on a phone in the corridor: the switch port it is on in large type, the wall jack to walk to, the
// building and floor, the VLAN and how fresh the answer is; the places it was seen before folded under it.

type Props = {
  match: HostMatch;
  /** The server's clock, for "how long ago". */
  now: Date;
  /** The query was an IP: the card says when this MAC had it, and a read also reads the ARP tables. */
  isIpQuery: boolean;
  /** The monitor has a switch account: without one nothing can be read. */
  canRead: boolean;
  /** The cores' ARP reads are running. */
  arpReading: boolean;
  /** The cores' latest ARP read: a MAC that had the IP then has it now. */
  arpReadAt: Date | null;
};

export function HostCard({ match, now, isIpQuery, canRead, arpReading, arpReadAt }: Props) {
  const ago = (at: Date) => formatDuration(now.getTime() - at.getTime());
  const [current, ...before] = match.places;

  return (
    <article className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border">
      {/*===== MAC =====*/}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p className="text-body-sm">
          <span className="text-muted-foreground">{m.host_mac()} </span>
          <bdi dir="ltr" className="font-mono break-all">
            {match.mac}
          </bdi>
        </p>
        <div className="flex flex-wrap gap-2">
          {match.own && (
            <Badge variant="info">
              <RouterIcon aria-hidden />
              {m.host_own()}
            </Badge>
          )}
          {match.virtual && (
            <Badge variant="secondary">
              <LayersIcon aria-hidden />
              {m.host_virtual()}
            </Badge>
          )}
          {current?.viaAp && (
            <Badge variant="secondary">
              <WifiIcon aria-hidden />
              {m.host_via_ap()}
            </Badge>
          )}
        </div>
      </div>

      {/*===== Where It Is =====*/}
      {current ? <CurrentPlace place={current} ago={ago} /> : <p className="text-body-sm">{m.host_no_place()}</p>}

      {/*===== Facts =====*/}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
        {current && (
          <>
            <Fact label={m.host_fact_last()}>{m.host_ago({ duration: ago(current.lastSeenAt) })}</Fact>
            <Fact label={m.host_fact_first()}>{formatDate(current.firstSeenAt, { dateStyle: "medium" })}</Fact>
            <Fact label={m.host_fact_vlan()}>
              <span className="tabular-nums">{current.vlan}</span>
            </Fact>
          </>
        )}
        {match.ips.length > 0 && (
          <Fact label={m.host_fact_ip()}>
            <span className="flex flex-col items-start">
              {match.ips.map((entry) => (
                <bdi key={entry.ip} dir="ltr" className="font-mono">
                  {entry.ip}
                </bdi>
              ))}
            </span>
          </Fact>
        )}
      </dl>

      {isIpQuery && match.ipLastSeenAt && (
        <p className="text-body-sm text-muted-foreground">
          {arpReadAt !== null && match.ipLastSeenAt.getTime() >= arpReadAt.getTime()
            ? m.host_had_ip_now()
            : m.host_had_ip({ ago: ago(match.ipLastSeenAt) })}
        </p>
      )}

      {/*===== Seen Before =====*/}
      {before.length > 0 && (
        <details className="group rounded-lg bg-muted ring-1 ring-border">
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
            {m.host_history({ count: before.length })}
          </summary>
          <ul className="flex flex-col gap-3 px-3 pb-3">
            {before.map((place) => (
              <li key={`${place.deviceId} ${place.port} ${place.vlan}`} className="flex flex-col text-body-sm">
                <bdi dir="ltr" className="font-medium">
                  {place.deviceName} · {place.port}
                </bdi>
                {place.jack && <span dir="auto">{m.jack_named({ label: place.jack })}</span>}
                {placeName(place) && <span className="text-muted-foreground">{placeName(place)}</span>}
                <span className="text-muted-foreground">
                  {m.host_history_span({
                    from: formatDate(place.firstSeenAt, { dateStyle: "medium" }),
                    to: formatDate(place.lastSeenAt, { dateStyle: "medium" }),
                  })}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/*===== Read Again =====*/}
      {(current || isIpQuery) && (
        <ReadButton
          deviceId={current?.deviceId}
          arp={isIpQuery}
          reading={(current?.reading ?? false) || (isIpQuery && arpReading)}
          disabled={!canRead}
          label={current ? m.host_read_again() : m.host_read_arp()}
        />
      )}
    </article>
  );
}

/*===== Parts =====*/

const placeName = (place: HostPlace) => [place.buildingName, place.areaName].filter(Boolean).join(" · ");

/** The switch port in large type, its jack, place and description, and whether the last read still found it there. */
function CurrentPlace({ place, ago }: { place: HostPlace; ago: (at: Date) => string }) {
  // The switch was read after the MAC was last seen on this port: it had left by then.
  const gone = place.readAt !== null && place.readAt.getTime() > place.lastSeenAt.getTime();
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-h3">
        <bdi dir="ltr">
          {place.deviceName} · {place.port}
        </bdi>
      </h3>
      {place.jack && (
        <p className="flex items-center gap-2 text-body">
          <TagIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span dir="auto">{m.jack_named({ label: place.jack })}</span>
        </p>
      )}
      {placeName(place) && <p className="text-body-sm text-muted-foreground">{placeName(place)}</p>}
      {place.description && (
        <p className="text-body-sm text-muted-foreground" dir="auto">
          {place.description}
        </p>
      )}
      {place.readAt && (
        <p className={cn("flex items-start gap-2 text-body-sm", gone ? "text-warning" : "text-success")}>
          {gone ? (
            <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          )}
          <span>{gone ? m.host_gone({ ago: ago(place.readAt) }) : m.host_here({ ago: ago(place.readAt) })}</span>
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
