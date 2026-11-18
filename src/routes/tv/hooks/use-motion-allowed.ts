import { useSyncExternalStore } from "react";

/*===== Motion Allowed =====*/

const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * Whether the screen may run its script-driven motion (the traffic points, the counting numbers): false on the server
 * and while hydrating, so the server and the browser draw the same thing, then true unless the viewer asked for
 * reduced motion. CSS motion follows `prefers-reduced-motion` by itself.
 */
export function useMotionAllowed(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !window.matchMedia(REDUCED).matches,
    () => false,
  );
}
