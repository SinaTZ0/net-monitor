import { WifiOffIcon } from "lucide-react";

import { Alert, AlertTitle } from "#/components/primitive/alert/alert";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";
import type { TvView } from "#/orpc/tv/contract";
import { m } from "#/paraglide/messages";
import { BusiestLinks } from "#/routes/tv/components/busiest-links";
import { Constellation } from "#/routes/tv/components/constellation";
import { EventFeed } from "#/routes/tv/components/event-feed";
import { HealthPanel } from "#/routes/tv/components/health-panel";
import { ProblemsPanel } from "#/routes/tv/components/problems-panel";
import { ThroughputPanel } from "#/routes/tv/components/throughput-panel";
import { TvClock } from "#/routes/tv/components/tv-clock";

/*===== Command Center =====*/
// The wall screen's default view, made to be the first thing a visitor sees: the whole network alive in the middle,
// its health and traffic on the reading start, what is wrong and what just happened on the other side, the time on
// top. Everything a person on duty needs from across the room is still here: a problem lights up on the map with its
// name, gets a card of its own, and turns the screen's edges red.

type Props = {
  data: TvView;
  /** When the data was read: durations count from it. */
  now: number;
  /** The last poll failed: the screen shows the data it had. */
  offline: boolean;
  alarm: boolean;
};

export function CommandCenter({ data, now, offline, alarm }: Props) {
  return (
    <>
      {/*===== Top Bar =====*/}
      <header className="flex items-center justify-between gap-6 px-6 pt-4">
        <div className="flex items-center gap-4">
          <BrandMark size="lg" />
          <div className="flex flex-col">
            <h1 className="text-h2 leading-tight">{m.site_name()}</h1>
            <LastUpdated status={data.collector} />
          </div>
          <span className="flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 text-body-sm font-semibold text-primary ring-1 ring-primary/30">
            <span aria-hidden className="size-2 tv-live-dot rounded-full bg-primary" />
            {m.tv_live()}
          </span>
        </div>
        <TvClock />
      </header>

      {(offline || data.collector.stale) && (
        <div className="flex flex-col gap-2 px-6 pt-3">
          {offline && (
            <Alert variant="warning">
              <WifiOffIcon />
              <AlertTitle>{m.tv_offline()}</AlertTitle>
            </Alert>
          )}
          <StaleBanner status={data.collector} />
        </div>
      )}

      {/*===== Panels =====*/}
      <div className="grid min-h-0 flex-1 grid-cols-tv gap-4 p-4">
        <div className="flex min-h-0 flex-col gap-4">
          <HealthPanel snapshots={data.buildings} />
          <ThroughputPanel snapshots={data.buildings} throughput={data.throughput} now={now} />
        </div>

        <div className="tv-stage relative grid min-h-0 place-items-center">
          <Constellation snapshots={data.buildings} now={now} />
        </div>

        <div className="flex min-h-0 flex-col gap-4">
          <ProblemsPanel snapshots={data.buildings} now={now} lastOutageAt={data.lastOutageAt} />
          <BusiestLinks snapshots={data.buildings} />
          <EventFeed events={data.events} />
        </div>
      </div>

      {alarm && <div aria-hidden className="pointer-events-none fixed inset-0 z-50 tv-alarm" />}
    </>
  );
}
