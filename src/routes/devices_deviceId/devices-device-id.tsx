import { keepPreviousData, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, notFound, stripSearchParams } from "@tanstack/react-router";
import { ArrowRightIcon, FileClockIcon, PencilIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { LastUpdated, StaleBanner } from "#/components/shared/collector-status/collector-status";
import { DeviceEditSheet } from "#/components/shared/device-edit-sheet/device-edit-sheet";
import { DeviceStateBadge } from "#/components/shared/device-state/device-state";
import { NotFoundPage } from "#/components/shared/not-found-page/not-found-page";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { Readout, ReadoutStrip } from "#/components/shared/readout-strip/readout-strip";
import { TrafficChart, TrafficRangePicker } from "#/components/shared/traffic-chart/traffic-chart";
import { EventTypeLabel } from "#/components/shared/event-type/event-type";
import { DEVICE_KIND_LABEL, DEVICE_SIDE_LABEL } from "#/lib/device-labels";
import { eventActor, eventDetails } from "#/lib/event-text";
import { collectorStatusQuery } from "#/lib/live-queries";
import { formatDate, formatNumber } from "#/lib/locale";
import { kindNeedsSetup } from "#/lib/network-constants";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import type { DeviceDetail } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { PortPanel } from "#/routes/devices_deviceId/components/port-panel";
import { PortsTable } from "#/routes/devices_deviceId/components/ports-table";
import { SetupStatus } from "#/routes/devices_deviceId/components/setup-status";
import { deviceDetailQuery, portSeriesQuery, setupSettingsQuery } from "#/routes/devices_deviceId/queries";
import { deviceSearchDefaults, deviceSearchSchema } from "#/routes/devices_deviceId/search-params";

/*===== Route =====*/
function parseDeviceId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** The charted port: the one in the address if the device has it, else its uplink, else its first port. */
function chartedPort(detail: DeviceDetail, requested: number | undefined): number | null {
  if (requested !== undefined && detail.ports.some((port) => port.id === requested)) return requested;
  return detail.uplinkPortId ?? detail.ports[0]?.id ?? null;
}

export const Route = createFileRoute("/_site-layout/_app-layout/devices/$deviceId")({
  validateSearch: deviceSearchSchema,
  search: { middlewares: [stripSearchParams(deviceSearchDefaults)] },
  loaderDeps: ({ search }) => ({ port: search.port, range: search.range }),
  loader: async ({ context, params, deps }) => {
    const deviceId = parseDeviceId(params.deviceId);
    if (deviceId === null) throw notFound();
    const [detail] = await Promise.all([
      orNotFound(context.queryClient.ensureQueryData(deviceDetailQuery(deviceId))),
      context.queryClient.ensureQueryData(collectorStatusQuery()),
      // The set-up status (admins only) needs it: whether Fix can run.
      context.viewer.role === "admin" ? context.queryClient.ensureQueryData(setupSettingsQuery()) : undefined,
    ]);
    const port = chartedPort(detail, deps.port);
    if (port !== null) {
      await context.queryClient
        .ensureQueryData(portSeriesQuery({ interfaceId: port, range: deps.range }))
        .catch(() => {});
    }
    return { deviceName: detail.device.name };
  },
  head: (args) =>
    pageMeta({ args, title: args.loaderData?.deviceName, description: m.device_page_description(), index: false }),
  component: DevicePage,
  notFoundComponent: NotFoundPage,
});

const backLink =
  "inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring";

/*===== Page =====*/
const dateTime = { dateStyle: "medium", timeStyle: "short" } as const;

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0
    ? m.device_uptime_days({ days: formatNumber(days), hours: formatNumber(hours) })
    : m.device_uptime_hours({ hours: formatNumber(hours), minutes: formatNumber(minutes) });
}

function DevicePage() {
  const deviceId = parseDeviceId(Route.useParams().deviceId)!;
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: detail } = useSuspenseQuery(deviceDetailQuery(deviceId));
  const { data: status } = useSuspenseQuery(collectorStatusQuery());
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  const { device } = detail;
  const [editing, setEditing] = useState(false);
  const place = [
    device.buildingName ?? m.device_no_building(),
    device.areaName,
    device.side && DEVICE_SIDE_LABEL[device.side](),
  ]
    .filter(Boolean)
    .join(" · ");

  /*------ Chart ------*/
  const portId = chartedPort(detail, search.port);
  const port = detail.ports.find((entry) => entry.id === portId);
  const series = useQuery({
    ...portSeriesQuery({ interfaceId: portId ?? 0, range: search.range }),
    enabled: portId !== null,
    placeholderData: keepPreviousData,
  });
  const selectPort = (id: number) =>
    navigate({ search: (prev) => ({ ...prev, port: id }), replace: true, resetScroll: false });

  return (
    <div className="mx-auto flex max-w-site flex-col gap-8 px-4 py-8 sm:px-6">
      {/*===== Header =====*/}
      <div className="flex flex-col gap-3">
        {device.buildingId !== null ? (
          <Link
            to="/map/$buildingId"
            params={{ buildingId: String(device.buildingId) }}
            search={{ device: device.id }}
            className={backLink}
          >
            <ArrowRightIcon className="size-4 ltr:rotate-180" />
            {m.device_back_to_map({ building: device.buildingName ?? "" })}
          </Link>
        ) : (
          // Not on any map yet: back to the list, where it was likely just added.
          <Link to="/devices" className={backLink}>
            <ArrowRightIcon className="size-4 ltr:rotate-180" />
            {m.device_back_to_devices()}
          </Link>
        )}
        <PageHeader
          kicker={DEVICE_KIND_LABEL[device.kind]()}
          title={<span dir="ltr">{device.name}</span>}
          actions={
            // The archive holds the switch's passwords: only admins open it. A link styled as a button.
            isAdmin && (
              <>
                <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                  <PencilIcon data-icon="inline-start" />
                  {m.device_edit_open()}
                </Button>
                <Link
                  to="/configs/$deviceId"
                  params={{ deviceId: String(device.id) }}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  <FileClockIcon data-icon="inline-start" />
                  {m.device_config_history()}
                </Link>
              </>
            )
          }
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
            <DeviceStateBadge state={device.state} />
            {place && <span>{place}</span>}
            <LastUpdated status={status} />
          </div>
        </PageHeader>
      </div>
      <StaleBanner status={status} />

      {/*===== Setup =====*/}
      {isAdmin && kindNeedsSetup(device.kind) && (
        <SetupStatus
          device={device}
          fixing={search.fix === true}
          onFix={() => navigate({ search: (prev) => ({ ...prev, fix: true }), replace: true, resetScroll: false })}
          onClose={() =>
            navigate({ search: (prev) => ({ ...prev, fix: undefined }), replace: true, resetScroll: false })
          }
        />
      )}

      {/*===== Facts =====*/}
      <ReadoutStrip layout="grid">
        <Readout
          size="compact"
          label={m.device_field_address()}
          value={
            <span dir="ltr" className="font-mono">
              {device.mgmtIp}
            </span>
          }
          tone="live"
        />
        <Readout size="compact" label={m.device_field_model()} value={<span dir="ltr">{device.model ?? "—"}</span>} />
        <Readout size="compact" label={m.device_field_os()} value={<span dir="ltr">{device.osVersion ?? "—"}</span>} />
        <Readout
          size="compact"
          label={m.device_field_uptime()}
          value={device.uptimeSeconds === null ? "—" : formatUptime(device.uptimeSeconds)}
        />
        <Readout
          size="compact"
          label={m.device_field_since()}
          value={device.since ? formatDate(device.since, dateTime) : "—"}
        />
        <Readout
          size="compact"
          label={m.device_field_rtt()}
          value={
            device.rttMs === null
              ? "—"
              : m.device_rtt_ms({ ms: formatNumber(device.rttMs, { maximumFractionDigits: 2 }) })
          }
        />
        <Readout
          size="compact"
          label={m.device_field_last_snmp()}
          value={
            device.lastSnmpAt ? formatDate(device.lastSnmpAt, dateTime) : device.snmpEnabled ? "—" : m.device_snmp_off()
          }
        />
      </ReadoutStrip>

      {/*===== Ports =====*/}
      {/* The front panel picks the port the chart below shows. */}
      <section className="flex flex-col gap-3">
        <h2 className="text-h3">{m.device_ports_title()}</h2>
        {detail.ports.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">
            {device.snmpEnabled ? m.device_ports_waiting() : m.device_ports_no_snmp()}
          </p>
        ) : (
          <PortPanel ports={detail.ports} model={device.model} selectedId={portId} onSelect={selectPort} />
        )}
      </section>

      {/*===== Traffic =====*/}
      {detail.ports.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-h3">
              {m.device_traffic_title()}
              {port && (
                <span dir="ltr" className="text-muted-foreground">
                  {port.name}
                </span>
              )}
              {series.isFetching && <Spinner aria-label={m.common_loading()} className="size-4" />}
            </h2>
            <TrafficRangePicker
              value={search.range}
              onChange={(range) => navigate({ search: (prev) => ({ ...prev, range }), replace: true })}
            />
          </div>
          {series.isError ? (
            <p className="text-body-sm text-destructive">{m.traffic_load_failed()}</p>
          ) : series.data && port ? (
            <TrafficChart
              label={m.device_chart_label({ device: device.name, port: port.name })}
              times={series.data.points.map((point) => point.t)}
              speedMbps={series.data.speedMbps}
              series={[
                {
                  key: "in",
                  label: m.device_port_in(),
                  color: "var(--chart-series-1)",
                  values: series.data.points.map((point) => point.in),
                  peaks: series.data.points.map((point) => point.inMax),
                },
                {
                  key: "out",
                  label: m.device_port_out(),
                  color: "var(--chart-series-2)",
                  values: series.data.points.map((point) => point.out),
                  peaks: series.data.points.map((point) => point.outMax),
                },
              ]}
            />
          ) : (
            <div className="flex h-60 items-center justify-center">
              <Spinner aria-label={m.common_loading()} />
            </div>
          )}
        </section>
      )}

      {/*===== Port Details =====*/}
      {detail.ports.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-h3">{m.device_port_details_title()}</h2>
          <PortsTable ports={detail.ports} selectedId={portId} onSelect={selectPort} />
        </section>
      )}

      {/*===== Events =====*/}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-h3">{m.device_events_title()}</h2>
          <Link
            to="/events"
            search={{ device: detail.device.id }}
            className="rounded-sm text-body-sm text-brand-text underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
          >
            {m.device_events_all()}
          </Link>
        </div>
        {detail.events.length === 0 ? (
          <p className="text-body-sm text-muted-foreground">{m.device_events_empty()}</p>
        ) : (
          <ol className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
            {detail.events.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b px-4 py-2 text-body-sm last:border-b-0"
              >
                <EventTypeLabel type={entry.type} className="text-foreground" />
                {[eventActor(entry), eventDetails(entry)].filter(Boolean).map((text) => (
                  <span key={text} className="text-muted-foreground">
                    {text}
                  </span>
                ))}
                <time dateTime={entry.at.toISOString()} className="ms-auto text-caption text-muted-foreground">
                  {formatDate(entry.at, dateTime)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </section>

      {isAdmin && <DeviceEditSheet deviceId={editing ? device.id : undefined} onClose={() => setEditing(false)} />}
    </div>
  );
}
