import { knownIcon } from "#/lib/network-constants";
import type { AreaKind, DeviceKind, DeviceSide, DeviceState, LinkKind } from "#/lib/network-constants";
import type { MapArea, MapDevice, MapLink } from "#/orpc/map/contract";

/*===== Mapper =====*/
// Stored rows keep coordinates as nullable columns and kinds as plain text (`src/lib/network-constants.ts`); the map
// gets a point or box that is either whole or null, and the kinds as their union types. The seed and the API only
// write allowed values, and the contract's output check catches one that slipped in.

type AreaRow = {
  id: number;
  name: string;
  kind: string;
  sort: number;
  x: number | null;
  y: number | null;
  width: number | null;
  height: number | null;
};

export function toMapArea(row: AreaRow): MapArea {
  const { x, y, width, height } = row;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind as AreaKind,
    sort: row.sort,
    box: x !== null && y !== null && width !== null && height !== null ? { x, y, width, height } : null,
  };
}

type DeviceRow = Omit<MapDevice, "kind" | "icon" | "side" | "position" | "state" | "activity"> & {
  kind: string;
  icon: string | null;
  side: string | null;
  x: number | null;
  y: number | null;
  state: string | null;
};

const NO_ACTIVITY: MapDevice["activity"] = { logins: 0, failedLogins: 0, changes: 0 };

export function toMapDevice({ x, y, ...row }: DeviceRow, activity = NO_ACTIVITY): MapDevice {
  return {
    ...row,
    activity,
    kind: row.kind as DeviceKind,
    icon: knownIcon(row.icon),
    side: row.side as DeviceSide | null,
    position: x !== null && y !== null ? { x, y } : null,
    // No status row yet: the collector hasn't pinged it.
    state: (row.state ?? "unknown") as DeviceState,
  };
}

export function toMapLink(row: Omit<MapLink, "kind"> & { kind: string }): MapLink {
  return { ...row, kind: row.kind as LinkKind };
}
