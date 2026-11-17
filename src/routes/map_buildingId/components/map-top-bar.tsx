import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import {
  EyeOffIcon,
  LayersIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LightbulbIcon,
  MoveIcon,
  NetworkIcon,
  TriangleAlertIcon,
  WifiIcon,
} from "lucide-react";
import { useAtom, useSetAtom, useStore } from "jotai";
import type { ReactElement, ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "#/components/primitive/tooltip/tooltip";
import { LastUpdated } from "#/components/shared/collector-status/collector-status";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { SegmentedNav, segmentLinkClasses } from "#/components/shared/segmented-nav/segmented-nav";
import { describeApiFailure } from "#/lib/api-error";
import { collectorStatusQuery, mapSnapshotQuery } from "#/lib/live-queries";
import { formatNumber } from "#/lib/locale";
import { DEVICE_STATES } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { mapEditingAtom, mapFloorSheetAtom, mapLayoutAtom } from "#/routes/map_buildingId/edit-state";

/*===== Map Top Bar =====*/
// The building map's tools, in the site's top bar (the route's `staticData.topBar`), so the canvas below gets the
// window's height. The site layout renders it outside the page's tree, so it reaches the page through the route's API
// (params, search), the query cache and the arrange-mode atoms. Rendered only once the route has loaded, so its
// queries are already cached and never suspend.

const routeApi = getRouteApi("/_site-layout/_app-layout/map/$buildingId");

// The return type is spelled out: the route names this component in its options, and inferring it would loop
// through the route's own type.
export function MapTopBar(): ReactNode {
  const buildingId = Number(routeApi.useParams().buildingId);
  const search = routeApi.useSearch();
  const navigate = routeApi.useNavigate();
  const { viewer } = routeApi.useRouteContext();
  const queryClient = useQueryClient();
  const store = useStore();

  const { data: snapshot } = useSuspenseQuery(mapSnapshotQuery(buildingId));
  const { data: status } = useSuspenseQuery(collectorStatusQuery());
  const [editing, setEditing] = useAtom(mapEditingAtom);
  const setFloorSheet = useSetAtom(mapFloorSheetAtom);

  const setFilter = (filter: "aps" | "problems", value: boolean) =>
    navigate({ search: (prev) => ({ ...prev, [filter]: value }), replace: true });

  /*------ Arrange Mode ------*/
  const save = useMutation(
    orpc.map.savePositions.mutationOptions({
      onSuccess: async () => {
        // Wait for the saved positions before leaving arrange mode, so the map doesn't jump back to the old ones.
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
  const saveLayout = () => {
    const layout = store.get(mapLayoutAtom);
    if (layout) save.mutate({ buildingId, ...layout });
  };

  /*------ Summary ------*/
  const own = snapshot.devices.filter((device) => device.buildingId === buildingId);
  const counts = DEVICE_STATES.map((state) => ({
    state,
    count: own.filter((device) => device.state === state).length,
  })).filter((entry) => entry.count > 0);
  const switcher = snapshot.buildings.length > 1;

  return (
    <>
      {/*===== Building =====*/}
      {/* With several buildings the switcher shows which one is open, so the title is for screen readers only. */}
      <h1 id="map-title" className={switcher ? "sr-only" : "shrink-0 text-h4"}>
        {snapshot.building.name}
      </h1>
      {switcher && (
        <SegmentedNav label={m.map_buildings_nav()} className="shrink-0">
          {snapshot.buildings.map((building) => (
            <Link
              key={building.id}
              to="/map/$buildingId"
              params={{ buildingId: String(building.id) }}
              // The other building opens in the same view.
              search={{ view: search.view }}
              className={segmentLinkClasses}
            >
              <LayoutDashboardIcon />
              {building.name}
            </Link>
          ))}
        </SegmentedNav>
      )}

      {/*===== State =====*/}
      <ul className="flex shrink-0 items-center gap-1.5" aria-label={m.map_summary()}>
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
      {status.stale && (
        <Badge variant="warning" className="shrink-0">
          <TriangleAlertIcon data-icon="inline-start" />
          <span className="@max-3xl/tools:sr-only">{m.collector_stale_title()}</span>
        </Badge>
      )}
      <div className="shrink-0 whitespace-nowrap @max-4xl/tools:hidden">
        <LastUpdated status={status} />
      </div>

      {/*===== View =====*/}
      {/* Not while arranging: arranging is the diagram's. */}
      {!editing && (
        <SegmentedNav label={m.map_view_nav()} className="shrink-0">
          {(
            [
              { view: "map", label: m.map_view_map(), icon: <NetworkIcon /> },
              { view: "compact", label: m.map_view_compact(), icon: <LayoutGridIcon /> },
            ] as const
          ).map((option) => (
            <Link
              key={option.view}
              to="."
              search={(prev) => ({ ...prev, view: option.view })}
              aria-current={search.view === option.view ? "page" : undefined}
              className={segmentLinkClasses}
            >
              {option.icon}
              <span className="@max-6xl/tools:sr-only">{option.label}</span>
            </Link>
          ))}
        </SegmentedNav>
      )}

      {/*===== Tools =====*/}
      {/* As the bar narrows (`@container/tools` in `SiteHeader`), labels give way to icons, kept for screen readers,
          then the last check's time goes. */}
      {/* Below `lg` the tools wrap onto rows, and these follow the view switch rather than take a row of their own. */}
      <div className="ms-auto flex shrink-0 items-center gap-2 max-lg:ms-0">
        {search.view === "map" && <MapHint text={editing ? m.map_edit_hint() : m.map_hint()} />}
        {editing ? (
          <>
            {/* Stored at once, not with the arrangement: the new floor appears ready to drag and resize. */}
            <ToolButton
              label={m.floor_add()}
              icon={<LayersIcon data-icon="inline-start" />}
              button={<Button variant="ghost" size="sm" disabled={save.isPending} />}
              onClick={() => setFloorSheet({ kind: "add" })}
            />
            <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => setEditing(false)}>
              {m.map_edit_cancel()}
            </Button>
            <Button variant="highlight" size="sm" disabled={save.isPending} onClick={saveLayout}>
              {save.isPending && <Spinner data-icon="inline-start" />}
              {m.map_edit_save()}
            </Button>
          </>
        ) : search.view === "compact" ? null : (
          <>
            {/* Filters are toggles: pressed lights the edge and label mint. */}
            <ToolButton
              label={m.map_filter_aps()}
              icon={<WifiIcon data-icon="inline-start" />}
              button={<Button variant="outline" size="sm" aria-pressed={search.aps} />}
              onClick={() => setFilter("aps", !search.aps)}
            />
            <ToolButton
              label={m.map_filter_problems()}
              icon={<EyeOffIcon data-icon="inline-start" />}
              button={<Button variant="outline" size="sm" aria-pressed={search.problems} />}
              onClick={() => setFilter("problems", !search.problems)}
            />
            {viewer.role === "admin" && (
              <ToolButton
                label={m.map_edit_start()}
                icon={<MoveIcon data-icon="inline-start" />}
                button={<Button variant="ghost" size="sm" />}
                onClick={() => setEditing(true)}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}

/*===== Tool Button =====*/

/**
 * A tool whose label gives way to its icon as the bar narrows (kept for screen readers), with the label as a tooltip on
 * hover and keyboard focus so the icon alone still says what it does.
 */
function ToolButton({
  label,
  icon,
  button,
  onClick,
}: {
  label: string;
  icon: ReactElement;
  /** The `Button` to render, with its variant, size and `aria-pressed`. */
  button: ReactElement;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={button} onClick={onClick}>
        {icon}
        <span className="@max-6xl/tools:sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

/*===== Hint =====*/

/**
 * How to use the map, behind a lightbulb: shown on hover or keyboard focus, so it doesn't cover the canvas. The button
 * is named by the hint itself, so a screen reader reads it without the tooltip.
 */
function MapHint({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label={text} />}>
        <LightbulbIcon className="text-brand-text" />
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
