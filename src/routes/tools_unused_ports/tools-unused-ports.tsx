import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheckBigIcon, UnplugIcon } from "lucide-react";

import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { BuildingFilter, buildingsOf } from "#/components/shared/building-filter/building-filter";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import type { UnusedSwitch } from "#/orpc/ports/contract";
import { UNUSED_AFTER_DAYS, daysBetween } from "#/orpc/ports/unused";
import { m } from "#/paraglide/messages";
import { UnusedSwitchCard } from "#/routes/tools_unused_ports/components/unused-switch-card";
import { unusedQuery } from "#/routes/tools_unused_ports/queries";
import { unusedSearchSchema } from "#/routes/tools_unused_ports/search-params";

/*===== Route =====*/
// `/tools/unused-ports` (PLAN.md 3.12, item 5): access ports nothing has been plugged into for a month, switch by
// switch and floor by floor. The team uses it to reclaim ports for new rooms and to find wall jacks that went dead.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/unused-ports")({
  validateSearch: unusedSearchSchema,
  loader: ({ context }) => context.queryClient.ensureQueryData(unusedQuery()),
  head: (args) => pageMeta({ args, title: m.unused_title(), description: m.unused_description(), index: false }),
  component: UnusedPortsPage,
});

/** The switches by building and floor, in the order the list gives them (building, floor, name). */
function groupByPlace(switches: UnusedSwitch[]) {
  const groups = new Map<string, { label: string; switches: UnusedSwitch[] }>();
  for (const entry of switches) {
    const label = entry.buildingName
      ? [entry.buildingName, entry.areaName].filter(Boolean).join(" · ")
      : m.ports_unplaced();
    const group = groups.get(label) ?? { label, switches: [] };
    group.switches.push(entry);
    groups.set(label, group);
  }
  return [...groups.values()];
}

/** A switch worth a card: something unused, not known yet, shut down, unread, or the switch down. */
const worthACard = (entry: UnusedSwitch) =>
  !entry.polled ||
  entry.unused.length > 0 ||
  entry.waiting.length > 0 ||
  entry.shutdown.length > 0 ||
  entry.state === "down" ||
  entry.state === "unreachable";

/*===== Page =====*/
function UnusedPortsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data } = useSuspenseQuery(unusedQuery());
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  const buildings = buildingsOf(data.switches);
  const buildingId = buildings.some((entry) => entry.id === search.building) ? search.building : undefined;
  const switches =
    buildingId === undefined ? data.switches : data.switches.filter((entry) => entry.buildingId === buildingId);
  const shown = switches.filter(worthACard);
  const allUsed = switches.filter((entry) => !worthACard(entry));

  const unused = switches.reduce((sum, entry) => sum + entry.unused.length, 0);
  const access = switches.reduce((sum, entry) => sum + entry.accessPorts, 0);
  const shutdown = switches.reduce((sum, entry) => sum + entry.shutdown.length, 0);
  const young = switches.filter(
    (entry) => daysBetween({ from: entry.watchedSince, to: data.now }) < UNUSED_AFTER_DAYS,
  ).length;

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.unused_title()}
        intro={m.unused_intro({ days: UNUSED_AFTER_DAYS })}
        hint={m.unused_hint({ days: UNUSED_AFTER_DAYS })}
      />

      {data.switches.length === 0 ? (
        <NoDevices
          icon={<UnplugIcon />}
          title={m.unused_empty_title()}
          details={m.ports_empty_details()}
          isAdmin={isAdmin}
        />
      ) : (
        <>
          <BuildingFilter
            buildings={buildings}
            value={buildingId}
            onChange={(building) =>
              void navigate({ search: building === undefined ? {} : { building }, replace: true })
            }
          />

          {/*===== Summary =====*/}
          <ReadoutStrip>
            <Readout
              label={m.unused_stat_unused()}
              value={formatNumber(unused)}
              detail={m.unused_stat_of({ count: access })}
              tone={unused > 0 ? "warning" : "default"}
            />
            <Readout label={m.unused_stat_shutdown()} value={formatNumber(shutdown)} />
            <Readout label={m.unused_stat_waiting({ days: UNUSED_AFTER_DAYS })} value={formatNumber(young)} />
          </ReadoutStrip>

          {/*===== Switches by Place =====*/}
          {shown.length === 0 ? (
            <Empty size="inline" tone="success">
              <EmptyHeader>
                <EmptyMedia>
                  <CircleCheckBigIcon />
                </EmptyMedia>
                <EmptyTitle as="h2">{m.unused_none_title()}</EmptyTitle>
                <EmptyDescription>{m.unused_none_details({ days: UNUSED_AFTER_DAYS })}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            groupByPlace(shown).map((group) => (
              <section key={group.label} className="flex flex-col gap-3" aria-label={group.label}>
                <h2>
                  <Kicker>{group.label}</Kicker>
                </h2>
                <ul className="flex flex-col gap-3">
                  {group.switches.map((entry) => (
                    <li key={entry.id}>
                      <UnusedSwitchCard entry={entry} now={data.now} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}

          {/*===== Every Port in Use =====*/}
          {/* Folded: a switch with nothing to reclaim needs no card, only to show it was checked. */}
          {allUsed.length > 0 && (
            <details className="group rounded-lg bg-card ring-1 ring-border">
              <summary className="flex min-h-11 cursor-pointer items-center px-4 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
                {m.unused_all_used_title({ count: allUsed.length })}
              </summary>
              <ul className="flex flex-col gap-2 px-4 pb-3">
                {allUsed.map((entry) => (
                  <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
                    <bdi dir="ltr">{entry.name}</bdi>
                    <span className="text-muted-foreground">
                      {m.unused_count({ unused: 0, total: entry.accessPorts })}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
}
