import { createContext, use } from "react";

/*===== Map Actions =====*/
// What a click on the map does, and whether it is being arranged. A context rather than node data, so the nodes React
// Flow keeps between renders don't hold stale callbacks.

export type MapActions = {
  /** Admin edit mode: nodes drag and floors resize, and clicks open nothing. */
  editing: boolean;
  onOpenDevice: (deviceId: number) => void;
  onOpenBuilding: (buildingId: number) => void;
  /** Opens a link's traffic chart. Without it (the wall screen), a link's label is text, not a button. */
  onOpenLink?: (linkId: number) => void;
};

export const MapActionsContext = createContext<MapActions>({
  editing: false,
  onOpenDevice: () => {},
  onOpenBuilding: () => {},
});

export function useMapActions(): MapActions {
  return use(MapActionsContext);
}
