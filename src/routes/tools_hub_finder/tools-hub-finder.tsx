import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheckBigIcon, RefreshCwIcon, WaypointsIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDuration } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import { HUB_READ_EVERY_MINUTES, HUB_WINDOW_DAYS } from "#/orpc/hub/contract";
import type { HubList, HubSwitch } from "#/orpc/hub/contract";
import { m } from "#/paraglide/messages";
import { HubCard } from "#/routes/tools_hub_finder/components/hub-card";
import { listQuery } from "#/routes/tools_hub_finder/queries";
import { hubSearchSchema } from "#/routes/tools_hub_finder/search-params";

/*===== Route =====*/
// `/tools/hub-finder` (PLAN.md 3.12, item 2): access ports with more than one MAC, most often a hub or a small switch
// under a desk. The monitor reads every switch's MAC table on its own; the page lists what it found, likely hubs
// first, and can ask for a read now.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/hub-finder")({
  validateSearch: hubSearchSchema,
  loader: ({ context }) => context.queryClient.ensureQueryData(listQuery()),
  head: (args) => pageMeta({ args, title: m.hub_title(), description: m.hub_description(), index: false }),
  component: HubFinderPage,
});

/** The buildings the switches stand in, in the order the list gives them. */
function buildingsOf(switches: HubSwitch[]) {
  const seen = new Map<number, string>();
  for (const entry of switches) {
    if (entry.buildingId !== null && entry.buildingName !== null) seen.set(entry.buildingId, entry.buildingName);
  }
  return [...seen].map(([id, name]) => ({ id, name }));
}

/*===== Page =====*/
function HubFinderPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data } = useSuspenseQuery(listQuery());
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  const buildings = buildingsOf(data.switches);
  const buildingId = buildings.some((entry) => entry.id === search.building) ? search.building : undefined;
  const switches =
    buildingId === undefined ? data.switches : data.switches.filter((entry) => entry.buildingId === buildingId);
  const byId = new Map(switches.map((entry) => [entry.id, entry]));
  const ports = data.ports.filter((entry) => byId.has(entry.deviceId));
  const suspects = ports.filter((entry) => entry.kind === "hub" && !entry.note);
  const fine = ports.filter((entry) => !(entry.kind === "hub" && !entry.note));
  const unread = switches.filter((entry) => entry.error !== null || entry.readAt === null);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.hub_title()}
        intro={m.hub_intro()}
        hint={m.hub_hint({ minutes: HUB_READ_EVERY_MINUTES, days: HUB_WINDOW_DAYS })}
      />

      {data.switches.length === 0 ? (
        <NoDevices
          icon={<WaypointsIcon />}
          title={m.hub_empty_title()}
          details={m.hub_empty_details()}
          isAdmin={isAdmin}
        />
      ) : (
        <>
          {!data.accountSet && (
            <Alert variant="warning">
              <AlertTitle>{m.hub_no_account_title()}</AlertTitle>
              <AlertDescription>{m.hub_no_account_details()}</AlertDescription>
            </Alert>
          )}

          {/*===== Building =====*/}
          {buildings.length > 1 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2">
                <Kicker>{m.jack_building()}</Kicker>
              </legend>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  aria-pressed={buildingId === undefined}
                  onClick={() => void navigate({ search: {}, replace: true })}
                >
                  {m.hub_all_buildings()}
                </Button>
                {buildings.map((entry) => (
                  <Button
                    key={entry.id}
                    variant="outline"
                    aria-pressed={entry.id === buildingId}
                    onClick={() => void navigate({ search: { building: entry.id }, replace: true })}
                  >
                    {entry.name}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}

          <ReadBar data={data} switches={switches} buildingId={buildingId} />

          {/*===== Likely Hubs =====*/}
          <section className="flex flex-col gap-3" aria-labelledby="hub-suspects">
            <h2 id="hub-suspects">
              <Kicker>{m.hub_suspects_title({ count: suspects.length })}</Kicker>
            </h2>
            {suspects.length === 0 ? (
              <Empty size="inline" tone="success">
                <EmptyHeader>
                  <EmptyMedia>
                    <CircleCheckBigIcon />
                  </EmptyMedia>
                  <EmptyTitle as="h3">{m.hub_none_title()}</EmptyTitle>
                  <EmptyDescription>{m.hub_none_details({ days: HUB_WINDOW_DAYS })}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="flex flex-col gap-3">
                {suspects.map((entry) => (
                  <li key={`${entry.deviceId} ${entry.port}`}>
                    <HubCard entry={entry} switchRow={byId.get(entry.deviceId)} now={data.now} canNote={isAdmin} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/*===== Probably Fine =====*/}
          {/* Folded: phones, VMs and access points are usually harmless, and a floor has many of them. */}
          {fine.length > 0 && (
            <details className="group rounded-lg bg-card ring-1 ring-border">
              <summary className="flex min-h-11 cursor-pointer flex-col justify-center px-4 py-2 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
                <span>{m.hub_fine_title({ count: fine.length })}</span>
                <span className="text-muted-foreground">{m.hub_fine_details()}</span>
              </summary>
              <ul className="flex flex-col gap-3 px-3 pb-3">
                {fine.map((entry) => (
                  <li key={`${entry.deviceId} ${entry.port}`}>
                    <HubCard entry={entry} switchRow={byId.get(entry.deviceId)} now={data.now} canNote={isAdmin} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/*===== Not Read =====*/}
          {unread.length > 0 && (
            <details className="group rounded-lg bg-card ring-1 ring-border">
              <summary className="flex min-h-11 cursor-pointer items-center px-4 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
                {m.hub_unread_title({ count: unread.length })}
              </summary>
              <ul className="flex flex-col gap-2 px-4 pb-3">
                {unread.map((entry) => (
                  <li key={entry.id} className="flex flex-col text-body-sm">
                    <bdi dir="ltr">{entry.name}</bdi>
                    <span className="text-muted-foreground" dir="auto">
                      {entry.error ?? m.hub_unread_never()}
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

/*===== Read Bar =====*/
// When the list was last read, and "Read now" for whoever is standing at a desk and wants to know at once.

function ReadBar({
  data,
  switches,
  buildingId,
}: {
  data: HubList;
  switches: HubSwitch[];
  buildingId: number | undefined;
}) {
  const queryClient = useQueryClient();
  const read = useMutation(
    orpc.hub.read.mutationOptions({
      onSuccess: async ({ queued }) => {
        await queryClient.invalidateQueries({ queryKey: orpc.hub.list.key() });
        toast.add({ title: m.hub_read_queued({ count: queued }), type: "success" });
      },
      onError: (error) => {
        toast.add({
          title: describeApiFailure({ error, fallback: m.hub_read_failed() }).message ?? m.hub_read_failed(),
          type: "error",
        });
      },
    }),
  );
  const reading = switches.filter((entry) => entry.reading).length;
  const readTimes = switches.flatMap((entry) => (entry.readAt ? [entry.readAt.getTime()] : []));
  const ok = switches.filter((entry) => entry.readAt !== null && entry.error === null).length;
  const busy = read.isPending || reading > 0;

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border sm:flex-row sm:items-center sm:justify-between">
      <p className="flex flex-col text-body-sm" aria-live="polite">
        {reading > 0 ? (
          <span className="flex items-center gap-2">
            <Spinner aria-hidden />
            {m.hub_reading({ count: reading })}
          </span>
        ) : readTimes.length === 0 ? (
          <span>{m.hub_never_read()}</span>
        ) : (
          <>
            <span>{m.hub_last_read({ ago: formatDuration(data.now.getTime() - Math.max(...readTimes)) })}</span>
            <span className="text-muted-foreground">{m.hub_switches_read({ read: ok, total: switches.length })}</span>
          </>
        )}
      </p>
      <Button
        variant="outline"
        className="w-full sm:w-fit"
        disabled={busy || !data.accountSet}
        onClick={() => read.mutate({ buildingId })}
      >
        {busy ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
        {m.hub_read_now()}
      </Button>
    </div>
  );
}
