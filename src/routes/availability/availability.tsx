import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarCheckIcon, CircleCheckIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { monthTitle, tehranToday } from "#/lib/calendar-month";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { formatDuration, formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { cn } from "#/lib/utils";
import type { AvailabilityDevice } from "#/orpc/availability/contract";
import { m } from "#/paraglide/messages";
import { DayLegend, DayStrip, formatShare, MonthGlance } from "#/routes/availability/components/day-strip";
import { availabilityQuery, shownMonth } from "#/routes/availability/queries";
import { availabilitySearchSchema } from "#/routes/availability/search-params";

/*===== Route =====*/
// `/availability` (PLAN.md 8): each device's availability over a month of the reader's calendar. Most devices are up
// the whole month, and fifty rows of 100% would bury the few that weren't, so the page reads in three steps: the month
// as one calendar row (which days were bad), a table of only the devices that lost time (worst first, each with a strip
// of its days), and the rest as a short list of names by building.

export const Route = createFileRoute("/_site-layout/_app-layout/availability")({
  validateSearch: availabilitySearchSchema,
  loaderDeps: ({ search }) => ({ month: search.month }),
  loader: ({ context, deps }) => {
    const month = shownMonth(deps.month);
    return context.queryClient.ensureQueryData(availabilityQuery({ from: month.first, to: month.next }));
  },
  head: (args) => pageMeta({ args, title: m.availability_title(), index: false }),
  component: AvailabilityPage,
});

/*===== Page =====*/
function AvailabilityPage() {
  const search = Route.useSearch();
  const month = shownMonth(search.month);
  const { data } = useSuspenseQuery(availabilityQuery({ from: month.first, to: month.next }));
  const today = tehranToday();
  const isCurrent = month.next > today;
  const name = monthTitle(month.first);
  // Any time lost puts a device in the table; a device never watched this month has nothing to show there.
  const troubled = data.devices.filter((entry) => entry.downMs > 0 || entry.outages > 0);
  const clean = data.devices.filter((entry) => entry.availability !== null && !troubled.includes(entry));
  const unwatched = data.devices.filter((entry) => entry.availability === null);
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  // No devices at all: a month to page through and readouts of nothing would only say "zero" four times.
  if (data.devices.length === 0) {
    return (
      <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
        <PageHeader kicker={m.section_monitor()} title={m.availability_title()} intro={m.availability_intro()} />
        <NoDevices
          icon={<CalendarCheckIcon />}
          title={m.availability_empty_title()}
          details={m.availability_empty_details()}
          isAdmin={isAdmin}
        />
      </section>
    );
  }

  return (
    <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_monitor()}
        title={m.availability_title()}
        intro={m.availability_intro()}
        hint={m.availability_hint()}
      />

      {/*===== Month =====*/}
      <div className="flex flex-wrap items-center gap-3">
        {/* Links styled as buttons, as in the site header: `<Button render={<Link />}>` would announce a button. */}
        <Link
          from={Route.fullPath}
          search={{ month: month.previous }}
          aria-label={m.availability_previous()}
          className={buttonVariants({ variant: "outline", size: "icon" })}
        >
          <ChevronRightIcon className="ltr:rotate-180" />
        </Link>
        <h2 className="min-w-40 text-center text-h3">{name}</h2>
        {isCurrent ? (
          <Button variant="outline" size="icon" aria-label={m.availability_next()} disabled>
            <ChevronLeftIcon className="ltr:rotate-180" />
          </Button>
        ) : (
          <Link
            from={Route.fullPath}
            search={{ month: month.next }}
            aria-label={m.availability_next()}
            className={buttonVariants({ variant: "outline", size: "icon" })}
          >
            <ChevronLeftIcon className="ltr:rotate-180" />
          </Link>
        )}
      </div>

      {/*===== Summary =====*/}
      <ReadoutStrip>
        <Readout
          label={m.availability_overall()}
          value={data.overall === null ? "—" : formatShare(data.overall)}
          tone="live"
        />
        <Readout label={m.availability_downtime()} value={formatDuration(data.downMs)} />
        <Readout label={m.availability_outages()} value={formatNumber(data.outages)} />
        <Readout
          label={m.availability_affected()}
          value={formatNumber(troubled.length)}
          detail={m.campus_readout_of_total({ total: data.devices.length })}
          tone={troubled.length > 0 ? "warning" : "default"}
        />
      </ReadoutStrip>

      {/*===== The Month =====*/}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 className="text-h3">{m.availability_glance_title()}</h2>
          <DayLegend ahead={isCurrent} />
        </div>
        <div className="rounded-lg bg-card p-3 shadow-sm ring-1 ring-border sm:p-4">
          <MonthGlance days={month.days} devices={data.devices} today={today} />
        </div>
      </section>

      {/*===== Devices That Lost Time =====*/}
      <section className="flex flex-col gap-3">
        <h2 className="text-h3">{m.availability_troubled_title()}</h2>
        {troubled.length === 0 ? (
          <p className="flex items-center gap-2 rounded-lg bg-success-surface p-4 text-body-sm text-success ring-1 ring-success/30">
            <CircleCheckIcon aria-hidden className="size-4 shrink-0" />
            {m.availability_all_clear({ month: name })}
          </p>
        ) : (
          <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
            <table className="w-full min-w-3xl text-body-sm">
              <caption className="sr-only">{m.availability_caption({ month: name })}</caption>
              <thead className="bg-muted text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
                <tr>
                  <th scope="col" className="px-4 py-2 text-start font-medium">
                    {m.availability_col_device()}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {m.availability_col_availability()}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {m.availability_col_downtime()}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {m.availability_col_outages()}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {m.availability_col_longest()}
                  </th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">
                    {m.availability_col_days()}
                  </th>
                </tr>
              </thead>
              <tbody>
                {troubled.map((entry) => (
                  <DeviceRow key={entry.id} entry={entry} days={month.days} today={today} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/*===== The Rest =====*/}
      {clean.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-h3">
            {m.availability_clean_title()}
            <span className="text-body-sm font-normal text-muted-foreground">
              {m.availability_device_count({ count: clean.length })}
            </span>
          </h2>
          <DeviceNames devices={clean} />
        </section>
      )}
      {unwatched.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex flex-wrap items-baseline gap-x-3 text-h3">
            {m.availability_unwatched_title()}
            <span className="text-body-sm font-normal text-muted-foreground">
              {m.availability_device_count({ count: unwatched.length })}
            </span>
          </h2>
          <DeviceNames devices={unwatched} muted />
        </section>
      )}
    </section>
  );
}

/*===== Devices With Downtime =====*/
function DeviceRow({ entry, days, today }: { entry: AvailabilityDevice; days: string[]; today: string }) {
  const watched = entry.availability !== null;
  return (
    <tr className="border-t align-middle">
      <th scope="row" className="px-4 py-2 text-start font-normal">
        <Link
          to="/devices/$deviceId"
          params={{ deviceId: String(entry.id) }}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
        >
          <bdi dir="ltr">{entry.name}</bdi>
        </Link>
        <div className="text-caption text-muted-foreground">
          {DEVICE_KIND_LABEL[entry.kind]()} · {entry.buildingName ?? m.device_no_building()}
        </div>
      </th>
      <td className="px-4 py-2 text-end font-medium whitespace-nowrap tabular-nums">
        {watched ? formatShare(entry.availability!) : "—"}
      </td>
      <td className="px-4 py-2 text-end whitespace-nowrap text-muted-foreground tabular-nums">
        {watched ? formatDuration(entry.downMs) : "—"}
      </td>
      <td className="px-4 py-2 text-end whitespace-nowrap text-muted-foreground tabular-nums">
        {watched ? formatNumber(entry.outages) : "—"}
      </td>
      <td className="px-4 py-2 text-end whitespace-nowrap text-muted-foreground tabular-nums">
        {entry.longestMs > 0 ? formatDuration(entry.longestMs) : "—"}
      </td>
      <td className="px-4 py-2">
        <DayStrip days={days} daily={entry.daily} today={today} />
      </td>
    </tr>
  );
}

/*===== Devices Up All Month =====*/
// Names only, by building: their numbers would all read 100%. Each still opens its page.

function DeviceNames({ devices, muted = false }: { devices: AvailabilityDevice[]; muted?: boolean }) {
  const buildings = new Map<string, AvailabilityDevice[]>();
  for (const entry of devices) {
    const building = entry.buildingName ?? m.device_no_building();
    buildings.set(building, [...(buildings.get(building) ?? []), entry]);
  }
  return (
    <div className="flex flex-col gap-4 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border">
      {[...buildings].map(([building, entries]) => (
        <div key={building} className="flex flex-col gap-2">
          <h3 className="text-caption font-semibold text-muted-foreground">{building}</h3>
          <ul className="flex flex-wrap gap-1.5">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Link
                  to="/devices/$deviceId"
                  params={{ deviceId: String(entry.id) }}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md border px-2 py-1 text-caption outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                    muted ? "border-dashed text-muted-foreground" : "text-foreground",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn("size-1.5 shrink-0 rounded-full", muted ? "bg-muted-foreground/50" : "bg-success")}
                  />
                  <bdi dir="ltr" className="font-mono">
                    {entry.name}
                  </bdi>
                  <span className="sr-only">{DEVICE_KIND_LABEL[entry.kind]()}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
