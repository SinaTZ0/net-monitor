import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, stripSearchParams } from "@tanstack/react-router";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  ListPlusIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SearchXIcon,
  ServerIcon,
  TriangleAlertIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { useCallback, useState } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Checkbox } from "#/components/primitive/checkbox/checkbox";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/primitive/input-group/input-group";
import { Label } from "#/components/primitive/label/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DeviceEditSheet } from "#/components/shared/device-edit-sheet/device-edit-sheet";
import { DeviceMenu, useDeviceMenu } from "#/components/shared/device-menu/device-menu";
import { DEVICE_STATE_LOOK, DeviceStateBadge } from "#/components/shared/device-state/device-state";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { useCheckAgain } from "#/hooks/use-check-again";
import { useSearchText } from "#/hooks/use-search-text";
import { DEVICE_KIND_LABEL, SETUP_SECTION_LABEL } from "#/lib/device-labels";
import { formatDate, formatList, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import { DEVICE_STATES, kindHasTerminal, kindNeedsSetup } from "#/lib/network-constants";
import type { DeviceState, SetupStage } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { SelectionBar } from "#/routes/devices/components/selection-bar";
import { devicesSearchDefaults, devicesSearchSchema } from "#/routes/devices/search-params";
import type { DevicesSearch } from "#/routes/devices/search-params";

/*===== Route =====*/
// Every device the monitor watches, on one list for everyone (PLAN.md 3.7). Admins also add switches here, alone or by
// a range of addresses (PLAN.md 3.10), and see which ones lack parts of the template, each checked again or set up on
// its own page. They also select devices and act on them together (`SelectionBar`).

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

/** An unfinished switch, or one lacking parts of the template: what the "needs setup" filter shows. */
const needsWork = (device: DeviceRow) => device.setupStage !== null || device.missing.length > 0;

/** Whether a device passes the filters: the text matches its name, address, model or building. */
function matches(device: DeviceRow, search: DevicesSearch) {
  if (search.state && device.state !== search.state) return false;
  if (search.setup && !needsWork(device)) return false;
  if (!search.q) return true;
  const text = search.q.toLocaleLowerCase();
  return [device.name, device.mgmtIp, device.model ?? "", device.buildingName ?? "", device.areaName ?? ""].some(
    (field) => field.toLocaleLowerCase().includes(text),
  );
}

/*===== Page =====*/
function DevicesPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });
  const { data: devices } = useSuspenseQuery(devicesQuery());
  const [editingId, setEditingId] = useState<number>();
  // The selection is the page's own: it isn't worth a link. Only the devices shown are acted on, so a filter that hides
  // some leaves them out without forgetting them.
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set());

  const setFilters = useCallback(
    (patch: Partial<DevicesSearch>) => void navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true }),
    [navigate],
  );
  const shown = devices.filter((device) => matches(device, search));
  const chosen = shown.filter((device) => selected.has(device.id));

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_monitor()}
        title={m.devices_title()}
        intro={isAdmin ? m.devices_intro_admin() : m.devices_intro()}
        actions={
          // On a fresh install the empty panel below carries these, as the page's one way on.
          isAdmin &&
          devices.length > 0 && (
            <>
              <Link
                to="/devices/add"
                search={{ type: "switch", range: true }}
                className={buttonVariants({ variant: "outline" })}
              >
                <ListPlusIcon data-icon="inline-start" />
                {m.device_range_open()}
              </Link>
              <Link to="/devices/add" className={buttonVariants({ variant: "highlight" })}>
                <PlusIcon data-icon="inline-start" />
                {m.map_devices_add()}
              </Link>
            </>
          )
        }
      />

      {isAdmin && <AdminNotices devices={devices} />}

      {devices.length > 0 && (
        <>
          <DeviceFilters
            search={search}
            isAdmin={isAdmin}
            counts={{
              shown: shown.length,
              total: devices.length,
              needingSetup: devices.filter(needsWork).length,
            }}
            onChange={setFilters}
          />

          {/* Above the list, where the selecting starts; it stays in sight under the top bar as the list scrolls. */}
          {isAdmin && <AdminSelectionBar devices={chosen} onClear={() => setSelected(new Set())} />}
        </>
      )}

      {/*===== List =====*/}
      {devices.length === 0 ? (
        <NoDevices
          icon={<ServerIcon />}
          title={m.devices_empty_title()}
          details={m.devices_empty_details()}
          isAdmin={isAdmin}
        />
      ) : shown.length === 0 ? (
        <Empty size="inline">
          <EmptyHeader>
            <EmptyMedia>
              <SearchXIcon />
            </EmptyMedia>
            <EmptyTitle>{m.devices_none_match()}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => setFilters({ q: "", state: undefined, setup: undefined })}>
              <XIcon data-icon="inline-start" />
              {m.events_filter_clear()}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <DeviceTable
          devices={shown}
          selection={isAdmin ? { selected, onChange: setSelected } : null}
          onEdit={setEditingId}
        />
      )}

      {isAdmin && <DeviceEditSheet deviceId={editingId} onClose={() => setEditingId(undefined)} />}
    </section>
  );
}

/*===== Admin Notices =====*/
/**
 * What the server's environment gives the setup: a warning when the monitor's address is empty, and the summary only
 * while something is missing, since that is when adding or setting up a switch can fail. Then the switches whose add
 * flow stopped part-way (a range's page closed), continued together.
 */
function AdminNotices({ devices }: { devices: DeviceRow[] }) {
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const complete = Boolean(settings.monitor && settings.ntpServer && settings.snmp && settings.account);
  // One is continued from its own row; the callout is for several.
  const unfinished = devices.filter((device) => device.setupStage !== null && kindNeedsSetup(device.kind)).length;

  return (
    <>
      {unfinished > 1 && (
        <Alert variant="info">
          <CircleAlertIcon />
          <AlertTitle>{m.devices_unfinished_title({ count: unfinished })}</AlertTitle>
          <AlertDescription>{m.devices_unfinished_body()}</AlertDescription>
          <AlertAction>
            <Link to="/devices/add" search={{ continue: "all" }} className={buttonVariants({ size: "sm" })}>
              {m.devices_continue_all()}
            </Link>
          </AlertAction>
        </Alert>
      )}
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

/**
 * The selection bar. It slides open with the first device selected and shut with the last, so the list below moves
 * rather than jumps; while it shuts it still shows the devices it last had.
 */
function AdminSelectionBar({ devices, onClear }: { devices: DeviceRow[]; onClear: () => void }) {
  const open = devices.length > 0;
  const [held, setHeld] = useState(devices);
  // Kept in step while open (a new array each render, so compared by what it holds), left as it was once shut.
  if (open && (held.length !== devices.length || held.some((device, index) => device !== devices[index]))) {
    setHeld(devices);
  }

  return (
    // Sticky under the top bar as the list scrolls. The gap below the bar is inside the sliding row, and the negative
    // margin takes back the page's own gap, so the shut bar leaves no space. The spacer lets clicks through to the list.
    <div
      data-open={open || undefined}
      inert={!open}
      className="pointer-events-none sticky top-topbar z-10 -mb-6 grid-reveal"
    >
      {/* Room at the sides and top for the bar's ring and shadow, which the hiding would otherwise cut off. */}
      <div className="-mx-2 -mt-1 min-h-0 overflow-hidden px-2 pt-1">
        <div className="pb-6">
          <SelectionBar devices={open ? devices : held} onClear={onClear} />
        </div>
      </div>
    </div>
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
type Selection = { selected: ReadonlySet<number>; onChange: (selected: ReadonlySet<number>) => void };

/** Admins get a box on each row and one for every row shown; the setup and edit columns are theirs too. */
function DeviceTable({
  devices,
  selection,
  onEdit,
}: {
  devices: DeviceRow[];
  selection: Selection | null;
  onEdit: (deviceId: number) => void;
}) {
  const isAdmin = selection !== null;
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
            {selection && (
              <th scope="col" className="w-0 py-2 ps-4">
                <SelectAll devices={devices} selection={selection} />
              </th>
            )}
            {headers.map((header) => (
              <th key={header} scope="col" className="px-4 py-2 text-start font-medium">
                {header}
              </th>
            ))}
            {isAdmin && (
              <th scope="col" className="w-0 px-4 py-2">
                <span className="sr-only">{m.devices_col_actions()}</span>
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <DeviceTableRow key={device.id} device={device} selection={selection} onEdit={onEdit} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Checked when every row shown is, half when some are; a click selects them all, or clears them when all are. */
function SelectAll({ devices, selection }: { devices: DeviceRow[]; selection: Selection }) {
  const count = devices.filter((device) => selection.selected.has(device.id)).length;
  const all = count === devices.length;

  return (
    <Checkbox
      checked={all}
      indeterminate={count > 0 && !all}
      aria-label={m.devices_select_all()}
      onCheckedChange={() => {
        const next = new Set(selection.selected);
        for (const device of devices) {
          if (all) next.delete(device.id);
          else next.add(device.id);
        }
        selection.onChange(next);
      }}
    />
  );
}

function DeviceTableRow({
  device,
  selection,
  onEdit,
}: {
  device: DeviceRow;
  selection: Selection | null;
  onEdit: (deviceId: number) => void;
}) {
  const isSelected = selection?.selected.has(device.id) ?? false;
  // Admins' switches have the device menu: its ⋮ button beside Edit, and a right-click anywhere on the row.
  const menu = useDeviceMenu();
  const hasMenu = selection !== null && kindHasTerminal(device.kind);

  return (
    <tr
      className={cn("border-t align-top", isSelected && "bg-muted/50")}
      onContextMenu={hasMenu ? menu.onContextMenu : undefined}
    >
      {/*------ Selection ------*/}
      {selection && (
        <td className="py-2.5 ps-4">
          <Checkbox
            checked={isSelected}
            aria-label={m.devices_select({ name: device.name })}
            onCheckedChange={(checked) => {
              const next = new Set(selection.selected);
              if (checked) next.add(device.id);
              else next.delete(device.id);
              selection.onChange(next);
            }}
          />
        </td>
      )}

      {/*------ Device ------*/}
      <th scope="row" className="px-4 py-2.5 text-start font-normal">
        <div className="flex items-start gap-2.5">
          <DeviceGlyph device={device} aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
          <div className="flex min-w-0 flex-col">
            <Link
              to="/devices/$deviceId"
              params={{ deviceId: String(device.id) }}
              className="w-fit rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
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
        {[device.buildingName ?? m.device_no_building(), device.areaName].filter(Boolean).join(" · ")}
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

      {selection && (
        <td className="px-4 py-2.5">
          <SetupCell device={device} />
        </td>
      )}

      {/*------ Edit and Menu ------*/}
      {selection && (
        <td className="px-2 py-1.5">
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={m.device_edit_title({ name: device.name })}
              title={m.device_edit_open()}
              onClick={() => onEdit(device.id)}
            >
              <PencilIcon />
            </Button>
            {hasMenu && <DeviceMenu device={device} state={menu} />}
          </div>
        </td>
      )}
    </tr>
  );
}

/*===== Setup =====*/
/** The add flow's stage an unfinished switch stopped at. */
const STAGE_LABEL: Record<SetupStage, () => string> = {
  kind: m.add_stage_kind,
  setup: m.add_stage_setup,
  check: m.add_stage_check,
};

/**
 * A switch's setup: complete, or the sections it lacks with Check again and Fix (on its page). Only switches and
 * cores are set up; the rest are only pinged.
 */
function SetupCell({ device }: { device: DeviceRow }) {
  // Loaded with the page for admins, the only ones this column is shown to.
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const check = useCheckAgain(device.name);
  if (!kindNeedsSetup(device.kind)) return <span className="text-muted-foreground">—</span>;
  if (device.setupStage !== null) {
    return (
      <div className="flex flex-col items-start gap-1.5">
        <Badge variant="warning">{m.devices_unfinished()}</Badge>
        <span className="text-caption text-muted-foreground">
          {m.devices_unfinished_stage({ stage: STAGE_LABEL[device.setupStage]() })}
        </span>
        <Link to="/devices/add" search={{ device: device.id }} className={buttonVariants({ size: "sm" })}>
          <PlayIcon data-icon="inline-start" />
          {m.devices_continue()}
        </Link>
      </div>
    );
  }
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
            to="/devices/$deviceId"
            params={{ deviceId: String(device.id) }}
            search={{ fix: true }}
            className={buttonVariants({ size: "sm" })}
          >
            <WrenchIcon data-icon="inline-start" />
            {m.device_fix()}
          </Link>
        )}
      </div>
    </div>
  );
}
