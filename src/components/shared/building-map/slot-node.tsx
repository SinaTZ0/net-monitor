/*===== Slot Node =====*/
/**
 * Where the device being dragged in arrange mode will land: a dashed box in the gap its floor's column opened for it.
 * Only drawn while dragging; it holds nothing to press.
 */
export function SlotNode() {
  return <div aria-hidden className="size-full rounded-md border-2 border-dashed border-ring bg-ring/10" />;
}
