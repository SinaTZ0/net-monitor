import { useEffect, useRef, useState } from "react";

import { useMotionAllowed } from "#/routes/tv/hooks/use-motion-allowed";

/*===== Count Up =====*/

/**
 * `value`, counted up from zero when the screen opens and slid to each new value after, like an instrument's needle.
 * The server and the first paint show the value itself; with reduced motion it only ever jumps.
 */
export function useCountUp(value: number, durationMs = 1600): number {
  const motion = useMotionAllowed();
  const [shown, setShown] = useState(value);
  const current = useRef<number | null>(null);

  useEffect(() => {
    if (!motion) return;
    const from = current.current ?? 0;
    const start = performance.now();
    let frame = 0;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / durationMs);
      const next = from + (value - from) * (1 - (1 - progress) ** 3);
      current.current = next;
      setShown(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [motion, value, durationMs]);

  return motion ? shown : value;
}
