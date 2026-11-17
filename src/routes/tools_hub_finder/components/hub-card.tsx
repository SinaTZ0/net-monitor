import { CircleCheckIcon, LayersIcon, PhoneIcon, TagIcon, TriangleAlertIcon, WifiIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { formatDate, formatDuration } from "#/lib/locale";
import type { HubPort, HubSwitch } from "#/orpc/hub/contract";
import type { HubKind } from "#/orpc/hub/mac-table";
import { m } from "#/paraglide/messages";
import { HubNoteForm } from "#/routes/tools_hub_finder/components/hub-note-form";

/*===== Hub Card =====*/
// One port with more than one MAC, read on a phone in the corridor: which switch port and wall jack, what it most
// likely is and why, how many MACs it held at most and when, and the MACs themselves on request.

type Props = {
  entry: HubPort;
  switchRow: HubSwitch | undefined;
  /** The server's clock, for "how long ago". */
  now: Date;
  /** Admins may mark a port as expected. */
  canNote: boolean;
};

const KIND_LABEL: Record<HubKind, () => string> = {
  hub: m.hub_kind_hub,
  phone: m.hub_kind_phone,
  vms: m.hub_kind_vms,
  ap: m.hub_kind_ap,
};

const KIND_WHY: Record<HubKind, () => string> = {
  hub: m.hub_why_hub,
  phone: m.hub_why_phone,
  vms: m.hub_why_vms,
  ap: m.hub_why_ap,
};

const KIND_ICON: Record<HubKind, ReactNode> = {
  hub: <TriangleAlertIcon aria-hidden />,
  phone: <PhoneIcon aria-hidden />,
  vms: <LayersIcon aria-hidden />,
  ap: <WifiIcon aria-hidden />,
};

/** "Tue 14:20": the weekday and time tell an afternoon-only hub apart. */
const WHEN: Intl.DateTimeFormatOptions = { weekday: "short", hour: "2-digit", minute: "2-digit" };

export function HubCard({ entry, switchRow, now, canNote }: Props) {
  const [noting, setNoting] = useState(false);
  const ago = (at: Date) => m.hub_ago({ duration: formatDuration(now.getTime() - at.getTime()) });
  const here = new Set(entry.macs.map((mac) => mac.mac));
  const place = [switchRow?.buildingName, switchRow?.areaName].filter(Boolean).join(" · ");

  return (
    <article className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border">
      {/*===== Port =====*/}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-h4">
            <bdi dir="ltr">
              {switchRow?.name} · {entry.port}
            </bdi>
          </h3>
          {place && <p className="text-body-sm text-muted-foreground">{place}</p>}
        </div>
        {entry.note ? (
          <Badge variant="success">
            <CircleCheckIcon aria-hidden />
            {m.hub_kind_noted()}
          </Badge>
        ) : (
          <Badge variant={entry.kind === "hub" ? "warning" : "secondary"}>
            {KIND_ICON[entry.kind]}
            {KIND_LABEL[entry.kind]()}
          </Badge>
        )}
      </div>

      {entry.jack && (
        <p className="flex items-center gap-2 text-body">
          <TagIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span dir="auto">{m.jack_named({ label: entry.jack })}</span>
        </p>
      )}
      {entry.description && (
        <p className="text-body-sm text-muted-foreground" dir="auto">
          {entry.description}
        </p>
      )}
      <p className="text-body-sm">{KIND_WHY[entry.kind]()}</p>
      {entry.note && (
        <p className="text-body-sm" dir="auto">
          {m.hub_noted({ note: entry.note.text })}
        </p>
      )}

      {/*===== Facts =====*/}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
        <Fact label={m.hub_fact_peak()}>
          <span className="text-h4 tabular-nums">{m.hub_mac_count({ count: entry.peakMacs.length })}</span>
          <span className="block text-muted-foreground">{formatDate(entry.peakAt, WHEN)}</span>
        </Fact>
        <Fact label={m.hub_fact_now()}>
          <span className="text-h4 tabular-nums">{m.hub_mac_count({ count: entry.macs.length })}</span>
          <span className="block text-muted-foreground">{ago(entry.readAt)}</span>
        </Fact>
        <Fact label={m.hub_fact_first()}>{formatDate(entry.firstSeenAt, { dateStyle: "medium" })}</Fact>
        <Fact label={m.hub_fact_last()}>{ago(entry.lastSeenAt)}</Fact>
      </dl>

      {(entry.accessVlan !== null || entry.voiceVlan !== null) && (
        <div className="flex flex-wrap gap-2">
          {entry.accessVlan !== null && <Badge variant="outline">{m.hub_vlan({ vlan: entry.accessVlan })}</Badge>}
          {entry.voiceVlan !== null && <Badge variant="outline">{m.hub_voice_vlan({ vlan: entry.voiceVlan })}</Badge>}
        </div>
      )}

      {/*===== MACs =====*/}
      <details className="group rounded-lg bg-muted ring-1 ring-border">
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
          {m.hub_macs_title()}
        </summary>
        <ul className="flex flex-col gap-1 px-3 pb-3">
          {entry.peakMacs.map((mac) => (
            <li key={`${mac.vlan} ${mac.mac}`} className="flex flex-wrap items-baseline gap-x-3 text-body-sm">
              <bdi dir="ltr" className="font-mono">
                {mac.mac}
              </bdi>
              <span className="text-muted-foreground">{m.hub_vlan({ vlan: mac.vlan })}</span>
              {mac.virtual && <span className="text-muted-foreground">{m.hub_mac_virtual()}</span>}
              {here.has(mac.mac) && <span className="text-success">{m.hub_mac_here()}</span>}
            </li>
          ))}
        </ul>
      </details>

      {/*===== Note =====*/}
      {canNote &&
        (noting ? (
          <HubNoteForm
            deviceId={entry.deviceId}
            port={entry.port}
            note={entry.note?.text ?? ""}
            onDone={() => setNoting(false)}
          />
        ) : (
          <Button variant="outline" className="w-full sm:w-fit" onClick={() => setNoting(true)}>
            <CircleCheckIcon data-icon="inline-start" />
            {entry.note ? m.hub_note_edit() : m.hub_note_action()}
          </Button>
        ))}
    </article>
  );
}

/*===== Parts =====*/

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
