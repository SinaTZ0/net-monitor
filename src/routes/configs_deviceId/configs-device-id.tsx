import { keepPreviousData, useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import {
  ArrowRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  DownloadIcon,
  FingerprintIcon,
  RefreshCwIcon,
  SaveOffIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { toast } from "#/components/primitive/toast/toast";
import { NotFoundPage } from "#/components/shared/not-found-page/not-found-page";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { describeApiFailure } from "#/lib/api-error";
import { downloadText } from "#/lib/download";
import { formatDate, formatNumber } from "#/lib/locale";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import { client, orpc } from "#/orpc/client";
import type { ConfigChange, ConfigOverview, ConfigVersionItem } from "#/orpc/config/contract";
import { m } from "#/paraglide/messages";
import { DiffView } from "#/routes/configs_deviceId/components/diff-view";
import { changeAuthor, LineCounts, VersionList } from "#/routes/configs_deviceId/components/version-list";
import { VersionOnDate } from "#/routes/configs_deviceId/components/version-on-date";
import { configDiffQuery, configOverviewQuery } from "#/routes/configs_deviceId/queries";
import { configSearchSchema } from "#/routes/configs_deviceId/search-params";
import type { ConfigSearch } from "#/routes/configs_deviceId/search-params";

/*===== Route =====*/
// One switch's config history (PLAN.md 3.5, 3.7): its versions, the diff of any version against the one before it (or
// any other), the changes each holds and who made them, a download, and "fetch now". The change notification links
// here with `?event=`, which opens the version holding that change; the unsaved-changes one with `?from=startup`, which
// compares the latest version with the saved startup-config. A switch whose SSH key changed is trusted again here.
// Admins only.

function parseDeviceId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** The version shown: the one asked for, else the one holding the linked change, else the latest. */
function shownVersionId(overview: ConfigOverview, search: ConfigSearch): number | null {
  if (search.to !== undefined && overview.versions.some((version) => version.id === search.to)) return search.to;
  return overview.eventVersionId ?? overview.versions[0]?.id ?? null;
}

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/configs/$deviceId")({
  validateSearch: configSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, params, deps }) => {
    const deviceId = parseDeviceId(params.deviceId);
    if (deviceId === null) throw notFound();
    const overview = await orNotFound(
      context.queryClient.ensureQueryData(configOverviewQuery({ deviceId, eventId: deps.event })),
    );
    const to = shownVersionId(overview, deps);
    if (to !== null) {
      await context.queryClient
        .ensureQueryData(configDiffQuery({ deviceId, to, from: deps.from, full: deps.full ?? false, reveal: false }))
        .catch(() => {});
    }
    return { deviceName: overview.device.name };
  },
  head: (args) =>
    pageMeta({
      args,
      title: args.loaderData ? m.configs_device_title({ device: args.loaderData.deviceName }) : undefined,
      index: false,
    }),
  component: ConfigPage,
  notFoundComponent: NotFoundPage,
});

const dateTime = { dateStyle: "medium", timeStyle: "short" } as const;

const failureText = (error: unknown) =>
  describeApiFailure({ error, fallback: m.configs_failed() }).message ?? m.configs_failed();

/*===== Page =====*/
function ConfigPage() {
  const deviceId = parseDeviceId(Route.useParams().deviceId)!;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const { data: overview } = useSuspenseQuery(configOverviewQuery({ deviceId, eventId: search.event }));
  const [reveal, setReveal] = useState(false);
  const { device } = overview;

  const toId = shownVersionId(overview, search);
  const shown = overview.versions.find((version) => version.id === toId) ?? null;
  const diff = useQuery({
    ...configDiffQuery({ deviceId, to: toId ?? 0, from: search.from, full: search.full ?? false, reveal }),
    enabled: toId !== null,
    placeholderData: keepPreviousData,
  });
  // The linked change hasn't been fetched yet: its version doesn't exist for another minute or two.
  const eventPending = search.event !== undefined && overview.eventVersionId === null;

  /*------ Fetch Now ------*/
  const fetchNow = useMutation(
    orpc.config.fetchNow.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
        if (result.outcome === "stored") {
          toast.add({ title: m.configs_fetch_stored(), type: "success" });
          void navigate({ search: { to: result.versionId } });
        } else {
          toast.add({ title: m.configs_fetch_unchanged(), type: "info" });
        }
      },
      onError: async (error) => {
        await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
        // The reason is the SSH client's, in English (`connect ECONNREFUSED …`), as the switch list shows it too.
        toast.add({ title: m.configs_fetch_failed_toast(), description: failureText(error), type: "error" });
      },
    }),
  );

  /*------ Download ------*/
  const [downloading, setDownloading] = useState(false);
  async function download(version: ConfigVersionItem) {
    setDownloading(true);
    try {
      const text = await client.config.text({ versionId: version.id, reveal });
      // Latin digits and no colons, so the name sorts and works on every system.
      const stamp = version.fetchedAt.toISOString().slice(0, 16).replace("T", "-").replace(":", "");
      downloadText({
        text: text.content,
        filename: `${text.deviceName}-${stamp}.txt`,
        type: "text/plain;charset=utf-8",
      });
    } catch (error) {
      toast.add({ title: failureText(error), type: "error" });
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-site flex-col gap-8 px-4 py-8 sm:px-6">
      {/*===== Header =====*/}
      <div className="flex flex-col gap-3">
        <Link
          to="/configs"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
        >
          <ArrowRightIcon className="size-4 ltr:rotate-180" />
          {m.configs_back()}
        </Link>
        <PageHeader
          kicker={m.nav_configs()}
          title={m.configs_device_title({ device: device.name })}
          actions={
            <Button
              variant="highlight"
              disabled={!overview.configured || fetchNow.isPending}
              onClick={() => fetchNow.mutate({ deviceId })}
            >
              {fetchNow.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
              {fetchNow.isPending ? m.configs_fetching() : m.configs_fetch_now()}
            </Button>
          }
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
          <bdi dir="ltr" className="font-mono">
            {device.mgmtIp}
          </bdi>
          <Link
            to="/devices/$deviceId"
            params={{ deviceId: String(device.id) }}
            className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
          >
            {m.configs_device_page()}
          </Link>
          <FetchStatus overview={overview} />
          {overview.status?.hostKey && (
            <span className="flex flex-wrap items-center gap-1.5">
              {m.configs_host_key_label()}
              <bdi dir="ltr" className="font-mono text-caption break-all">
                {overview.status.hostKey}
              </bdi>
            </span>
          )}
        </div>
      </div>

      {!overview.configured && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.configs_off_title()}</AlertTitle>
          <AlertDescription>{m.configs_off_body()}</AlertDescription>
        </Alert>
      )}
      {eventPending && (
        <Alert variant="info">
          <ClockIcon />
          <AlertTitle>{m.configs_event_pending_title()}</AlertTitle>
          <AlertDescription>{m.configs_event_pending_body()}</AlertDescription>
        </Alert>
      )}
      {overview.pending.length > 0 && !eventPending && (
        <Alert variant="info">
          <ClockIcon />
          <AlertTitle>{m.configs_pending_title({ count: formatNumber(overview.pending.length) })}</AlertTitle>
          <AlertDescription>{m.configs_pending_body()}</AlertDescription>
        </Alert>
      )}

      {overview.status?.offeredHostKey && (
        <HostKeyAlert
          deviceId={deviceId}
          pinned={overview.status.hostKey}
          offered={overview.status.offeredHostKey}
          onTrusted={() => fetchNow.mutate({ deviceId })}
        />
      )}
      {overview.status?.unsaved && (
        <Alert variant="warning">
          <SaveOffIcon />
          <AlertTitle>{m.configs_unsaved_title()}</AlertTitle>
          <AlertDescription>
            <p>
              {m.configs_unsaved_body({
                added: formatNumber(overview.status.unsaved.added),
                removed: formatNumber(overview.status.unsaved.removed),
              })}
            </p>
            {search.from !== "startup" && (
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() =>
                  void navigate({ search: (prev) => ({ ...prev, to: undefined, event: undefined, from: "startup" }) })
                }
              >
                {m.configs_unsaved_show()}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {overview.versions.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {m.configs_no_versions()}
        </p>
      ) : (
        <div className="flex flex-col items-start gap-6 lg:flex-row">
          {/*===== Versions =====*/}
          <section className="flex w-full flex-col gap-3 lg:w-80 lg:shrink-0" aria-labelledby="versions-title">
            <h2 id="versions-title" className="text-h4">
              {m.configs_versions_title()}
            </h2>
            <VersionOnDate
              versions={overview.versions}
              onPick={(versionId) =>
                void navigate({ search: (prev) => ({ ...prev, to: versionId, from: undefined, event: undefined }) })
              }
            />
            <VersionList
              deviceId={deviceId}
              versions={overview.versions}
              selectedId={toId}
              full={search.full}
              checkedAt={overview.status?.succeededAt ?? null}
            />
          </section>

          {/*===== Diff =====*/}
          {shown && (
            <section className="flex w-full min-w-0 flex-1 flex-col gap-4" aria-labelledby="diff-title">
              <div className="flex flex-col gap-1">
                <h2 id="diff-title" className="text-h4">
                  {m.configs_version_of({ time: formatDate(shown.fetchedAt, dateTime) })}
                </h2>
                <p className="flex flex-wrap items-center gap-x-3 text-body-sm text-muted-foreground">
                  {diff.data?.from
                    ? diff.data.from.kind === "startup"
                      ? m.configs_compared_with_startup({ time: formatDate(diff.data.from.fetchedAt, dateTime) })
                      : m.configs_compared_with({ time: formatDate(diff.data.from.fetchedAt, dateTime) })
                    : diff.data && m.configs_whole_first()}
                  {diff.data?.from && <LineCounts added={diff.data.added} removed={diff.data.removed} />}
                </p>
              </div>

              {shown.changes.length > 0 && <Changes changes={shown.changes} />}

              <DiffControls
                overview={overview}
                shown={shown}
                search={search}
                reveal={reveal}
                onReveal={setReveal}
                downloading={downloading}
                onDownload={() => void download(shown)}
              />

              {diff.isError ? (
                <p className="text-body-sm text-destructive">{failureText(diff.error)}</p>
              ) : diff.data ? (
                <div className={diff.isPlaceholderData ? "opacity-60" : undefined}>
                  <DiffView diff={diff.data} />
                </div>
              ) : (
                <Spinner />
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/*===== Fetch Status =====*/
function FetchStatus({ overview }: { overview: ConfigOverview }) {
  const { status } = overview;
  if (!status) return <span>{m.configs_never_fetched()}</span>;
  if (status.error) {
    return (
      <span className="flex flex-wrap items-center gap-1.5 text-destructive">
        <CircleAlertIcon aria-hidden className="size-4 shrink-0" />
        {m.configs_fetch_failed_at({ time: formatDate(status.attemptedAt, dateTime) })}
        <bdi dir="ltr" className="text-caption">
          {status.error}
        </bdi>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5">
      <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />
      {m.configs_fetched_at({ time: formatDate(status.attemptedAt, dateTime) })}
    </span>
  );
}

/*===== Host Key =====*/
/** The switch offered another SSH key than the pinned one: both keys, and the button that trusts the new one. */
function HostKeyAlert({
  deviceId,
  pinned,
  offered,
  onTrusted,
}: {
  deviceId: number;
  pinned: string | null;
  offered: string;
  onTrusted: () => void;
}) {
  const queryClient = useQueryClient();
  const trust = useMutation(
    orpc.config.trustHostKey.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.config.key() });
        toast.add({ title: m.configs_host_key_trusted(), type: "success" });
        // Read the switch with its new key at once, so the page shows whether it works.
        onTrusted();
      },
      onError: (error) => toast.add({ title: failureText(error), type: "error" }),
    }),
  );
  const keys = [
    ...(pinned ? [{ label: m.configs_host_key_pinned(), key: pinned }] : []),
    { label: m.configs_host_key_offered(), key: offered },
  ];

  return (
    <Alert variant="destructive">
      <FingerprintIcon />
      <AlertTitle>{m.configs_host_key_title()}</AlertTitle>
      <AlertDescription>
        <p>{m.configs_host_key_body()}</p>
        <dl className="flex flex-col gap-1">
          {keys.map(({ label, key }) => (
            <div key={label} className="flex flex-wrap items-baseline gap-x-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd>
                <bdi dir="ltr" className="font-mono text-caption break-all">
                  {key}
                </bdi>
              </dd>
            </div>
          ))}
        </dl>
        <Button
          size="sm"
          variant="outline"
          className="mt-3"
          disabled={trust.isPending}
          onClick={() => trust.mutate({ deviceId })}
        >
          {trust.isPending && <Spinner data-icon="inline-start" />}
          {m.configs_host_key_trust()}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/*===== Changes =====*/
/** The recorded changes a version is the first to hold: who, when, and the commands they typed. */
function Changes({ changes }: { changes: ConfigChange[] }) {
  return (
    <ul className="flex flex-col gap-2 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border">
      {changes.map((change) => (
        <li key={change.eventId} className="flex flex-col gap-1 text-body-sm">
          <span className="flex flex-wrap items-baseline gap-x-3">
            <span className={change.unlogged ? "text-warning" : "font-medium"}>{changeAuthor(change)}</span>
            <time dateTime={change.at.toISOString()} className="text-caption text-muted-foreground">
              {formatDate(change.at, dateTime)}
            </time>
          </span>
          {change.commands.length > 0 && (
            <pre
              dir="ltr"
              className="rounded-sm bg-muted p-2 text-start font-mono text-caption whitespace-pre-wrap text-foreground"
            >
              {change.commands.join("\n")}
            </pre>
          )}
        </li>
      ))}
    </ul>
  );
}

/*===== Controls =====*/
const PREVIOUS = "previous";
const STARTUP = "startup";

function DiffControls({
  overview,
  shown,
  search,
  reveal,
  onReveal,
  downloading,
  onDownload,
}: {
  overview: ConfigOverview;
  shown: ConfigVersionItem;
  search: ConfigSearch;
  reveal: boolean;
  onReveal: (reveal: boolean) => void;
  downloading: boolean;
  onDownload: () => void;
}) {
  const navigate = Route.useNavigate();
  const others = overview.versions.filter((version) => version.id !== shown.id);
  // The startup-config is offered while it differs from the running-config, or when a link asked for it.
  const withStartup = overview.status?.unsaved != null || search.from === STARTUP;
  const items = [
    { value: PREVIOUS, label: m.configs_compare_previous() },
    ...(withStartup ? [{ value: STARTUP, label: m.configs_compare_startup() }] : []),
    ...others.map((version) => ({ value: String(version.id), label: formatDate(version.fetchedAt, dateTime) })),
  ];
  const compareValue =
    search.from === STARTUP
      ? STARTUP
      : search.from !== undefined && others.some((v) => v.id === search.from)
        ? String(search.from)
        : PREVIOUS;

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div className="flex items-center gap-2">
        <label htmlFor="compare-with" className="text-body-sm text-muted-foreground">
          {m.configs_compare_with()}
        </label>
        <Select
          items={items}
          value={compareValue}
          onValueChange={(value) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                to: shown.id,
                from: value === null || value === PREVIOUS ? undefined : value === STARTUP ? STARTUP : Number(value),
              }),
              replace: true,
            })
          }
        >
          <SelectTrigger id="compare-with" size="sm" className="min-w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id="diff-full"
          size="sm"
          checked={search.full ?? false}
          onCheckedChange={(full) =>
            void navigate({ search: (prev) => ({ ...prev, full: full || undefined }), replace: true })
          }
        />
        <label htmlFor="diff-full" className="text-body-sm">
          {m.configs_whole_file()}
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Switch id="diff-reveal" size="sm" checked={reveal} onCheckedChange={onReveal} />
        <label htmlFor="diff-reveal" className="text-body-sm">
          {m.configs_reveal()}
        </label>
      </div>
      <Button size="sm" variant="outline" className="ms-auto" disabled={downloading} onClick={onDownload}>
        {downloading ? <Spinner data-icon="inline-start" /> : <DownloadIcon data-icon="inline-start" />}
        {m.configs_download()}
      </Button>
    </div>
  );
}
