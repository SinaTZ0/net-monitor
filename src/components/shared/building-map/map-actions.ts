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
  /** In edit mode, a floor's name opens its details (rename, level, delete). Without it the name is text. */
  onEditArea?: (areaId: number) => void;
  /**
   * In edit mode, an other device was linked by drawing from its handle to a switch or a hub (an other device with the
   * `network` icon). Without it, other devices have no handle.
   */
  onDrawLink?: (deviceId: number, toDeviceId: number) => void;
  /** Out of edit mode, a switch's box has the device menu (`DeviceMenu`): its ⋮ button and right-click. Admins only. */
  deviceMenu?: boolean;
  /** In edit mode, an area was resized: its new box, in canvas units. */
  onResizeArea?: (areaId: number, box: { x: number; y: number; width: number; height: number }) => void;
};

export const MapActionsContext = createContext<MapActions>({
  editing: false,
  onOpenDevice: () => {},
  onOpenBuilding: () => {},
});

export function useMapActions(): MapActions {
  return use(MapActionsContext);
}

/*===== Device Fit =====*/
// A device box reports the width it needs when its name or address doesn't fit, and the map is laid out again with it:
// the text's width is only known once drawn in the page's fonts. The box only ever grows, so this settles in one round.

/** Called with a device's id and the width its box needs to show its text whole. */
export type FitDevice = (deviceId: number, width: number) => void;

export const DeviceFitContext = createContext<FitDevice>(() => {});

export function useFitDevice(): FitDevice {
  return use(DeviceFitContext);
}
