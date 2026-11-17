import { useEffect } from "react";

/*===== Wake Lock =====*/

/**
 * Keeps the screen on while `active` (Screen Wake Lock API), so a phone held in one hand doesn't lock in the middle of
 * a hunt. The browser drops the lock whenever the page is hidden, so it is asked for again each time the page comes
 * back. Browsers without the API, or that refuse (low battery), simply let the screen sleep.
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;

    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (stopped) await next.release();
        else lock = next;
      } catch {
        // Refused (battery saver, no user gesture yet): the screen may sleep, nothing else changes.
      }
    };

    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [active]);
}
