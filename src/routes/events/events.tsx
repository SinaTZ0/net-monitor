import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { DownloadIcon, ScrollTextIcon, SearchXIcon, XIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#/components/primitive/empty/empty";
import { toast } from "#/components/primitive/toast/toast";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatNumber } from "#/lib/locale";
import { downloadText } from "#/lib/download";
import { pageMeta } from "#/lib/seo";
import { client, orpc } from "#/orpc/client";
import { EVENT_EXPORT_LIMIT } from "#/orpc/event/contract";
import { m } from "#/paraglide/messages";
import { EventFiltersBar } from "#/routes/events/components/event-filters";
import { EventTable } from "#/routes/events/components/event-table";
import { eventsCsv } from "#/routes/events/csv";
import { eventsSearchSchema, toFilters } from "#/routes/events/search-params";
import type { EventsSearch } from "#/routes/events/search-params";

/*===== Route =====*/
// The audit log (PLAN.md 3.7): logins, configuration changes, outages and port changes, newest first, with filters in
// the URL and a CSV export of what the filters match.

/** The newest page is read again this often, so a login shows up without a reload. */
const REFRESH_MS = 15_000;

const listQuery = (search: EventsSearch) =>
  orpc.event.list.queryOptions({
    input: { ...toFilters(search), before: search.before },
    refetchInterval: search.before ? false : REFRESH_MS,
  });

export const Route = createFileRoute("/_site-layout/_app-layout/events")({
  validateSearch: eventsSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(listQuery(deps)),
      context.queryClient.ensureQueryData(orpc.device.list.queryOptions()),
    ]);
  },
  head: (args) => pageMeta({ args, title: m.events_title(), index: false }),
  component: EventsPage,
});

/*===== Page =====*/
function EventsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  // When the page was read is its "today": the server and the browser agree on it.
  const { data: page, dataUpdatedAt } = useSuspenseQuery(listQuery(search));
  const { data: devices = [] } = useQuery(orpc.device.list.queryOptions());
  const [exporting, setExporting] = useState(false);
  const filtered = Object.entries(toFilters(search)).some(([, value]) => value !== undefined);
  // Nothing logged at all: no filters or export to offer, only what will show here.
  const blank = page.events.length === 0 && !filtered && !search.before;

  /** A filter change starts again from the newest page. */
  const setFilters = useCallback(
    (patch: Partial<EventsSearch>) =>
      void navigate({ search: (prev) => ({ ...prev, ...patch, before: undefined }), replace: true }),
    [navigate],
  );

  async function exportCsv() {
    setExporting(true);
    try {
      const result = await client.event.export(toFilters(search));
      const day = new Date().toISOString().slice(0, 10);
      downloadText({ text: eventsCsv(result.events), filename: `events-${day}.csv`, type: "text/csv;charset=utf-8" });
      if (result.truncated) {
        toast.add({ title: m.events_export_truncated({ count: formatNumber(EVENT_EXPORT_LIMIT) }), type: "warning" });
      }
    } catch (error) {
      toast.add({
        title: describeApiFailure({ error, fallback: m.events_export_failed() }).message ?? m.events_export_failed(),
        type: "error",
      });
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      {/*===== Header =====*/}
      <PageHeader
        kicker={m.section_monitor()}
        title={m.events_title()}
        intro={m.events_intro()}
        hint={blank ? undefined : m.events_hint()}
        actions={
          !blank && (
            <Button variant="outline" disabled={exporting} onClick={() => void exportCsv()}>
              <DownloadIcon data-icon="inline-start" />
              {m.events_export()}
            </Button>
          )
        }
      />

      {!blank && <EventFiltersBar search={search} devices={devices} onChange={setFilters} />}

      {/*===== Log =====*/}
      {blank ? (
        devices.length === 0 ? (
          <NoDevices
            icon={<ScrollTextIcon />}
            title={m.events_empty_title()}
            details={m.events_empty_details()}
            isAdmin={isAdmin}
          />
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyMedia>
                <ScrollTextIcon />
              </EmptyMedia>
              <EmptyTitle>{m.events_empty_title()}</EmptyTitle>
              <EmptyDescription>{m.events_empty_details()}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )
      ) : page.events.length === 0 ? (
        <Empty size="inline">
          <EmptyHeader>
            <EmptyMedia>
              <SearchXIcon />
            </EmptyMedia>
            <EmptyTitle>{m.events_empty_filtered()}</EmptyTitle>
          </EmptyHeader>
          {filtered && (
            <EmptyContent>
              <Button
                variant="outline"
                onClick={() =>
                  setFilters({
                    type: undefined,
                    device: undefined,
                    user: undefined,
                    ip: undefined,
                    from: undefined,
                    to: undefined,
                    hideSystem: undefined,
                  })
                }
              >
                <XIcon data-icon="inline-start" />
                {m.events_filter_clear()}
              </Button>
            </EmptyContent>
          )}
        </Empty>
      ) : (
        <EventTable events={page.events} isAdmin={isAdmin} now={dataUpdatedAt} />
      )}

      {/*------ Pages ------*/}
      {(search.before || page.nextBefore) && (
        <nav aria-label={m.events_pages_label()} className="flex justify-between gap-3">
          {search.before ? (
            <Link
              to="/events"
              search={{ ...search, before: undefined }}
              className={buttonVariants({ variant: "outline" })}
            >
              {m.events_newest()}
            </Link>
          ) : (
            <span />
          )}
          {page.nextBefore && (
            <Link
              to="/events"
              search={{ ...search, before: page.nextBefore ?? undefined }}
              className={buttonVariants({ variant: "outline" })}
            >
              {m.events_older()}
            </Link>
          )}
        </nav>
      )}
    </section>
  );
}
