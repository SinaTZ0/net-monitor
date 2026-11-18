import { useSyncExternalStore } from "react";

import { formatDate } from "#/lib/locale";

/*===== TV Clock =====*/

function subscribe(onTick: () => void) {
  const timer = setInterval(onTick, 1000);
  return () => clearInterval(timer);
}

/** The current second: the same number all through a second, so React redraws the clock once a second. */
const second = () => Math.floor(Date.now() / 1000) * 1000;

/**
 * The time to the second and today's date, as every control room shows them. Drawn only in the browser: the server's
 * second would never match the browser's, and the screen ticks on its own clock after that.
 */
export function TvClock() {
  const now = useSyncExternalStore(subscribe, second, () => null);

  return (
    <div className="flex flex-col items-end">
      <time className="text-h1 leading-none tabular-nums" dateTime={now ? new Date(now).toISOString() : undefined}>
        {now ? formatDate(now, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }) : " "}
      </time>
      <span className="text-body-sm text-muted-foreground">
        {now ? formatDate(now, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : " "}
      </span>
    </div>
  );
}
