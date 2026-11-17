import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  FileCodeIcon,
  FingerprintIcon,
  RefreshCwIcon,
  SaveOffIcon,
  TriangleAlertIcon,
} from "lucide-react";

import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { describeApiFailure } from "#/lib/api-error";
import { formatDate, formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { cn } from "#/lib/utils";
import { orpc } from "#/orpc/client";
import type { ArchiveDevice } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";
import { FAILURE_TEXT, failureKind } from "#/routes/configs/fetch-failure";
import type { FailureKind } from "#/routes/configs/fetch-failure";

/*===== Route =====*/
// The config archive's switches (PLAN.md 3.5): when each one's config last changed, and whether the last fetch worked.
// What needs an admin comes first, one card per cause (a changed SSH key, each kind of failed fetch, unsaved changes),
// so twenty switches failing the same way read as one problem; the full list follows. Admins only.

/** Fetches run in the background (after a change, nightly): read again while the page is open. */
const devicesQuery = () => orpc.config.devices.queryOptions({ refetchInterval: 30_000 });

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/configs")({
  loader: ({ context }) => context.queryClient.ensureQueryData(devicesQuery()),
  head: (args) => pageMeta({ args, title: m.configs_title(), index: false }),
  component: ConfigsPage,
});

const dateTime = { dateStyle: "short", timeStyle: "short" } as const;

/*===== Page =====*/
function ConfigsPage() {
  const { data } = useSuspenseQuery(devicesQuery());
  const failures = data.devices.filter((entry) => entry.error !== null);
  const unsaved = data.devices.filter((entry) => entry.unsaved === true);
  const readFine = data.devices.filter((entry) => entry.attemptedAt !== null && entry.error === null).length;
  const issues = listIssues(data.devices);
  const queryClient = useQueryClient();
  const fetchAll = useMutation(
    orpc.config.fetchAll.mutationOptions({
      onSuccess: async ({ queued }) => {
        await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
        toast.add({ title: m.configs_fetch_all_queued({ count: formatNumber(queued) }), type: "success" });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.configs_failed() }).message ?? m.configs_failed(),
          type: "error",
        }),
    }),
  );

  return (
    <section className="mx-auto flex max-w-site flex-col gap-8 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_admin()}
        title={m.configs_title()}
        intro={m.configs_intro()}
        hint={data.devices.length > 0 ? m.configs_hint() : undefined}
        actions={
          data.devices.length > 0 && (
            <Button
              variant="outline"
              disabled={!data.configured || fetchAll.isPending}
              onClick={() => fetchAll.mutate()}
            >
              {fetchAll.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
              {m.configs_fetch_all()}
            </Button>
          )
        }
      />

      {!data.configured && <NotConfigured />}

      {data.devices.length === 0 ? (
        // The page is admins' only, so the panel always offers the add flow.
        <NoDevices
          icon={<FileCodeIcon />}
          title={m.configs_empty_title()}
          details={m.configs_empty_details()}
          isAdmin
        />
      ) : (
        <>
          {/*===== Summary =====*/}
          <ReadoutStrip>
            <Readout label={m.configs_readout_total()} value={formatNumber(data.devices.length)} tone="live" />
            <Readout
              label={m.configs_readout_ok()}
              value={formatNumber(readFine)}
              tone={readFine > 0 ? "success" : "default"}
            />
            <Readout
              label={m.configs_readout_failing()}
              value={formatNumber(failures.length)}
              tone={failures.length > 0 ? "destructive" : "default"}
            />
            <Readout
              label={m.configs_badge_unsaved()}
              value={formatNumber(unsaved.length)}
              tone={unsaved.length > 0 ? "warning" : "default"}
            />
          </ReadoutStrip>

          {/*===== Needs Attention =====*/}
          {issues.length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="text-h3">{m.configs_attention_title()}</h2>
              <ul className="grid gap-3 lg:grid-cols-2">
                {issues.map((issue) => (
                  <IssueCard key={issue.key} issue={issue} />
                ))}
              </ul>
            </section>
          )}

          {/*===== All Switches =====*/}
          <section className="flex flex-col gap-3">
            <h2 className="text-h3">{m.configs_all_title()}</h2>
            {/* A table from `sm` up; on a phone each switch is a card of its own, its cells labelled in place, where four
                columns only fit by scrolling sideways. */}
            <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
              <table className="w-full text-body-sm max-sm:block sm:min-w-2xl">
                <caption className="sr-only">{m.configs_title()}</caption>
                <thead className="bg-muted text-kicker text-muted-foreground max-sm:hidden ltr:tracking-wider ltr:uppercase">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-start font-medium">
                      {m.configs_col_device()}
                    </th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">
                      {m.configs_col_versions()}
                    </th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">
                      {m.configs_col_changed()}
                    </th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">
                      {m.configs_col_fetch()}
                    </th>
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {data.devices.map((entry) => (
                    <DeviceRow key={entry.id} entry={entry} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </section>
  );
}

/*===== Issues =====*/
// What needs an admin, one card per cause rather than one line per switch: a changed SSH key (the archive stopped
// reading it), each kind of failed fetch, and unsaved changes.

type Issue = {
  key: string;
  tone: "destructive" | "warning";
  icon: ReactNode;
  title: string;
  hint: string;
  devices: ArchiveDevice[];
  /** The SSH client's own words, as it wrote them, for whoever debugs. */
  raw?: string[];
};

/** The page's issues, worst first: changed keys, then failures by how many switches they hit, then unsaved ones. */
function listIssues(devices: ArchiveDevice[]): Issue[] {
  const issues: Issue[] = [];
  const keyChanged = devices.filter((entry) => entry.hostKeyChanged);
  if (keyChanged.length > 0) {
    issues.push({
      key: "host-key",
      tone: "destructive",
      icon: <FingerprintIcon />,
      title: m.configs_badge_host_key(),
      hint: m.configs_issue_host_key_hint(),
      devices: keyChanged,
    });
  }

  // A changed key is its own card, though its fetch failed too.
  const byKind = new Map<FailureKind, ArchiveDevice[]>();
  for (const entry of devices) {
    if (entry.error === null || entry.hostKeyChanged) continue;
    const kind = failureKind(entry.error);
    byKind.set(kind, [...(byKind.get(kind) ?? []), entry]);
  }
  const failures = [...byKind].toSorted(([, a], [, b]) => b.length - a.length);
  for (const [kind, entries] of failures) {
    issues.push({
      key: `failure-${kind}`,
      tone: "destructive",
      icon: <CircleAlertIcon />,
      title: FAILURE_TEXT[kind].title(),
      hint: FAILURE_TEXT[kind].hint(),
      devices: entries,
      raw: [...new Set(entries.map((entry) => entry.error!))],
    });
  }

  const unsaved = devices.filter((entry) => entry.unsaved === true);
  if (unsaved.length > 0) {
    issues.push({
      key: "unsaved",
      tone: "warning",
      icon: <SaveOffIcon />,
      title: m.configs_unsaved_title(),
      hint: m.configs_issue_unsaved_hint(),
      devices: unsaved,
    });
  }
  return issues;
}

const ISSUE_TONES = {
  destructive: { edge: "border-s-destructive", tile: "bg-destructive-surface text-destructive" },
  warning: { edge: "border-s-warning", tile: "bg-warning-surface text-warning" },
} as const;

/** The SSH client's distinct messages shown under a card; the rest are only counted. */
const RAW_SHOWN = 3;

function IssueCard({ issue }: { issue: Issue }) {
  const tone = ISSUE_TONES[issue.tone];
  return (
    <li className={cn("flex flex-col gap-3 rounded-lg border-s-4 bg-card p-4 shadow-sm ring-1 ring-border", tone.edge)}>
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={cn("grid size-9 shrink-0 place-items-center rounded-md [&_svg]:size-4.5", tone.tile)}
        >
          {issue.icon}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-body font-semibold">
            {issue.title}
            <span className="text-caption font-normal text-muted-foreground">
              {m.configs_issue_count({ count: issue.devices.length })}
            </span>
          </h3>
          <p className="text-caption text-muted-foreground">{issue.hint}</p>
        </div>
      </div>

      <ul className="flex flex-wrap gap-1.5">
        {issue.devices.map((entry) => (
          <li key={entry.id}>
            <Link
              to="/configs/$deviceId"
              params={{ deviceId: String(entry.id) }}
              title={entry.error ?? undefined}
              className="flex rounded-md border px-2 py-0.5 text-caption text-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <bdi dir="ltr" className="font-mono">
                {entry.name}
              </bdi>
            </Link>
          </li>
        ))}
      </ul>

      {issue.raw && (
        <p dir="ltr" className="border-t pt-2 text-start font-mono text-caption break-words text-muted-foreground">
          {issue.raw.slice(0, RAW_SHOWN).join(" · ")}
          {issue.raw.length > RAW_SHOWN && ` · +${issue.raw.length - RAW_SHOWN}`}
        </p>
      )}
    </li>
  );
}

/*===== All Switches =====*/
function DeviceRow({ entry }: { entry: ArchiveDevice }) {
  return (
    <tr className="align-top not-first:border-t max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-4 max-sm:gap-y-2 max-sm:px-4 max-sm:py-3 sm:border-t">
      <th scope="row" className="text-start font-normal max-sm:col-span-2 sm:px-4 sm:py-2">
        <Link
          to="/configs/$deviceId"
          params={{ deviceId: String(entry.id) }}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
        >
          <bdi dir="ltr">{entry.name}</bdi>
        </Link>
        <div className="text-caption text-muted-foreground">
          {entry.buildingName ?? m.device_no_building()} · <bdi dir="ltr">{entry.mgmtIp}</bdi>
        </div>
        {(entry.unsaved || entry.hostKeyChanged) && (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {entry.hostKeyChanged && (
              <Badge variant="destructive">
                <FingerprintIcon aria-hidden />
                {m.configs_badge_host_key()}
              </Badge>
            )}
            {entry.unsaved && (
              <Badge variant="warning">
                <SaveOffIcon aria-hidden />
                {m.configs_badge_unsaved()}
              </Badge>
            )}
          </div>
        )}
      </th>
      <td className="whitespace-nowrap sm:px-4 sm:py-2">
        <CellLabel>{m.configs_col_versions()}</CellLabel>
        {formatNumber(entry.versionCount ?? 0)}
      </td>
      <td className="whitespace-nowrap text-muted-foreground sm:px-4 sm:py-2">
        <CellLabel>{m.configs_col_changed()}</CellLabel>
        {entry.lastChangeAt ? (
          <time dateTime={entry.lastChangeAt.toISOString()}>{formatDate(entry.lastChangeAt, dateTime)}</time>
        ) : (
          "—"
        )}
      </td>
      <td className="max-sm:col-span-2 sm:px-4 sm:py-2">
        <CellLabel>{m.configs_col_fetch()}</CellLabel>
        <FetchState entry={entry} />
      </td>
    </tr>
  );
}

/** A cell's column name, written above it on a phone, where the table's head is hidden. */
function CellLabel({ children }: { children: ReactNode }) {
  return <span className="mb-0.5 block text-kicker text-muted-foreground sm:hidden">{children}</span>;
}

/** The last fetch: when it worked, or why it didn't. */
function FetchState({ entry }: { entry: ArchiveDevice }) {
  if (!entry.attemptedAt) {
    return (
      <span className="text-muted-foreground">
        {entry.sshEnabled ? m.configs_never_fetched() : m.configs_ssh_off()}
      </span>
    );
  }
  // Two short lines: what happened (the cause's name, said in full once in "Needs attention"), then when. The SSH
  // client's own words are on hover.
  const failed = entry.error !== null;
  return (
    <div className="flex flex-col gap-0.5" title={entry.error ?? undefined}>
      <span className={cn("flex items-center gap-1.5", failed ? "text-destructive" : "text-foreground")}>
        {failed ? (
          <CircleAlertIcon aria-hidden className="size-4 shrink-0" />
        ) : (
          <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />
        )}
        {failed ? FAILURE_TEXT[failureKind(entry.error!)].title() : m.configs_readout_ok()}
      </span>
      <time
        dateTime={entry.attemptedAt.toISOString()}
        className="ps-5.5 text-caption text-muted-foreground tabular-nums"
      >
        {formatDate(entry.attemptedAt, dateTime)}
      </time>
    </div>
  );
}

/** The archive has no account to sign in to the switches with. */
function NotConfigured() {
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{m.configs_off_title()}</AlertTitle>
      <AlertDescription>{m.configs_off_body()}</AlertDescription>
    </Alert>
  );
}
