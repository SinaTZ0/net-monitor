import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  BoxIcon,
  Building2Icon,
  CircleCheckIcon,
  EllipsisVerticalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#/components/primitive/empty/empty";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/primitive/dropdown-menu/dropdown-menu";
import { StaleBanner } from "#/components/shared/collector-status/collector-status";
import { DEVICE_STATE_LOOK, DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { campusQuery, collectorStatusQuery } from "#/lib/live-queries";
import { formatDate, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { DEVICE_STATES } from "#/lib/network-constants";
import type { DeviceState } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import type { CollectorStatus } from "#/orpc/collector/contract";
import type { Campus, StateCounts } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { BuildingSheet } from "#/routes/home/components/building-sheet";
import type { BuildingSheetState } from "#/routes/home/components/building-sheet";
import { RemoveBuildingDialog } from "#/routes/home/components/remove-building-dialog";
import type { RemoveBuildingState } from "#/routes/home/components/remove-building-dialog";

/*===== Route =====*/
// The campus view (PLAN.md 3.7): each building's health in numbers, and the links between the buildings. A building
// opens its map. Behind sign-in (`app_layout`), so search engines never see it.
export const Route = createFileRoute("/_site-layout/_app-layout/")({
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(campusQuery()),
      context.queryClient.ensureQueryData(collectorStatusQuery()),
    ]),
  head: (args) => pageMeta({ args, title: m.campus_title(), index: false }),
  component: CampusPage,
});

/*===== Helpers =====*/
const PROBLEMS = ["down", "unreachable", "degraded"] as const;

const total = (counts: StateCounts) => DEVICE_STATES.reduce((sum, state) => sum + counts[state], 0);

/** The worst state among `states`, for a link or a building at a glance. */
function worst(states: DeviceState[]): DeviceState {
  for (const state of ["down", "unreachable", "degraded", "unknown"] as const) if (states.includes(state)) return state;
  return "up";
}

/** One line on a building's health: all up, or how many have a problem. */
function healthText(counts: StateCounts): string {
  const problems = PROBLEMS.reduce((sum, state) => sum + counts[state], 0);
  if (total(counts) === 0) return m.campus_no_devices();
  if (problems === 0 && counts.unknown === 0) return m.campus_all_up({ count: total(counts) });
  if (problems === 0) return m.campus_waiting({ count: counts.unknown });
  return m.campus_problems({ count: problems, total: total(counts) });
}

/*===== Campus Page =====*/
function CampusPage() {
  const { data: campus } = useSuspenseQuery(campusQuery());
  const { data: status } = useSuspenseQuery(collectorStatusQuery());
  const { viewer } = Route.useRouteContext();
  const admin = viewer.role === "admin";
  const empty = campus.buildings.length === 0;

  /*------ Building Actions ------*/
  const [sheet, setSheet] = useState<BuildingSheetState>(null);
  const [removing, setRemoving] = useState<RemoveBuildingState>(null);
  const actions: BuildingActions | undefined = admin
    ? {
        onRename: (building) => setSheet({ kind: "rename", buildingId: building.id, name: building.name }),
        onRemove: (building) =>
          setRemoving({
            buildingId: building.id,
            name: building.name,
            devices: total(building.switches) + total(building.others),
          }),
      }
    : undefined;

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_monitor()}
        title={m.campus_title()}
        hint={empty ? undefined : m.campus_hint()}
        actions={
          admin &&
          !empty && (
            <Button variant="outline" onClick={() => setSheet({ kind: "add" })}>
              <PlusIcon data-icon="inline-start" />
              {m.building_add()}
            </Button>
          )
        }
      />
      <StaleBanner status={status} />

      {empty ? (
        // A fresh install: readouts of nothing would say "zero" four times. The first step is the only thing to show.
        <Empty>
          <EmptyHeader>
            <EmptyMedia>
              <Building2Icon />
            </EmptyMedia>
            <EmptyTitle>{m.campus_empty_title()}</EmptyTitle>
            <EmptyDescription>{admin ? m.campus_empty_details_admin() : m.campus_empty_details()}</EmptyDescription>
          </EmptyHeader>
          {admin && (
            <EmptyContent>
              <Button variant="highlight" onClick={() => setSheet({ kind: "add" })}>
                <PlusIcon data-icon="inline-start" />
                {m.building_add()}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <>
          <CampusReadouts campus={campus} status={status} />
          <ul className="grid gap-4 sm:grid-cols-2">
            {campus.buildings.map((building) => (
              <li key={building.id} className="relative">
                <BuildingCard building={building} />
                {actions && <BuildingMenu building={building} actions={actions} />}
              </li>
            ))}
          </ul>
        </>
      )}

      {campus.links.length > 0 && <BuildingLinks campus={campus} />}

      <BuildingSheet state={sheet} onClose={() => setSheet(null)} />
      <RemoveBuildingDialog state={removing} onClose={() => setRemoving(null)} />
    </section>
  );
}

/*===== Readouts =====*/

/** The whole campus in one strip, like a transport bar: buildings, devices up, devices in trouble, the last check. */
function CampusReadouts({ campus, status }: { campus: Campus; status: CollectorStatus }) {
  const sum = (state: DeviceState) =>
    campus.buildings.reduce((count, building) => count + building.switches[state] + building.others[state], 0);
  const devices = DEVICE_STATES.reduce((count, state) => count + sum(state), 0);
  const problems = PROBLEMS.reduce((count, state) => count + sum(state), 0);

  return (
    <ReadoutStrip label={m.campus_readouts()}>
      <Readout label={m.campus_readout_buildings()} value={formatNumber(campus.buildings.length)} />
      <Readout
        label={m.campus_readout_up()}
        value={formatNumber(sum("up"))}
        detail={m.campus_readout_of_total({ total: devices })}
        tone={sum("up") > 0 ? "success" : "default"}
        icon={<CircleCheckIcon aria-hidden className="size-4" />}
      />
      <Readout
        label={m.campus_readout_problems()}
        value={formatNumber(problems)}
        detail={sum("unknown") > 0 ? m.campus_readout_waiting_count({ count: sum("unknown") }) : undefined}
        tone={problems > 0 ? "destructive" : "default"}
        icon={problems > 0 ? <TriangleAlertIcon aria-hidden className="size-4" /> : undefined}
      />
      <Readout
        label={m.campus_readout_last_round()}
        value={status.lastHeartbeatAt ? formatDate(status.lastHeartbeatAt, { timeStyle: "medium" }) : "—"}
        detail={status.stale ? m.campus_readout_stale() : m.campus_readout_fresh()}
        tone={status.stale ? "warning" : "live"}
      />
    </ReadoutStrip>
  );
}

/*===== Building Card =====*/
function BuildingCard({ building }: { building: Campus["buildings"][number] }) {
  const empty = total(building.switches) + total(building.others) === 0;
  const state = empty
    ? "unknown"
    : worst([...DEVICE_STATES].filter((entry) => building.switches[entry] + building.others[entry] > 0));

  return (
    <Card
      render={<Link to="/map/$buildingId" params={{ buildingId: String(building.id) }} />}
      className="relative h-full"
    >
      {/* The lane stripe: the building's worst state down its start edge, like a track's colour in the reference. */}
      <span aria-hidden className={cn("absolute inset-y-0 start-0 w-1", DEVICE_STATE_LOOK[state].fill)} />
      <CardHeader>
        <CardTitle>
          <span className="flex items-center gap-2">
            <DeviceStateIcon state={state} className="size-5" />
            {building.name}
            <ArrowLeftIcon aria-hidden className="ms-auto size-5 text-muted-foreground ltr:rotate-180" />
          </span>
        </CardTitle>
        <CardDescription>{healthText(building.switches)}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <CountsRow icon={ArrowLeftRightIcon} label={m.campus_switches()} counts={building.switches} />
          <CountsRow icon={BoxIcon} label={m.campus_others()} counts={building.others} />
        </div>
      </CardContent>
    </Card>
  );
}

/*===== Building Menu =====*/
type CampusBuilding = Campus["buildings"][number];
type BuildingActions = {
  onRename: (building: CampusBuilding) => void;
  onRemove: (building: CampusBuilding) => void;
};

/**
 * An admin's rename and delete for a building. Beside the card, over its bottom corner, not inside it: the card is a
 * link, and a button inside a link is neither valid nor reachable.
 */
function BuildingMenu({ building, actions }: { building: CampusBuilding; actions: BuildingActions }) {
  return (
    <div className="absolute end-3 bottom-3">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={m.building_actions({ name: building.name })} />}
        >
          <EllipsisVerticalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem onClick={() => actions.onRename(building)}>
            <PencilIcon />
            {m.building_rename()}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => actions.onRemove(building)}>
            <Trash2Icon />
            {m.building_remove()}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** A kind of device and how many are in each state as chips, leaving out the states nobody is in. */
function CountsRow({ icon: Icon, label, counts }: { icon: LucideIcon; label: string; counts: StateCounts }) {
  const present = DEVICE_STATES.filter((state) => counts[state] > 0);
  return (
    <div className="flex items-center gap-3 text-body-sm">
      <span className="flex w-28 shrink-0 items-center gap-2 text-muted-foreground">
        <Icon className="size-4" />
        {label}
      </span>
      {present.length === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <ul className="flex flex-wrap items-center gap-1.5">
          {present.map((state) => (
            <li
              key={state}
              className="flex h-7 items-center gap-1.5 rounded-full bg-muted ps-2 pe-2.5 ring-1 ring-border"
            >
              <DeviceStateIcon state={state} />
              <span className="tabular-nums">{formatNumber(counts[state])}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/*===== Links Between Buildings =====*/
function BuildingLinks({ campus }: { campus: Campus }) {
  const names = new Map(campus.buildings.map((building) => [building.id, building.name]));

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-h3">{m.campus_links_title()}</h2>
      <ul className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
        {campus.links.map((link) => (
          <li key={link.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-3 last:border-b-0">
            <DeviceStateIcon state={worst([link.a.state, link.b.state])} />
            {[link.a, link.b].map((end, index) => (
              <span key={end.deviceId} className="flex items-center gap-2 text-body-sm">
                {index === 1 && <ArrowLeftRightIcon aria-hidden className="size-4 text-muted-foreground" />}
                <span className="text-foreground">{names.get(end.buildingId)}</span>
                <span dir="ltr" className="text-muted-foreground">
                  {end.deviceName}
                  {end.port && ` ${end.port}`}
                </span>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
