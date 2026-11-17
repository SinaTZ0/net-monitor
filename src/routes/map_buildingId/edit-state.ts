import { atom } from "jotai";

import type { MapLayout, Placement, Placements } from "#/components/shared/building-map/building-map";

/*===== Arrange Mode =====*/
// Shared between the page (the canvas and the devices panel) and its tools in the site's top bar (`MapTopBar`), which
// the site layout renders outside the page's tree. Jotai's store is one per render tree (`__root.tsx`), so the server
// never shares it.

const editingAtom = atom(false);

/**
 * Where arrange mode put devices since it started: dropped from the devices panel, moved to another floor, or taken off
 * the map. Saved with the layout, dropped on cancel.
 */
export const mapPlacementsAtom = atom<Placements>(new Map());

/** Places one device; the canvas draws it there at once. */
export const placeDeviceAtom = atom(null, (get, set, deviceId: number, placement: Placement) =>
  set(mapPlacementsAtom, new Map(get(mapPlacementsAtom)).set(deviceId, placement)),
);

/**
 * Whether the map is being arranged (admins only). The page turns it off when it leaves or changes building. Turning it
 * on or off forgets the placements of the last round: saved ones are in the snapshot by then, cancelled ones are gone.
 */
export const mapEditingAtom = atom(
  (get) => get(editingAtom),
  (_get, set, editing: boolean) => {
    set(editingAtom, editing);
    set(mapPlacementsAtom, new Map());
  },
);

/**
 * The arranged layout, written by the canvas after every move. Read with `store.get` when saving, not subscribed to,
 * so dragging doesn't re-render the top bar on every frame.
 */
export const mapLayoutAtom = atom<MapLayout | null>(null);

/*===== Floor Sheet =====*/
/**
 * The floor being added or edited, or null when the sheet is closed. An atom because the top bar's "Add floor" opens
 * it, and the page, which renders the sheet, is another tree.
 */
export const mapFloorSheetAtom = atom<{ kind: "add" } | { kind: "edit"; areaId: number } | null>(null);
