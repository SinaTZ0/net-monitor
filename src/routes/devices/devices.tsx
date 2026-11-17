import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, stripSearchParams } from "@tanstack/react-router";
import {
  CircleCheckIcon,
  ListPlusIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/primitive/input-group/input-group";
import { Label } from "#/components/primitive/label/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { DEVICE_KIND_ICON } from "#/components/shared/building-map/device-node";
import { AddDeviceSheet } from "#/components/shared/device-form/device-form";
import { DEVICE_STATE_LOOK, DeviceStateBadge } from "#/components/shared/device-state/device-state";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { useSearchText } from "#/hooks/use-search-text";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL, SETUP_SECTION_LABEL } from "#/lib/device-labels";
import { formatDate, formatList, formatNumber } from "#/lib/locale";
import { DEVICE_STATES, kindNeedsSetup } from "#/lib/network-constants";
import type { DeviceState } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { AddRangeSheet } from "#/routes/devices/components/add-range-sheet";
import { devicesSearchDefaults, devicesSearchSchema } from "#/routes/devices/search-params";
import type { DevicesSearch } from "#/routes/devices/search-params";

/*===== Route =====*/
// Every device the monitor watches, on one list for everyone (PLAN.md 3.7). Admins also add switches here, alone or by
// a range of addresses (PLAN.md 3.10), and see which ones lack parts of the template, each checked again or set up on
// its own page.

/** States change in the background (the collector's rounds): read again while the page is open. */
const devicesQuery = () => orpc.device.all.queryOptions({ refetchInterval: 30_000 });
const settingsQuery = () => orpc.setup.settings.queryOptions();

export const Route = createFileRoute("/_site-layout/_app-layout/devices")({
  validateSearch: devicesSearchSchema,
  search: { middlewares: [stripSearchParams(devicesSearchDefaults)] },
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(devicesQuery()),
      context.viewer.role === "admin" ? context.queryClient.ensureQueryData(settingsQuery()) : undefined,
    ]);
  },
  head: (args) => pageMeta({ args, title: m.devices_title(), index: false }),
  component: DevicesPage,
});

const dateTime = { dateStyle: "short", timeStyle: "short" } as const;

/** Whether a device passes the filters: the text matches its name, address, model or building. */
function matches(device: DeviceRow, search: DevicesSearch) {
  if (search.state && device.state !== search.state) return false;
  if (search.setup && device.missing.length === 0) return false;
  if (!search.q) return true;
  const text = search.q.toLocaleLowerCase();
  return [device.name, device.mgmtIp, device.model ?? "", device.buildingName, device.areaName ?? ""].some((field) =>
    field.toLocaleLowerCase().includes(text),
  );
}

/*===== Page =====*/
function DevicesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  const { data: devices } = useSuspenseQuery(devicesQuery());
  const [adding, setAdding] = useState(false);
  const [addingRange, setAddingRange] = useState(false);

  const setFilters = useCallback(
    (patch: Partial<DevicesSearch>) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true }),
    [navigate],
  );
  const shown = devices.filter((device) => matches(device, search));

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_monitor()}
        title={m.devices_title()}
        intro={isAdmin ? m.devices_intro_admin() : m.devices_intro()}
        actions={
          isAdmin && (
            <>
              <Button variant="outline" onClick={() => setAddingRange(true)}>
                <ListPlusIcon data-icon="inline-start" />
                {m.device_range_open()}
              </Button>
              <Button variant="highlight" onClick={() => setAdding(true)}>
                <PlusIcon data-icon="inline-start" />
                {m.map_devices_add()}
              </Button>
            </>
          )
        }
      />

      {isAdmin && <AdminNotices />}

      <DeviceFilters
        search={search}
        isAdmin={isAdmin}
        counts={{
          shown: shown.length,
          total: devices.length,
          needingSetup: devices.filter((device) => device.missing.length > 0).length,
        }}
        onChange={setFilters}
      />

      {/*===== List =====*/}
      {devices.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {isAdmin ? m.devices_none_admin() : m.devices_none()}
        </p>
      ) : shown.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {m.devices_none_match()}
        </p>
      ) : (
        <DeviceTable devices={shown} isAdmin={isAdmin} />
      )}

      {isAdmin && (
        <>
          <AddDeviceSheet open={adding} onOpenChange={setAdding} />
          <AddRangeSheet open={addingRange} onOpenChange={setAddingRange} />
        </>
      )}
    </section>
  );
}

/*===== Admin Notices =====*/
/**
 * What the server's environment gives the setup: a warning when the monitor's address is empty, and the summary only
 * while something is missing, since that is when adding or setting up a switch can fail.
 */
function AdminNotices() {
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const complete = Boolean(settings.monitor && settings.ntpServer && settings.snmp && settings.account);

  return (
    <>
      {!settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      {!complete && <SetupSettingsSummary settings={settings} />}
    </>
  );
}

/*===== Filters =====*/
// Choices apply at once, typed text after a pause (docs/frontend/search-params.md). "Every state" is the absent value.

const ANY = "any";

function DeviceFilters({
  search,
  isAdmin,
  counts,
  onChange,
}: {
  search: DevicesSearch;
  isAdmin: boolean;
  counts: { shown: number; total: number; needingSetup: number };
  onChange: (patch: Partial<DevicesSearch>) => void;
}) {
  const commitText = useCallback((q: string) => onChange({ q }), [onChange]);
  const [text, setText] = useSearchText({ value: search.q, onCommit: commitText });
  const stateItems = [
    { value: ANY, label: m.devices_filter_any_state() },
    ...DEVICE_STATES.map((state) => ({ value: state, label: DEVICE_STATE_LOOK[state].label() })),
  ];
  const any = Boolean(search.q || search.state || search.setup);

  return (
    <fieldset className="flex flex-wrap items-end gap-3 rounded-lg bg-card p-4 shadow-sm ring-1 ring-border">
      <legend className="sr-only">{m.devices_filters()}</legend>

      <InputGroup className="w-full sm:w-72">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={m.map_devices_search()}
          aria-label={m.map_devices_search()}
        />
      </InputGroup>

      <div className="flex w-full flex-col gap-1.5 sm:w-48">
        <Label htmlFor="devices-state" className="sr-only">
          {m.devices_filter_state()}
        </Label>
        <Select
          items={stateItems}
          value={search.state ?? ANY}
          onValueChange={(value) => onChange({ state: value === ANY || !value ? undefined : (value as DeviceState) })}
        >
          <SelectTrigger id="devices-state" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {stateItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Only while some switch lacks parts of the template, or the filter is on (a shared link). */}
      {isAdmin && (counts.needingSetup > 0 || search.setup) && (
        <Button
          variant="outline"
          aria-pressed={Boolean(search.setup)}
          onClick={() => onChange({ setup: search.setup ? undefined : true })}
        >
          <WrenchIcon data-icon="inline-start" />
          {m.devices_filter_setup()}
          <span className="text-muted-foreground tabular-nums">{formatNumber(counts.needingSetup)}</span>
        </Button>
      )}
      {any && (
        <Button variant="ghost" onClick={() => onChange({ q: "", state: undefined, setup: undefined })}>
          <XIcon data-icon="inline-start" />
          {m.events_filter_clear()}
        </Button>
      )}
      <p aria-live="polite" className="ms-auto self-center text-body-sm text-muted-foreground tabular-nums">
        {m.devices_shown({ shown: counts.shown, total: counts.total })}
      </p>
    </fieldset>
  );
}

/*===== Table =====*/
function DeviceTable({ devices, isAdmin }: { devices: DeviceRow[]; isAdmin: boolean }) {
  const headers = [
    m.devices_col_device(),
    m.devices_col_address(),
    m.devices_col_place(),
    m.devices_col_model(),
    m.devices_col_state(),
    ...(isAdmin ? [m.devices_col_setup()] : []),
  ];

  return (
    <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
      <table className="w-full min-w-3xl text-body-sm">
        <caption className="sr-only">{m.devices_title()}</caption>
        <thead className="bg-muted text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
          <tr>
            {headers.map((header) => (
              <th key={header} scope="col" className="px-4 py-2 text-start font-medium">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <DeviceTableRow key={device.id} device={device} isAdmin={isAdmin} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DeviceTableRow({ device, isAdmin }: { device: DeviceRow; isAdmin: boolean }) {
  const Icon = DEVICE_KIND_ICON[device.kind];

  return (
    <tr className="border-t align-top">
      {/*------ Device ------*/}
      <th scope="row" className="px-4 py-2.5 text-start font-normal">
        <div className="flex items-start gap-2.5">
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
          <div className="flex min-w-0 flex-col">
            <Link
              to="/devices/$deviceId"
              params={{ deviceId: String(device.id) }}
              className="w-fit rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              <bdi dir="ltr">{device.name}</bdi>
            </Link>
            <span className="text-caption text-muted-foreground">{DEVICE_KIND_LABEL[device.kind]()}</span>
          </div>
        </div>
      </th>

      {/*------ Where ------*/}
      <td className="px-4 py-2.5 whitespace-nowrap">
        <bdi dir="ltr" className="font-mono tabular-nums">
          {device.mgmtIp}
        </bdi>
      </td>
      <td className="px-4 py-2.5 text-muted-foreground">
        {[device.buildingName, device.areaName].filter(Boolean).join(" · ")}
      </td>
      <td className="px-4 py-2.5 text-muted-foreground">{device.model ? <bdi dir="ltr">{device.model}</bdi> : "—"}</td>

      {/*------ State ------*/}
      <td className="px-4 py-2.5">
        <div className="flex flex-col items-start gap-1">
          <DeviceStateBadge state={device.state} />
          {device.since && (
            <span className="text-caption whitespace-nowrap text-muted-foreground">
              {m.device_field_since()}{" "}
              <time dateTime={device.since.toISOString()}>{formatDate(device.since, dateTime)}</time>
            </span>
          )}
        </div>
      </td>

      {isAdmin && (
        <td className="px-4 py-2.5">
          <SetupCell device={device} />
        </td>
      )}
    </tr>
  );
}

/*===== Setup =====*/
/**
 * A switch's setup: complete, or the sections it lacks with Check again and Set up. Only switches and cores are set
 * up; the rest are only pinged.
 */
function SetupCell({ device }: { device: DeviceRow }) {
  // Loaded with the page for admins, the only ones this column is shown to.
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const check = useCheckAgain(device.name);
  if (!kindNeedsSetup(device.kind)) return <span className="text-muted-foreground">—</span>;
  if (device.missing.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-muted-foreground">
        <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />
        {m.devices_setup_complete()}
      </span>
    );
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <Badge variant="warning">{m.devices_needs_setup()}</Badge>
      <span className="text-caption text-muted-foreground">
        {m.setup_incomplete_missing()} {formatList(device.missing.map((section) => SETUP_SECTION_LABEL[section]()))}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={check.isPending}
          onClick={() => check.mutate({ deviceId: device.id })}
        >
          {check.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          {m.setup_check_again()}
        </Button>
        {/* Setup tells the switch the monitor's address: nothing to set up without one. */}
        {settings.monitor && (
          <Link
            to="/settings/setup/$deviceId"
            params={{ deviceId: String(device.id) }}
            className={buttonVariants({ size: "sm" })}
          >
            <WrenchIcon data-icon="inline-start" />
            {m.setup_start()}
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * The monitor signs in to the switch with its own account again (`setup.activate`) and checks what it still lacks. The
 * toast says how it went.
 */
function useCheckAgain(name: string) {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.setup.activate.mutationOptions({
      onSuccess: async ({ missing }) => {
        await Promise.all(
          [orpc.device.key(), orpc.map.key(), orpc.availability.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        const complete = missing.length === 0;
        toast.add({
          title: complete ? m.setup_check_complete({ name }) : m.setup_check_still_missing({ name }),
          type: complete ? "success" : "warning",
        });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
          type: "error",
        }),
    }),
  );
}
