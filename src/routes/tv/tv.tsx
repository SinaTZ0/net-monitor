import { ORPCError } from "@orpc/client";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ClientOnly, createFileRoute, stripSearchParams } from "@tanstack/react-router";
import { WifiOffIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { z } from "zod";

import { Alert, AlertTitle } from "#/components/primitive/alert/alert";
import { BuildingMap } from "#/components/shared/building-map/building-map";
import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { PageMessage } from "#/components/shared/page-message/page-message";
import { BrandMark } from "#/components/shared/brand-mark/brand-mark";
import { LIVE_REFETCH_MS } from "#/lib/live-queries";
import { formatNumber } from "#/lib/locale";
import { DEVICE_STATES } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
// The wall screen (PLAN.md 3.7): every building's map, dark, full screen, no chrome, signed in by the read-only key in
// its link (`TV_TOKEN`) instead of an account. `?rotate=<seconds>` shows one building at a time, in turn.

const tvSearchDefaults = { rotate: 0 } as const;

const tvSearchSchema = z.object({
  token: z.string().max(200).optional().catch(undefined),
  rotate: z.number().int().min(0).max(3600).default(tvSearchDefaults.rotate).catch(tvSearchDefaults.rotate),
});

const tvViewQuery = (token: string) =>
  orpc.tv.view.queryOptions({ input: { token }, refetchInterval: LIVE_REFETCH_MS, staleTime: LIVE_REFETCH_MS / 2 });

export const Route = createFileRoute("/tv")({
  validateSearch: tvSearchSchema,
  search: { middlewares: [stripSearchParams(tvSearchDefaults)] },
  loaderDeps: ({ search: { token } }) => ({ token }),
  loader: async ({ context, deps: { token } }) => {
    if (!token) return { access: "missing" as const };
    try {
      await context.queryClient.ensureQueryData(tvViewQuery(token));
      return { access: "granted" as const };
    } catch (error) {
      if (error instanceof ORPCError && error.code === "UNAUTHORIZED") return { access: "denied" as const };
      throw error;
    }
  },
  head: (args) => pageMeta({ args, title: m.tv_title(), index: false }),
  component: TvPage,
});

/*===== TV Page =====*/
function TvPage() {
  const { access } = Route.useLoaderData();
  const { token, rotate } = Route.useSearch();

  return (
    // `dark` here, whatever the viewer's theme: a wall screen is dark (PLAN.md 3.7).
    <main className="dark fixed inset-0 flex flex-col bg-background text-foreground">
      {access === "granted" && token ? (
        <TvScreen token={token} rotate={rotate} />
      ) : (
        <PageMessage
          title={access === "missing" ? m.tv_missing_title() : m.tv_denied_title()}
          details={access === "missing" ? m.tv_missing_details() : m.tv_denied_details()}
        />
      )}
    </main>
  );
}

function TvScreen({ token, rotate }: { token: string; rotate: number }) {
  // Not the loader's snapshot: the query keeps polling, and the screen follows it. A failed poll keeps the last data.
  const { data, isError } = useSuspenseQuery(tvViewQuery(token));
  const count = data.buildings.length;

  /*------ Rotation ------*/
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (rotate === 0 || count < 2) return;
    const timer = setInterval(() => setShown((index) => (index + 1) % count), rotate * 1000);
    return () => clearInterval(timer);
  }, [rotate, count]);
  const buildings = rotate > 0 ? data.buildings.slice(shown % count, (shown % count) + 1) : data.buildings;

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
      <div className={`grid min-h-0 flex-1 gap-3 p-3 ${buildings.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {buildings.map((snapshot) => (
          <BuildingPanel key={snapshot.building.id} snapshot={snapshot} />
        ))}
      </div>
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
