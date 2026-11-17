import { Link } from "@tanstack/react-router";
import { ScanSearchIcon, TagIcon, WifiIcon } from "lucide-react";

import { Badge } from "#/components/primitive/badge/badge";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { formatDuration } from "#/lib/locale";
import type { HostPlace } from "#/orpc/host/contract";
import { m } from "#/paraglide/messages";

/*===== Machine Place =====*/
// Where one machine of a conflict is plugged in, from the half-hourly MAC-table reads: the switch port to walk to, its
// wall jack, building and floor, VLAN and how fresh that is. A MAC on no access port the monitor reads says so, with
// the usual reasons, so "nowhere" isn't read as "gone".

export function MachinePlace({ place, now }: { place: HostPlace | null; now: Date }) {
  if (!place) return <p className="text-body-sm text-muted-foreground">{m.ipc_place_unknown()}</p>;
  const where = [place.buildingName, place.areaName].filter(Boolean).join(" · ");
  return (
    <div className="flex flex-col gap-1 text-body-sm">
      <p className="text-body font-medium">
        <bdi dir="ltr">
          {place.deviceName} · {place.port}
        </bdi>
      </p>
      {place.jack && (
        <p className="flex items-center gap-2">
          <TagIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span dir="auto">{m.jack_named({ label: place.jack })}</span>
        </p>
      )}
      {where && <p className="text-muted-foreground">{where}</p>}
      {/* Two isolated parts: in Persian, "VLAN 10" beside a number would otherwise be read as one left-to-right run. */}
      <p className="flex flex-wrap gap-x-2 text-muted-foreground">
        <bdi>{m.hub_vlan({ vlan: place.vlan })}</bdi>
        <span>{m.ipc_place_seen({ ago: formatDuration(now.getTime() - place.lastSeenAt.getTime()) })}</span>
      </p>
      {place.viaAp && (
        <Badge variant="secondary">
          <WifiIcon aria-hidden />
          {m.host_via_ap()}
        </Badge>
      )}
    </div>
  );
}

/** Opens find a host on this MAC: its history, and a read of its switch now. */
export function FindHostLink({ mac }: { mac: string }) {
  return (
    <Link
      to="/tools/find-host"
      search={{ q: mac }}
      className={buttonVariants({ variant: "outline", className: "w-full sm:w-fit" })}
    >
      <ScanSearchIcon data-icon="inline-start" />
      {m.ipc_find_host()}
    </Link>
  );
}
