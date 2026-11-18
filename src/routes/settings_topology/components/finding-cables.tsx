import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { cn } from "#/lib/utils";
import type { TopologyFinding } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";

/*===== Finding Cables =====*/
// A difference drawn as two cables, one under the other: what the switches' CDP sees, and what the map has. The names
// and ports are English and the sentence around them Persian, which read as one line breaks apart in either direction;
// side by side as two ends of a cable, the one port that differs is marked and the eye finds it at once.

type End = {
  name: string;
  /** A device in the database: its name links to its page. */
  deviceId?: number;
  port?: string | null;
  /** The port this difference is about: as CDP sees it (`now`), or as the map has it (`was`). */
  marked?: "now" | "was";
  /** A line under the name (an unknown neighbour's address and model). */
  detail?: string;
  /** Not in the database: a dashed outline. */
  stranger?: boolean;
};

const MARK_CLASSES = {
  now: "bg-success-surface font-semibold text-success ring-1 ring-success/40",
  was: "bg-warning-surface font-semibold text-warning ring-1 ring-warning/40",
};

/*------ One End ------*/
function CableEnd({ end }: { end: End }) {
  const name = (
    <bdi className="truncate font-mono text-body-sm font-medium" dir="ltr">
      {end.name}
    </bdi>
  );
  return (
    <span
      className={cn(
        "flex max-w-full min-w-0 flex-col gap-0.5 rounded-md border bg-background px-2.5 py-1.5",
        end.stranger && "border-dashed",
      )}
    >
      {/* Name, then port, as the switch writes it: left to right in either language. */}
      <span dir="ltr" className="flex min-w-0 items-center gap-2">
        {end.deviceId === undefined ? (
          name
        ) : (
          <Link
            to="/devices/$deviceId"
            params={{ deviceId: String(end.deviceId) }}
            className="flex min-w-0 rounded-xs hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
          >
            {name}
          </Link>
        )}
        {end.port && (
          <span
            dir="ltr"
            className={cn(
              "shrink-0 rounded-sm px-1.5 font-mono text-caption",
              end.marked ? MARK_CLASSES[end.marked] : "bg-muted",
            )}
          >
            {end.port}
            {/* The mark is colour and a ring: a screen reader is told in words which port this difference is about. */}
            {end.marked && <span className="sr-only"> {m.topology_port_differs()}</span>}
          </span>
        )}
      </span>
      {end.detail && (
        <span dir="ltr" className="truncate font-mono text-caption text-muted-foreground">
          {end.detail}
        </span>
      )}
    </span>
  );
}

/*------ One Cable ------*/
type Wire = "cdp" | "map";

const WIRE_CLASSES: Record<Wire, string> = {
  cdp: "bg-primary",
  // A border, not a background: only a border can be dashed.
  map: "border-foreground/40 max-sm:border-s-2 max-sm:border-dashed sm:border-t-2 sm:border-dashed",
};

/** Two ends and the wire between them: across on a desktop, down on a phone, where two long names don't fit a row. */
function Cable({ a, b, wire }: { a: End; b: End; wire: Wire }) {
  return (
    <div className="flex min-w-0 flex-col items-start sm:flex-row sm:items-center">
      <CableEnd end={a} />
      <span
        aria-hidden
        className="relative flex items-center justify-center max-sm:ms-4 max-sm:h-4 sm:min-w-10 sm:flex-1"
      >
        <span
          className={cn("max-sm:h-full sm:h-0.5 sm:w-full", wire === "cdp" && "max-sm:w-0.5", WIRE_CLASSES[wire])}
        />
      </span>
      <CableEnd end={b} />
    </div>
  );
}

/** Where a cable would be, when that side has none. */
function NoCable({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-dashed px-3 py-2 text-body-sm text-muted-foreground">{children}</p>;
}

/** Several cables, one under the other: a port-channel's members. */
function Cables({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2">{children}</div>;
}

/*------ The Two Rows ------*/
function rows(finding: TopologyFinding): { cdp: ReactNode; map: ReactNode } {
  const device: End = { name: finding.device.name, deviceId: finding.device.id, port: finding.localPort };
  const peer: End | null = finding.peer && {
    name: finding.peer.name,
    deviceId: finding.peer.id,
    port: finding.neighbor?.port,
  };
  switch (finding.kind) {
    case "port": {
      // The map has the link, with one end on another port: `change.device` is that end. The other end agrees.
      const change = finding.change?.kind === "move_port" ? finding.change : null;
      const ownerIsDevice = change?.device.id === finding.device.id;
      const theirs = peer ?? { name: "?" };
      return {
        cdp: (
          <Cable
            wire="cdp"
            a={change && ownerIsDevice ? { ...device, marked: "now" } : device}
            b={change && !ownerIsDevice ? { ...theirs, marked: "now" } : theirs}
          />
        ),
        map: (
          <Cable
            wire="map"
            a={ownerIsDevice ? { ...device, port: change?.from ?? "?", marked: "was" } : device}
            b={!ownerIsDevice && change ? { ...theirs, port: change.from ?? "?", marked: "was" } : theirs}
          />
        ),
      };
    }
    case "missing_link":
      return {
        cdp: <Cable wire="cdp" a={device} b={peer ?? { name: "?" }} />,
        map: <NoCable>{m.topology_map_no_link()}</NoCable>,
      };
    case "unknown": {
      const neighbor = finding.neighbor;
      return {
        cdp: (
          <Cable
            wire="cdp"
            a={device}
            b={{
              name: neighbor?.name ?? "?",
              port: neighbor?.port,
              stranger: true,
              detail: [neighbor?.ip, neighbor?.platform?.replace(/^cisco\s+/i, "")].filter(Boolean).join(" · "),
            }}
          />
        ),
        map: <NoCable>{m.topology_map_unknown()}</NoCable>,
      };
    }
    case "silent": {
      // The map's link, with no CDP on either end to say which ports it uses.
      return {
        cdp: <NoCable>{m.topology_cdp_silent()}</NoCable>,
        map: <Cable wire="map" a={{ ...device, port: null }} b={{ ...(peer ?? { name: "?" }), port: null }} />,
      };
    }
    case "bundle": {
      // CDP's cables, each end under its port-channel's name when SNMP gives one; over the links the map has now.
      const change = finding.change?.kind === "make_bundle" ? finding.change : null;
      const theirs = { name: finding.peer?.name ?? "?", deviceId: finding.peer?.id };
      const mine = { name: finding.device.name, deviceId: finding.device.id };
      const links = finding.bundle?.links ?? [];
      return {
        cdp: (
          <Cables>
            {finding.bundle?.cables.map((cable) => (
              <Cable
                key={`${cable.local}|${cable.remote}`}
                wire="cdp"
                a={{ ...mine, port: cable.local, marked: "now", detail: change?.aPort }}
                b={{ ...theirs, port: cable.remote, marked: "now", detail: change?.bPort }}
              />
            ))}
            {!change && <p className="text-caption text-muted-foreground">{m.topology_bundle_no_channel()}</p>}
          </Cables>
        ),
        map:
          links.length === 0 ? (
            <NoCable>{m.topology_map_no_link()}</NoCable>
          ) : (
            <Cables>
              {links.map((link) => (
                <Cable
                  key={`${link.local}|${link.remote}`}
                  wire="map"
                  a={{ ...mine, port: link.local, marked: "was" }}
                  b={{ ...theirs, port: link.remote, marked: "was" }}
                />
              ))}
            </Cables>
          ),
      };
    }
  }
}

/** What CDP sees over what the map has, each under its own label. */
export function FindingCables({ finding }: { finding: TopologyFinding }) {
  const { cdp, map } = rows(finding);
  return (
    <dl className="flex flex-col gap-3">
      {(
        [
          [m.topology_row_cdp, cdp],
          [m.topology_row_map, map],
        ] as const
      ).map(([label, row]) => (
        <div key={label()} className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          <dt className="shrink-0 text-caption font-medium text-muted-foreground sm:w-24">{label()}</dt>
          <dd className="min-w-0 flex-1">{row}</dd>
        </div>
      ))}
    </dl>
  );
}
