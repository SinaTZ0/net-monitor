import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CableIcon, CircleCheckBigIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { BuildingFilter, buildingsOf } from "#/components/shared/building-filter/building-filter";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { ERROR_WINDOW_KEYS, PORT_POLL_SECONDS } from "#/orpc/ports/contract";
import type { ErrorWindow } from "#/orpc/ports/contract";
import { m } from "#/paraglide/messages";
import { ErrorPortCard } from "#/routes/tools_error_ports/components/error-port-card";
import { errorsQuery } from "#/routes/tools_error_ports/queries";
import { errorsSearchSchema } from "#/routes/tools_error_ports/search-params";

/*===== Route =====*/
// `/tools/error-ports` (PLAN.md 3.12, item 5): ports counting input or output errors, from the counters the poller
// reads on every port, most errors first, each with what to check at the closet.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/error-ports")({
  validateSearch: errorsSearchSchema,
  loaderDeps: ({ search }) => ({ window: search.window ?? "24h" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(errorsQuery(deps.window)),
  head: (args) => pageMeta({ args, title: m.errport_title(), description: m.errport_description(), index: false }),
  component: ErrorPortsPage,
});

const WINDOW_LABEL: Record<ErrorWindow, () => string> = {
  "24h": m.errport_window_24h,
  "7d": m.errport_window_7d,
};

const NONE_TEXT: Record<ErrorWindow, () => string> = {
  "24h": m.errport_none_24h,
  "7d": m.errport_none_7d,
};

/*===== Page =====*/
function ErrorPortsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const window = search.window ?? "24h";
  const { data } = useSuspenseQuery(errorsQuery(window));
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  const buildings = buildingsOf(data.switches);
  const buildingId = buildings.some((entry) => entry.id === search.building) ? search.building : undefined;
  const switches =
    buildingId === undefined ? data.switches : data.switches.filter((entry) => entry.buildingId === buildingId);
  const byId = new Map(switches.map((entry) => [entry.id, entry]));
  const ports = data.ports.filter((entry) => byId.has(entry.deviceId));
  const errors = ports.reduce((sum, entry) => sum + entry.inErrors + entry.outErrors, 0);
  const erring = ports.filter((entry) => entry.lastHourErrors > 0).length;

  /** The filters live in the address; the 24-hour default and "all buildings" leave it out. */
  const setSearch = (next: { window?: ErrorWindow; building?: number }) =>
    void navigate({
      search: {
        ...(next.window && next.window !== "24h" ? { window: next.window } : {}),
        ...(next.building === undefined ? {} : { building: next.building }),
      },
      replace: true,
    });

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.errport_title()}
        intro={m.errport_intro()}
        hint={m.errport_hint({
          seconds: PORT_POLL_SECONDS.mapLinks,
          minutes: PORT_POLL_SECONDS.otherPorts / 60,
        })}
      />

      {data.switches.length === 0 ? (
        <NoDevices
          icon={<CableIcon />}
          title={m.errport_empty_title()}
          details={m.ports_empty_details()}
          isAdmin={isAdmin}
        />
      ) : (
        <>
          {/*===== Filters =====*/}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2">
              <Kicker>{m.errport_window()}</Kicker>
            </legend>
            <div className="flex flex-wrap gap-2">
              {ERROR_WINDOW_KEYS.map((key) => (
                <Button
                  key={key}
                  variant="outline"
                  aria-pressed={key === window}
                  onClick={() => setSearch({ window: key, building: buildingId })}
                >
                  {WINDOW_LABEL[key]()}
                </Button>
              ))}
            </div>
          </fieldset>
          <BuildingFilter
            buildings={buildings}
            value={buildingId}
            onChange={(building) => setSearch({ window, building })}
          />

          {/*===== Summary =====*/}
          <ReadoutStrip>
            <Readout
              label={m.errport_stat_ports()}
              value={formatNumber(ports.length)}
              tone={ports.length > 0 ? "warning" : "default"}
            />
            <Readout label={m.errport_stat_errors()} value={formatNumber(errors)} />
            <Readout
              label={m.errport_stat_now()}
              value={formatNumber(erring)}
              tone={erring > 0 ? "warning" : "default"}
            />
          </ReadoutStrip>

          {/*===== Ports =====*/}
          <div aria-live="polite">
            {ports.length === 0 ? (
              <Empty size="inline" tone="success">
                <EmptyHeader>
                  <EmptyMedia>
                    <CircleCheckBigIcon />
                  </EmptyMedia>
                  <EmptyTitle as="h2">{m.errport_none_title()}</EmptyTitle>
                  <EmptyDescription>{NONE_TEXT[window]()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul aria-label={m.errport_list_label()} className="flex flex-col gap-3">
                {ports.map((entry) => {
                  const place = byId.get(entry.deviceId);
                  return (
                    <li key={`${entry.deviceId} ${entry.port}`}>
                      <ErrorPortCard
                        entry={entry}
                        place={
                          place?.buildingName ? [place.buildingName, place.areaName].filter(Boolean).join(" · ") : null
                        }
                        now={data.now}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
