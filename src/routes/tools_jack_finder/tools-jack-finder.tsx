import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { EthernetPortIcon } from "lucide-react";
import { useState } from "react";

import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { NotFoundPage } from "#/components/shared/not-found-page/not-found-page";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import type { JackPlaces } from "#/orpc/jack/contract";
import { client } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { HuntView } from "#/routes/tools_jack_finder/components/hunt-view";
import { PlacePicker } from "#/routes/tools_jack_finder/components/place-picker";
import { useWakeLock } from "#/routes/tools_jack_finder/hooks/use-wake-lock";
import { placesQuery, scopeQuery, watchQuery } from "#/routes/tools_jack_finder/queries";
import { jackSearchSchema } from "#/routes/tools_jack_finder/search-params";

/*===== Route =====*/
// `/tools/jack-finder` (PLAN.md 3.12): which switch port a wall jack is patched to, found from the link up/down lines
// the switches already send the monitor. Two screens in one address: picking the place, then the hunt (`?since=`).

/**
 * A hunt starts this long before the tap on Start: the person hunting has often pulled the cable already. Short, so the
 * last plug of the jack before ("Next jack") isn't counted again.
 */
const START_GRACE_MS = 3_000;

/** The building in the address, or the only one there is. */
function chosenBuilding(places: JackPlaces, requested: number | undefined) {
  if (requested !== undefined) return places.buildings.find((entry) => entry.id === requested);
  return places.buildings.length === 1 ? places.buildings[0] : undefined;
}

export const Route = createFileRoute("/_site-layout/_app-layout/tools/jack-finder")({
  validateSearch: jackSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    const places = await context.queryClient.ensureQueryData(placesQuery());
    const building = chosenBuilding(places, deps.building);
    if (!building || deps.since === undefined) return;
    const scope = { buildingId: building.id, areaId: deps.floor };
    await Promise.all([
      orNotFound(context.queryClient.ensureQueryData(scopeQuery(scope))),
      context.queryClient.ensureQueryData(watchQuery({ ...scope, since: deps.since })),
    ]);
  },
  head: (args) => pageMeta({ args, title: m.jack_title(), description: m.jack_description(), index: false }),
  component: JackFinderPage,
  notFoundComponent: NotFoundPage,
});

/*===== Page =====*/
function JackFinderPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: places } = useSuspenseQuery(placesQuery());
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  const [starting, setStarting] = useState(false);
  const building = chosenBuilding(places, search.building);
  const hunting = building !== undefined && search.since !== undefined;

  /** Starts a hunt from the server's clock: a phone's own clock can be minutes off. */
  const start = async ({ replace }: { replace: boolean }) => {
    if (!building) return;
    setStarting(true);
    try {
      const { now } = await client.jack.clock();
      await navigate({
        search: { building: building.id, floor: search.floor, since: now.getTime() - START_GRACE_MS },
        replace,
      });
    } finally {
      setStarting(false);
    }
  };

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.jack_title()}
        intro={hunting ? undefined : m.jack_intro()}
        hint={hunting ? undefined : m.jack_hint()}
      />

      {places.buildings.length === 0 ? (
        <NoDevices
          icon={<EthernetPortIcon />}
          title={m.jack_empty_title()}
          details={m.jack_empty_details()}
          isAdmin={isAdmin}
        />
      ) : hunting ? (
        <Hunt
          buildingId={building.id}
          areaId={search.floor}
          since={search.since!}
          onNext={() => void start({ replace: true })}
          onStop={() => void navigate({ search: { building: building.id, floor: search.floor } })}
          restarting={starting}
          canName={isAdmin}
        />
      ) : (
        <PlacePicker
          places={places}
          buildingId={building?.id}
          areaId={search.floor}
          onPick={(place) =>
            void navigate({ search: { building: place.buildingId, floor: place.areaId }, replace: true })
          }
          onStart={() => void start({ replace: false })}
          starting={starting}
        />
      )}
    </section>
  );
}

/*===== Hunt =====*/

type HuntProps = {
  buildingId: number;
  areaId: number | undefined;
  since: number;
  onNext: () => void;
  onStop: () => void;
  restarting: boolean;
  canName: boolean;
};

function Hunt({ buildingId, areaId, since, ...actions }: HuntProps) {
  const { data: scope } = useSuspenseQuery(scopeQuery({ buildingId, areaId }));
  const { data: watch } = useSuspenseQuery(watchQuery({ buildingId, areaId, since }));
  // The phone stays awake while the person hunting deals with the cable.
  useWakeLock(!watch.ended);
  return <HuntView scope={scope} watch={watch} since={since} {...actions} />;
}
