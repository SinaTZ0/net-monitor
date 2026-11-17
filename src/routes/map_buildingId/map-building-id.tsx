import { useSuspenseQuery } from "@tanstack/react-query";
import { ClientOnly, createFileRoute, notFound, stripSearchParams } from "@tanstack/react-router";
import { ReactFlowProvider } from "@xyflow/react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { LayersIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { BuildingMapCanvas } from "#/components/shared/building-map/building-map";
import { DeviceEditSheet } from "#/components/shared/device-edit-sheet/device-edit-sheet";
import { AddDeviceSheet } from "#/components/shared/device-form/device-form";
import { NotFoundPage } from "#/components/shared/not-found-page/not-found-page";
import { collectorStatusQuery, mapSnapshotQuery } from "#/lib/live-queries";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import { m } from "#/paraglide/messages";
import { DeviceSheet } from "#/routes/map_buildingId/components/device-sheet";
import { DevicesPanel } from "#/routes/map_buildingId/components/devices-panel";
import { FloorSheet } from "#/routes/map_buildingId/components/floor-sheet";
import { LinkSheet } from "#/routes/map_buildingId/components/link-sheet";
import { MapLegend } from "#/routes/map_buildingId/components/map-legend";
import { MapTopBar } from "#/routes/map_buildingId/components/map-top-bar";
import {
  mapEditingAtom,
  mapFloorSheetAtom,
  mapLayoutAtom,
  mapPlacementsAtom,
  placeDeviceAtom,
} from "#/routes/map_buildingId/edit-state";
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
  // The title, filters and building switcher sit in the site's top bar.
  staticData: { topBar: MapTopBar },
  component: BuildingMapPage,
  notFoundComponent: NotFoundPage,
});

/*===== Building Map Page =====*/

/**
 * The building's canvas and legend, as tall as the window below the top bar, and in arrange mode the devices panel
 * beside the canvas. The page's title and tools are in that bar (`MapTopBar`); the two share arrange mode through
 * `edit-state.ts`.
 */
function BuildingMapPage() {
  const buildingId = parseBuildingId(Route.useParams().buildingId)!;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const { data: snapshot } = useSuspenseQuery(mapSnapshotQuery(buildingId));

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

  /*------ Arrange Mode ------*/
  const [editing, setEditing] = useAtom(mapEditingAtom);
  const setLayout = useSetAtom(mapLayoutAtom);
  const placements = useAtomValue(mapPlacementsAtom);
  const placeDevice = useSetAtom(placeDeviceAtom);
  const [adding, setAdding] = useState(false);
  // The device sheet steps aside while its edit sheet is open, and comes back when that closes.
  const [editingDeviceId, setEditingDeviceId] = useState<number>();
  const [floorSheet, setFloorSheet] = useAtom(mapFloorSheetAtom);
  const editArea = useCallback((areaId: number) => setFloorSheet({ kind: "edit", areaId }), [setFloorSheet]);
  const { viewer } = Route.useRouteContext();
  // A new building's map: nothing to draw until it has a floor or a device.
  const empty = snapshot.areas.length === 0 && !snapshot.devices.some((device) => device.buildingId === buildingId);
  // Arranging is for the building on screen: another building, or another page, starts out of it.
  useEffect(() => {
    setEditing(false);
    setLayout(null);
    setFloorSheet(null);
    return () => {
      setEditing(false);
      setFloorSheet(null);
    };
    // `buildingId` isn't read, it is the trigger: each building starts out of arrange mode.
    // eslint-disable-next-line react/exhaustive-effect-dependencies
  }, [buildingId, setEditing, setLayout, setFloorSheet]);

  return (
    // As tall as the window below the top bar: the panel, and in it the canvas, take whatever height is left. One
    // React Flow store for the canvas and the devices panel, which brings a device into view.
    <ReactFlowProvider>
      <div className="flex min-h-map-page flex-col p-4 sm:px-6">
        <section
          aria-labelledby="map-title"
          className="flex flex-1 flex-col overflow-hidden rounded-xl bg-card shadow-sm ring-1 ring-border"
        >
          <div className="flex min-h-map-canvas-min flex-1 border-b">
            {/*------ Canvas ------*/}
            {/* The map is laid absolutely inside: a flex item's stretched height is no size React Flow can measure. */}
            <div className="relative flex-1 overflow-hidden bg-muted">
              <div className="absolute inset-0">
                <ClientOnly
                  fallback={
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      <Spinner aria-label={m.common_loading()} />
                    </div>
                  }
                >
                  <BuildingMapCanvas
                    snapshot={snapshot}
                    filters={{ aps: search.aps, problems: search.problems }}
                    editing={editing}
                    onOpenDevice={openDevice}
                    onOpenBuilding={openBuilding}
                    onOpenLink={openLink}
                    onEditArea={editArea}
                    onLayoutChange={setLayout}
                    placements={placements}
                    onPlace={placeDevice}
                  />
                </ClientOnly>
              </div>

              {/*------ Empty Building ------*/}
              {empty && !editing && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-h4">{m.map_empty()}</p>
                  {viewer.role === "admin" && (
                    <>
                      <p className="max-w-sm text-body-sm text-muted-foreground">{m.map_empty_admin()}</p>
                      <Button onClick={() => setFloorSheet({ kind: "add" })}>
                        <LayersIcon data-icon="inline-start" />
                        {m.floor_add()}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/*------ Devices ------*/}
            {editing && (
              <DevicesPanel
                snapshot={snapshot}
                placements={placements}
                onPlace={placeDevice}
                onAdd={() => setAdding(true)}
              />
            )}
          </div>

          {/*------ Legend ------*/}
          <div className="px-4 py-3">
            <MapLegend />
          </div>
        </section>
      </div>

      <DeviceSheet
        snapshot={snapshot}
        deviceId={editing || editingDeviceId !== undefined ? undefined : search.device}
        onClose={() => navigate({ search: (prev) => ({ ...prev, device: undefined }) })}
        onEdit={viewer.role === "admin" ? setEditingDeviceId : undefined}
      />
      <DeviceEditSheet deviceId={editingDeviceId} onClose={() => setEditingDeviceId(undefined)} />
      <LinkSheet
        snapshot={snapshot}
        linkId={editing ? undefined : search.link}
        range={search.range}
        onRangeChange={(range) => navigate({ search: (prev) => ({ ...prev, range }), replace: true })}
        onClose={() => navigate({ search: (prev) => ({ ...prev, link: undefined, range: undefined }) })}
      />
      <FloorSheet snapshot={snapshot} state={floorSheet} onClose={() => setFloorSheet(null)} />
      <AddDeviceSheet open={adding} onOpenChange={setAdding} initial={{ buildingId: String(buildingId) }} />
    </ReactFlowProvider>
  );
}
