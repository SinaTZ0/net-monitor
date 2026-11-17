import { CrownIcon, GitForkIcon, TriangleAlertIcon } from "lucide-react";

import type { DeviceKind } from "#/lib/network-constants";
import type { SWITCH_KINDS } from "#/orpc/device/contract";
import type { NetworkTreeView } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";

/*===== Tree Place =====*/
// Where the network tree hangs an unfinished switch, as it is stored now: under which device and by which ports, a
// root as a core, or no route yet (with the unmonitored switch in the way, when CDP names one). The kind chosen in the
// "what it is" stage moves it once confirmed.

export type SwitchKind = (typeof SWITCH_KINDS)[number];

export type TreePlace =
  | { kind: "core" }
  | { kind: "after-confirm" }
  | { kind: "under"; name: string; ports: string }
  | { kind: "no-route"; unknown: { port: string; name: string } | null };

export function placeOf({
  tree,
  deviceId,
  storedKind,
  kind,
}: {
  tree: NetworkTreeView;
  deviceId: number;
  storedKind: DeviceKind;
  kind: SwitchKind;
}): TreePlace {
  if (kind === "core") return { kind: "core" };
  // Stored as a core, confirmed a switch: the tree places it once confirmed.
  if (storedKind === "core") return { kind: "after-confirm" };
  const node = tree.nodes.find((entry) => entry.id === deviceId);
  const parent = node && !node.noRoute ? tree.nodes.find((entry) => entry.id === node.treeParentId) : undefined;
  if (node && parent) {
    const ports = node.ports.map((pair) => [pair.local, pair.remote].filter(Boolean).join(" ↔ ")).join(", ");
    return { kind: "under", name: parent.name, ports };
  }
  const blocker = tree.blockers.find((entry) => entry.kind === "unknown_switch" && entry.device.id === deviceId);
  return {
    kind: "no-route",
    unknown: blocker?.kind === "unknown_switch" ? { port: blocker.localPort, name: blocker.name } : null,
  };
}

/** The place as a line of a batch's row: an icon, then where. */
export function TreePlaceLine({ place }: { place: TreePlace }) {
  switch (place.kind) {
    case "core":
      return (
        <span className="flex items-start gap-1.5 text-body-sm text-foreground">
          <CrownIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
          {m.add_tree_root()}
        </span>
      );
    case "after-confirm":
      return <span className="text-body-sm text-muted-foreground">{m.add_tree_after_confirm()}</span>;
    case "no-route":
      return (
        <span className="flex items-start gap-1.5 text-body-sm text-warning">
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{place.unknown ? m.add_tree_no_route_unknown(place.unknown) : m.add_tree_no_route()}</span>
        </span>
      );
    case "under":
      return (
        <span className="flex items-start gap-1.5 text-body-sm text-foreground">
          <GitForkIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
          <span className="flex min-w-0 flex-col">
            <span>
              {m.add_tree_under_short()} <bdi dir="ltr">{place.name}</bdi>
            </span>
            {place.ports && (
              <bdi dir="ltr" className="self-start text-caption text-muted-foreground">
                {place.ports}
              </bdi>
            )}
          </span>
        </span>
      );
  }
}
