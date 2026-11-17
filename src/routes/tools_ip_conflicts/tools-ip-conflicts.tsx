import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheckBigIcon, RefreshCwIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDuration } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { ConflictList, ConflictWindowDays } from "#/orpc/conflict/contract";
import { CONFLICT_RETURN_MINUTES } from "#/orpc/conflict/flips";
import { HOST_ARP_EVERY_MINUTES } from "#/orpc/host/contract";
import { m } from "#/paraglide/messages";
import { ConflictCard } from "#/routes/tools_ip_conflicts/components/conflict-card";
import { TakenCard } from "#/routes/tools_ip_conflicts/components/taken-card";
import { listQuery } from "#/routes/tools_ip_conflicts/queries";
import { conflictSearchSchema } from "#/routes/tools_ip_conflicts/search-params";

/*===== Route =====*/
// `/tools/ip-conflicts` (PLAN.md 3.12, item 4): two machines with one IP. The cores' ARP tables, read every 5 minutes,
// show an IP flip-flopping between MACs; the switches' syslog shows their own address taken. Each machine comes with
// the switch port it is plugged into. Conflicts going on now first, in the warning tone; known ones folded.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/ip-conflicts")({
  validateSearch: conflictSearchSchema,
  loaderDeps: ({ search }) => ({ days: search.days ?? 1 }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(listQuery(deps.days)),
  head: (args) => pageMeta({ args, title: m.ipc_title(), description: m.ipc_description(), index: false }),
  component: IpConflictsPage,
});

const WINDOWS: { days: ConflictWindowDays; label: () => string }[] = [
  { days: 1, label: m.loop_window_day },
  { days: 7, label: m.loop_window_week },
];

/*===== Page =====*/
function IpConflictsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const days = search.days ?? 1;
  const { data } = useSuspenseQuery(listQuery(days));
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  const open = data.conflicts.filter((entry) => !entry.note);
  const known = data.conflicts.filter((entry) => entry.note);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.ipc_title()}
        intro={m.ipc_intro()}
        hint={m.ipc_hint({ minutes: HOST_ARP_EVERY_MINUTES, returnMinutes: CONFLICT_RETURN_MINUTES })}
      />

      {!data.accountSet && (
        <Alert variant="warning">
          <AlertTitle>{m.host_no_account_title()}</AlertTitle>
          <AlertDescription>{m.ipc_no_account_details()}</AlertDescription>
        </Alert>
      )}

      {/*===== Period =====*/}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2">
          <Kicker>{m.loop_window_legend()}</Kicker>
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          {WINDOWS.map((entry) => (
            <Button
              key={entry.days}
              variant="outline"
              aria-pressed={entry.days === days}
              onClick={() => void navigate({ search: entry.days === 1 ? {} : { days: entry.days }, replace: true })}
            >
              {entry.label()}
            </Button>
          ))}
        </div>
      </fieldset>

      <ArpStatus data={data} />

      {/* The lists change as the page polls: a conflict appearing is announced. */}
      <div className="flex flex-col gap-6" aria-live="polite">
        {/*===== ARP Conflicts =====*/}
        <section className="flex flex-col gap-3" aria-labelledby="ipc-conflicts">
          <h2 id="ipc-conflicts">
            <Kicker>{m.ipc_conflicts_title({ count: open.length })}</Kicker>
          </h2>
          {open.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {open.map((entry) => (
                <li key={`${entry.coreId} ${entry.ip}`}>
                  <ConflictCard entry={entry} now={data.now} canNote={isAdmin} />
                </li>
              ))}
            </ul>
          ) : data.arp.cores === 0 || data.arp.readAt === null ? (
            <p className="text-body-sm text-muted-foreground">{m.ipc_conflicts_unread()}</p>
          ) : (
            <Empty size="inline" tone="success">
              <EmptyHeader>
                <EmptyMedia>
                  <CircleCheckBigIcon />
                </EmptyMedia>
                <EmptyTitle as="h3">{days === 1 ? m.ipc_none_day() : m.ipc_none_week()}</EmptyTitle>
                <EmptyDescription>{m.ipc_none_details()}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </section>

        {/*===== Known =====*/}
        {/* Folded: an admin said why these are expected, and they no longer alert. */}
        {known.length > 0 && (
          <details className="group rounded-lg bg-card ring-1 ring-border">
            <summary className="flex min-h-11 cursor-pointer flex-col justify-center px-4 py-2 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
              <span>{m.ipc_known_title({ count: known.length })}</span>
              <span className="text-muted-foreground">{m.ipc_known_details()}</span>
            </summary>
            <ul className="flex flex-col gap-3 px-3 pb-3">
              {known.map((entry) => (
                <li key={`${entry.coreId} ${entry.ip}`}>
                  <ConflictCard entry={entry} now={data.now} canNote={isAdmin} />
                </li>
              ))}
            </ul>
          </details>
        )}

        {/*===== Switch Addresses Taken =====*/}
        <section className="flex flex-col gap-3" aria-labelledby="ipc-taken">
          <div className="flex flex-col gap-1">
            <h2 id="ipc-taken">
              <Kicker>{m.ipc_taken_title({ count: data.taken.length })}</Kicker>
            </h2>
            <p className="text-body-sm text-muted-foreground">{m.ipc_taken_details()}</p>
          </div>
          {data.taken.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">
              {days === 1 ? m.ipc_taken_none_day() : m.ipc_taken_none_week()}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {data.taken.map((entry) => (
                <li key={`${entry.deviceId ?? entry.deviceName} ${entry.ip} ${entry.mac}`}>
                  <TakenCard entry={entry} now={data.now} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}

/*===== ARP Status =====*/
// How fresh the first half can be: when the cores' ARP tables were last read, a core that failed, and "Read now" for
// whoever has just moved a machine and wants to see the flipping stop. With no core to read, only syslog speaks.

function ArpStatus({ data }: { data: ConflictList }) {
  const queryClient = useQueryClient();
  const read = useMutation(
    orpc.host.read.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.conflict.list.key() });
        toast.add({ title: m.host_read_queued(), type: "success" });
      },
      onError: (error) => {
        toast.add({
          title: describeApiFailure({ error, fallback: m.host_read_failed() }).message ?? m.host_read_failed(),
          type: "error",
        });
      },
    }),
  );
  const { arp } = data;
  const busy = read.isPending || arp.reading;

  if (arp.cores === 0) {
    return (
      <Alert variant="info">
        <AlertTitle>{m.ipc_no_core_title()}</AlertTitle>
        <AlertDescription>{m.ipc_no_core_details()}</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border sm:flex-row sm:items-center sm:justify-between">
      <p className="flex min-w-0 flex-col text-body-sm" aria-live="polite">
        {arp.reading ? (
          <span className="flex items-center gap-2">
            <Spinner aria-hidden />
            {m.ipc_reading()}
          </span>
        ) : arp.readAt === null ? (
          <span>{m.host_status_arp_never()}</span>
        ) : (
          <>
            <span>{m.host_status_arp({ ago: formatDuration(data.now.getTime() - arp.readAt.getTime()) })}</span>
            <span className="text-muted-foreground">{m.ipc_cores({ count: arp.cores })}</span>
          </>
        )}
        {arp.failed && (
          <span className="text-destructive">
            <bdi dir="ltr">{arp.failed.name}</bdi>
            {": "}
            <span dir="auto">{arp.failed.error}</span>
          </span>
        )}
      </p>
      <Button
        variant="outline"
        className="w-full sm:w-fit"
        disabled={busy || !data.accountSet}
        onClick={() => read.mutate({ arp: true })}
      >
        {busy ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
        {m.host_read_arp()}
      </Button>
    </div>
  );
}
