import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { tehranToday } from "#/lib/calendar-month";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { formatDate, formatDuration, formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import type { AvailabilityDevice } from "#/orpc/availability/contract";
import { m } from "#/paraglide/messages";
import { DayLegend, DayStrip, formatShare } from "#/routes/availability/components/day-strip";
import { availabilityQuery, shownMonth } from "#/routes/availability/queries";
import { availabilitySearchSchema } from "#/routes/availability/search-params";

/*===== Route =====*/
// `/availability` (PLAN.md 8): each device's availability over a month of the reader's calendar, worst first, with a
// strip of its days, so a flaky switch and the day it went down stand out.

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

/** A month's name and year in the reader's calendar, from its first day. */
const monthName = (first: string) =>
  formatDate(new Date(`${first}T12:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" });

/*===== Page =====*/
function AvailabilityPage() {
  const search = Route.useSearch();
  const month = shownMonth(search.month);
  const { data } = useSuspenseQuery(availabilityQuery({ from: month.first, to: month.next }));
  const isCurrent = month.next > tehranToday();
  const name = monthName(month.first);

  return (
    <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-h1">{m.availability_title()}</h1>
        <p className="max-w-prose text-body-lg text-muted-foreground">{m.availability_intro()}</p>
      </div>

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
      <dl className="grid gap-4 sm:grid-cols-3">
        <Stat label={m.availability_overall()} value={data.overall === null ? "—" : formatShare(data.overall)} />
        <Stat label={m.availability_downtime()} value={formatDuration(data.downMs)} />
        <Stat label={m.availability_outages()} value={formatNumber(data.outages)} />
      </dl>

      {/*===== Devices =====*/}
      {data.devices.length === 0 ? (
        <p className="rounded-md border border-dashed p-6 text-body text-muted-foreground">
          {m.availability_no_devices()}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <DayLegend />
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full min-w-3xl text-body-sm">
              <caption className="sr-only">{m.availability_caption({ month: name })}</caption>
              <thead className="bg-muted/50 text-caption text-muted-foreground">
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
                {data.devices.map((entry) => (
                  <DeviceRow key={entry.id} entry={entry} days={month.days} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-md border p-4">
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className="text-h2 tabular-nums">{value}</dd>
    </div>
  );
}

function DeviceRow({ entry, days }: { entry: AvailabilityDevice; days: string[] }) {
  const watched = entry.availability !== null;
  return (
    <tr className="border-t align-middle">
      <th scope="row" className="px-4 py-2 text-start font-normal">
        <Link
          to="/devices/$deviceId"
          params={{ deviceId: String(entry.id) }}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <bdi dir="ltr">{entry.name}</bdi>
        </Link>
        <div className="text-caption text-muted-foreground">
          {DEVICE_KIND_LABEL[entry.kind]()} · {entry.buildingName}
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
        <DayStrip days={days} daily={entry.daily} />
      </td>
    </tr>
  );
}
