import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { ClientOnly, createFileRoute, Link, notFound, stripSearchParams } from "@tanstack/react-router";
import { ArrowRightIcon, EyeOffIcon, LayoutDashboardIcon, MoveIcon, WifiIcon } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { BuildingMap } from "#/components/shared/building-map/building-map";
import type { MapLayout } from "#/components/shared/building-map/building-map";
import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { NotFoundPage } from "#/components/shared/not-found-page/not-found-page";
import { describeApiFailure } from "#/lib/api-error";
import { collectorStatusQuery, mapSnapshotQuery } from "#/lib/live-queries";
import { formatNumber } from "#/lib/locale";
import { DEVICE_STATES } from "#/lib/network-constants";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { DeviceSheet } from "#/routes/map_buildingId/components/device-sheet";
import { LinkSheet } from "#/routes/map_buildingId/components/link-sheet";
import { MapLegend } from "#/routes/map_buildingId/components/map-legend";
import { linkSeriesQuery } from "#/routes/map_buildingId/queries";
import { mapSearchDefaults, mapSearchSchema } from "#/routes/map_buildingId/search-params";

/*===== Route =====*/

/** The building id in the path, or null for anything that isn't one. */
function parseBuildingId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const Route = createFileRoute("/_site-layout/_app-layout/map/$buildingId")({
  validateSearch: mapSearchSchema,
  search: { middlewares: [stripSearchParams(mapSearchDefaults)] },
  loaderDeps: ({ search }) => ({ link: search.link, range: search.range }),
  loader: async ({ context, params, deps }) => {
    const buildingId = parseBuildingId(params.buildingId);
    if (buildingId === null) throw notFound();
    const [snapshot] = await Promise.all([
      orNotFound(context.queryClient.ensureQueryData(mapSnapshotQuery(buildingId))),
      context.queryClient.ensureQueryData(collectorStatusQuery()),
      // An open chart in the address: its data is in the first render too. A link that's gone just shows no sheet.
      deps.link !== undefined &&
        context.queryClient.ensureQueryData(linkSeriesQuery({ linkId: deps.link, range: deps.range })).catch(() => {}),
    ]);
    return { buildingName: snapshot.building.name };
  },
  head: (args) =>
    pageMeta({
      args,
      title: args.loaderData?.buildingName,
      description: m.map_page_description(),
      index: false,
    }),
  component: BuildingMapPage,
  notFoundComponent: NotFoundPage,
});

/*===== Building Map Page =====*/
function BuildingMapPage() {
  const buildingId = parseBuildingId(Route.useParams().buildingId)!;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { viewer } = Route.useRouteContext();
  const isAdmin = viewer.role === "admin";
  const queryClient = useQueryClient();

  const { data: snapshot } = useSuspenseQuery(mapSnapshotQuery(buildingId));
  const { data: status } = useSuspenseQuery(collectorStatusQuery());

  /*------ Map Actions ------*/
  const openDevice = useCallback(
    (deviceId: number) => navigate({ search: (prev) => ({ ...prev, device: deviceId, link: undefined }) }),
    [navigate],
  );
  const openLink = useCallback(
    (linkId: number) => navigate({ search: (prev) => ({ ...prev, link: linkId, device: undefined }) }),
    [navigate],
  );
  const openBuilding = useCallback(
    (id: number) => navigate({ to: "/map/$buildingId", params: { buildingId: String(id) }, search: {} }),
    [navigate],
  );
  const setFilter = (filter: "aps" | "problems", value: boolean) =>
    navigate({ search: (prev) => ({ ...prev, [filter]: value }), replace: true });

  /*------ Edit Mode ------*/
  const [editing, setEditing] = useState(false);
  const layout = useRef<MapLayout | null>(null);
  const onLayoutChange = useCallback((next: MapLayout) => {
    layout.current = next;
  }, []);
  const save = useMutation(
    orpc.map.savePositions.mutationOptions({
      onSuccess: async () => {
        // Wait for the saved positions before leaving edit mode, so the map doesn't jump back to the old ones.
        await queryClient.invalidateQueries({ queryKey: orpc.map.key() });
        setEditing(false);
        toast.add({ title: m.map_saved(), type: "success" });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.map_save_failed() }).message ?? m.map_save_failed(),
          type: "error",
        }),
    }),
  );

  /*------ Summary ------*/
  const own = snapshot.devices.filter((device) => device.buildingId === buildingId);
  const counts = DEVICE_STATES.map((state) => ({
    state,
    count: own.filter((device) => device.state === state).length,
  })).filter((entry) => entry.count > 0);

  return (
    <div className="flex flex-col gap-4 px-4 py-6 sm:px-6">
      {/*===== Header =====*/}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex flex-col gap-1">
          <Link
            to="/"
            className="inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            <ArrowRightIcon className="size-4 ltr:rotate-180" />
            {m.map_back_to_campus()}
          </Link>
          <h1 className="text-h2">{snapshot.building.name}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <ul className="flex flex-wrap items-center gap-3" aria-label={m.map_summary()}>
              {counts.map(({ state, count }) => (
                <li key={state} className="flex items-center gap-1 text-body-sm">
                  <DeviceStateIcon state={state} />
                  <span className="tabular-nums">{formatNumber(count)}</span>
                </li>
              ))}
            </ul>
            <LastUpdated status={status} />
          </div>
        </div>

        {/*------ Tools ------*/}
        <div className="flex flex-wrap items-center gap-2">
          {editing ? (
            <>
              <p className="text-body-sm text-muted-foreground">{m.map_edit_hint()}</p>
              <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => setEditing(false)}>
                {m.map_edit_cancel()}
              </Button>
              <Button
                size="sm"
                disabled={save.isPending}
                onClick={() => layout.current && save.mutate({ buildingId, ...layout.current })}
              >
                {save.isPending && <Spinner data-icon="inline-start" />}
                {m.map_edit_save()}
              </Button>
            </>
          ) : (
            <>
              <Button
                variant={search.aps ? "secondary" : "outline"}
                size="sm"
                aria-pressed={search.aps}
                onClick={() => setFilter("aps", !search.aps)}
              >
                <WifiIcon data-icon="inline-start" />
                {m.map_filter_aps()}
              </Button>
              <Button
                variant={search.problems ? "secondary" : "outline"}
                size="sm"
                aria-pressed={search.problems}
                onClick={() => setFilter("problems", !search.problems)}
              >
                <EyeOffIcon data-icon="inline-start" />
                {m.map_filter_problems()}
              </Button>
              {isAdmin && (
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <MoveIcon data-icon="inline-start" />
                  {m.map_edit_start()}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/*===== Buildings =====*/}
      {snapshot.buildings.length > 1 && (
        <nav aria-label={m.map_buildings_nav()} className="flex flex-wrap gap-2">
          {snapshot.buildings.map((building) => (
            <Link
              key={building.id}
              to="/map/$buildingId"
              params={{ buildingId: String(building.id) }}
              className="inline-flex h-10 items-center gap-2 rounded-sm border px-4 text-button text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:text-foreground"
            >
              <LayoutDashboardIcon className="size-4" />
              {building.name}
            </Link>
          ))}
        </nav>
      )}

      <StaleBanner status={status} />

      {/*===== Map =====*/}
      <div className="h-map-canvas min-h-map-canvas-min overflow-hidden rounded-md border bg-background">
        <ClientOnly
          fallback={
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <Spinner aria-label={m.common_loading()} />
            </div>
          }
        >
          <BuildingMap
            snapshot={snapshot}
            filters={{ aps: search.aps, problems: search.problems }}
            editing={editing}
            onOpenDevice={openDevice}
            onOpenBuilding={openBuilding}
            onOpenLink={openLink}
            onLayoutChange={onLayoutChange}
          />
        </ClientOnly>
      </div>
      <MapLegend />

      <DeviceSheet
        snapshot={snapshot}
        deviceId={editing ? undefined : search.device}
        onClose={() => navigate({ search: (prev) => ({ ...prev, device: undefined }) })}
      />
      <LinkSheet
        snapshot={snapshot}
        linkId={editing ? undefined : search.link}
        range={search.range}
        onRangeChange={(range) => navigate({ search: (prev) => ({ ...prev, range }), replace: true })}
        onClose={() => navigate({ search: (prev) => ({ ...prev, link: undefined, range: undefined }) })}
      />
    </div>
  );
}
