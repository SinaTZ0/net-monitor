import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";

import { PageHeader } from "#/components/shared/page-header/page-header";
import { campusQuery } from "#/lib/live-queries";
import { pageMeta } from "#/lib/seo";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";
import { AddChoice } from "#/routes/devices_add/components/add-choice";
import { AddressStage } from "#/routes/devices_add/components/address-stage";
import { BatchStages } from "#/routes/devices_add/components/batch-stages";
import { OtherForm } from "#/routes/devices_add/components/other-form";
import { SwitchStages } from "#/routes/devices_add/components/switch-stages";
import { addingSwitchQuery, allSwitchesQuery, setupSettingsQuery } from "#/routes/devices_add/queries";
import { devicesAddSearchSchema } from "#/routes/devices_add/search-params";

/*===== Route =====*/
// `/devices/add` (PLAN.md 3.10): what is being added first, then for a switch four stages (its address, what it is,
// setting it up, its first answers), each kept on the device so an unfinished switch continues where it stopped; for an
// access point or another device, one short form. Neither asks where it is: the building comes from the map it was
// added from, or later from the map's Arrange panel, and the network tree sets its upstream device. A range of
// addresses adds several switches, which then go through the same stages together (`BatchStages`), as does "Continue
// all" on the devices page.

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/devices/add")({
  validateSearch: devicesAddSearchSchema,
  loaderDeps: ({ search }) => ({ device: search.device, batch: search.batch !== undefined || !!search.continue }),
  loader: async ({ context, deps }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(setupSettingsQuery()),
      deps.device ? context.queryClient.ensureQueryData(addingSwitchQuery(deps.device)) : undefined,
      deps.batch ? context.queryClient.ensureQueryData(allSwitchesQuery()) : undefined,
    ]);
  },
  head: (args) => pageMeta({ args, title: m.add_title(), index: false }),
  component: DevicesAddPage,
});

/*===== Page =====*/
function DevicesAddPage() {
  const search = Route.useSearch();
  const { data: settings } = useSuspenseQuery(setupSettingsQuery());
  // Only to name the building it goes in.
  const campus = useQuery({ ...campusQuery(), enabled: search.building !== undefined });
  const buildingName =
    search.building === undefined
      ? null
      : (campus.data?.buildings.find((entry) => entry.id === search.building)?.name ?? null);
  const place = { buildingId: search.building ?? null, buildingName };
  const batch = search.continue === "all" ? "all" : search.batch;
  // A range's table needs the room.
  const wide = batch !== undefined || (search.type === "switch" && search.range);

  return (
    <section className={cn("mx-auto flex flex-col gap-6 px-4 py-10 sm:px-6", wide ? "max-w-4xl" : "max-w-3xl")}>
      {/*===== Header =====*/}
      <div className="flex flex-col gap-3">
        <Link
          to="/devices"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
        >
          <ArrowRightIcon className="size-4 ltr:rotate-180" />
          {m.nav_devices()}
        </Link>
        <PageHeader kicker={m.devices_title()} title={m.add_title()} intro={m.add_intro()} />
      </div>

      {/*===== What Is Being Added =====*/}
      {search.device !== undefined ? (
        <SwitchStages deviceId={search.device} />
      ) : batch !== undefined ? (
        <BatchStages ids={batch} />
      ) : search.type === "switch" ? (
        <AddressStage
          settings={settings}
          place={place}
          initialAddress={search.address ?? ""}
          range={search.range ?? false}
        />
      ) : search.type === "ap" || search.type === "other" ? (
        <OtherForm
          kind={search.type}
          place={place}
          initial={{ name: search.name ?? "", mgmtIp: search.address ?? "" }}
        />
      ) : (
        <AddChoice />
      )}
    </section>
  );
}
