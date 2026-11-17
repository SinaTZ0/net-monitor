import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  FingerprintIcon,
  RefreshCwIcon,
  SaveOffIcon,
  TriangleAlertIcon,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { formatDate, formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { ArchiveDevice } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
// The config archive's switches (PLAN.md 3.5): when each one's config last changed, and whether the last fetch worked,
// so a switch the archive can't read stands out, and which switches have unsaved changes or a changed SSH key. Admins
// only.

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
  const failing = data.devices.filter((entry) => entry.error !== null).length;
  const unsaved = data.devices.filter((entry) => entry.unsaved === true).length;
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
        hint={m.configs_hint()}
        actions={
          <Button variant="outline" disabled={!data.configured || fetchAll.isPending} onClick={() => fetchAll.mutate()}>
            {fetchAll.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
            {m.configs_fetch_all()}
          </Button>
        }
      />

      {!data.configured && <NotConfigured />}
      {failing > 0 && (
        <p className="flex items-center gap-2 text-body-sm text-destructive">
          <CircleAlertIcon aria-hidden className="size-4 shrink-0" />
          {m.configs_failing({ count: formatNumber(failing) })}
        </p>
      )}
      {unsaved > 0 && (
        <p className="flex items-center gap-2 text-body-sm text-warning">
          <SaveOffIcon aria-hidden className="size-4 shrink-0" />
          {m.configs_unsaved_count({ count: formatNumber(unsaved) })}
        </p>
      )}

      {data.devices.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {m.configs_no_devices()}
        </p>
      ) : (
        <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
          <table className="w-full min-w-2xl text-body-sm">
            <caption className="sr-only">{m.configs_title()}</caption>
            <thead className="bg-muted text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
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
            <tbody>
              {data.devices.map((entry) => (
                <DeviceRow key={entry.id} entry={entry} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DeviceRow({ entry }: { entry: ArchiveDevice }) {
  return (
    <tr className="border-t align-top">
      <th scope="row" className="px-4 py-2 text-start font-normal">
        <Link
          to="/configs/$deviceId"
          params={{ deviceId: String(entry.id) }}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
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
      <td className="px-4 py-2 whitespace-nowrap">{formatNumber(entry.versionCount ?? 0)}</td>
      <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">
        {entry.lastChangeAt ? (
          <time dateTime={entry.lastChangeAt.toISOString()}>{formatDate(entry.lastChangeAt, dateTime)}</time>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-2">
        <FetchState entry={entry} />
      </td>
    </tr>
  );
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
  if (entry.error) {
    return (
      <div className="flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-destructive">
          <CircleAlertIcon aria-hidden className="size-4 shrink-0" />
          {m.configs_fetch_failed_at({ time: formatDate(entry.attemptedAt, dateTime) })}
        </span>
        <span dir="ltr" className="text-start text-caption text-muted-foreground">
          {entry.error}
        </span>
      </div>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-muted-foreground">
      <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />
      {m.configs_fetched_at({ time: formatDate(entry.attemptedAt, dateTime) })}
    </span>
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
