import { ORPCError } from "@orpc/client";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ClientOnly, createFileRoute, redirect, stripSearchParams, useNavigate } from "@tanstack/react-router";
import { WifiOffIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { Alert, AlertTitle } from "#/components/primitive/alert/alert";
import { BuildingMap } from "#/components/shared/building-map/building-map";
import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { StatusWall } from "#/components/shared/status-wall/status-wall";
import { buildWall, isBroken } from "#/components/shared/status-wall/status-wall-model";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import { LIVE_REFETCH_MS } from "#/lib/live-queries";
import { formatNumber } from "#/lib/locale";
import { DEVICE_STATES } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { CommandCenter } from "#/routes/tv/components/command-center";

/*===== Route =====*/
// The wall screen (PLAN.md 3.7): every building, dark, full screen, no chrome. Outside the site's layout, for the
// screen's own look, but behind the same sign-in as every page: a signed-out screen is sent to sign in and back. It
// opens on the command center (`live`): the whole network as one living
// drawing, with its health, traffic, problems and latest events around it. `?view=compact` shows the map's compact
// view instead, every device a cell and problems first; `?view=map` the diagrams. With either of those,
// `?rotate=<seconds>` shows one building at a time, in turn.

const TV_VIEWS = ["live", "compact", "map"] as const;
type TvViewName = (typeof TV_VIEWS)[number];

const tvSearchDefaults = { view: "live", rotate: 0 } as const;

const tvSearchSchema = z.object({
  view: z.enum(TV_VIEWS).default(tvSearchDefaults.view).catch(tvSearchDefaults.view),
  rotate: z.number().int().min(0).max(3600).default(tvSearchDefaults.rotate).catch(tvSearchDefaults.rotate),
});

const tvViewQuery = () =>
  orpc.tv.view.queryOptions({ refetchInterval: LIVE_REFETCH_MS, staleTime: LIVE_REFETCH_MS / 2 });

export const Route = createFileRoute("/tv")({
  validateSearch: tvSearchSchema,
  search: { middlewares: [stripSearchParams(tvSearchDefaults)] },
  // The app layout's guard, as `/tv` sits outside it. It only shapes navigation: `tv.view` checks the session again.
  beforeLoad: async ({ context, location }) => {
    const viewer = await context.queryClient.ensureQueryData(orpc.session.viewer.queryOptions());
    if (!viewer) throw redirect({ to: "/auth", search: { redirectTo: location.href } });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(tvViewQuery()),
  head: (args) => pageMeta({ args, title: m.tv_title(), index: false }),
  component: TvPage,
});

/*===== TV Page =====*/
function TvPage() {
  const { view, rotate } = Route.useSearch();

  return (
    // `dark` here, whatever the viewer's theme: a wall screen is dark (PLAN.md 3.7).
    <main className="dark fixed inset-0 flex flex-col bg-background text-foreground">
      <TvScreen view={view} rotate={rotate} />
    </main>
  );
}

function TvScreen({ view, rotate }: { view: TvViewName; rotate: number }) {
  // Not the loader's snapshot: the query keeps polling, and the screen follows it. A failed poll keeps the last data.
  const { data, dataUpdatedAt, isError, error } = useSuspenseQuery(tvViewQuery());
  const count = data.buildings.length;

  /*------ Signed Out ------*/
  // The session ended while the screen ran (it expired, or the account was blocked): sign in again and come back,
  // rather than show old data under an "offline" notice forever.
  const navigate = useNavigate();
  const signedOut = error instanceof ORPCError && error.code === "UNAUTHORIZED";
  useEffect(() => {
    if (signedOut) void navigate({ to: "/auth", search: { redirectTo: window.location.href } });
  }, [signedOut, navigate]);

  /*------ Rotation ------*/
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (rotate === 0 || count < 2 || view === "live") return;
    const timer = setInterval(() => setShown((index) => (index + 1) % count), rotate * 1000);
    return () => clearInterval(timer);
  }, [rotate, count, view]);
  const buildings = rotate > 0 ? data.buildings.slice(shown % count, (shown % count) + 1) : data.buildings;

  /*------ Alarm ------*/
  // Every building counts, not only the one rotated in, and so does data the screen can't trust: a silent collector or
  // a server it can't reach would otherwise show a calm screen over a fault.
  const alarm = isBroken(buildWall(data.buildings)) || isError || data.collector.stale;

  if (view === "live") return <CommandCenter data={data} now={dataUpdatedAt} offline={isError} alarm={alarm} />;

  return (
    <>
      <header className="flex items-center justify-between gap-4 border-b bg-card px-6 py-2">
        <h1 className="flex items-center gap-2.5 text-h3">
          <BrandMark />
          {m.site_name()}
        </h1>
        <LastUpdated status={data.collector} />
      </header>
      {(isError || data.collector.stale) && (
        <div className="flex flex-col gap-2 px-6 pt-3">
          {isError && (
            <Alert variant="warning">
              <WifiOffIcon />
              <AlertTitle>{m.tv_offline()}</AlertTitle>
            </Alert>
          )}
          <StaleBanner status={data.collector} />
        </div>
      )}
      {alarm && <div aria-hidden className="pointer-events-none fixed inset-0 z-50 alarm-blink" />}
      {view === "compact" ? (
        <div className="flex min-h-0 flex-1 flex-col px-6 py-3">
          <StatusWall snapshots={buildings} now={dataUpdatedAt} size="wall" />
        </div>
      ) : (
        <div className={`grid min-h-0 flex-1 gap-3 p-3 ${buildings.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {buildings.map((snapshot) => (
            <BuildingPanel key={snapshot.building.id} snapshot={snapshot} />
          ))}
        </div>
      )}
    </>
  );
}

/*===== Building Panel =====*/
function BuildingPanel({ snapshot }: { snapshot: MapSnapshot }) {
  const own = snapshot.devices.filter((device) => device.buildingId === snapshot.building.id);
  const counts = DEVICE_STATES.map((state) => ({
    state,
    count: own.filter((device) => device.state === state).length,
  })).filter((entry) => entry.count > 0);

  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
      <div className="flex items-center justify-between gap-4 border-b px-4 py-2">
        <h2 className="text-h4">{snapshot.building.name}</h2>
        <ul className="flex items-center gap-1.5" aria-label={m.map_summary()}>
          {counts.map(({ state, count }) => (
            <li
              key={state}
              className="flex h-7 items-center gap-1.5 rounded-full bg-muted ps-2 pe-2.5 text-body-sm ring-1 ring-border"
            >
              <DeviceStateIcon state={state} />
              <span className="tabular-nums">{formatNumber(count)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="min-h-0 flex-1">
        <ClientOnly>
          <BuildingMap
            snapshot={snapshot}
            filters={{ aps: true, problems: false }}
            editing={false}
            onOpenDevice={() => {}}
            onOpenBuilding={() => {}}
            kiosk
          />
        </ClientOnly>
      </div>
    </section>
  );
}
