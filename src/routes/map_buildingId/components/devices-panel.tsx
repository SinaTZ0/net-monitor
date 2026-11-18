import { useSuspenseQuery } from "@tanstack/react-query";
import {
  CableIcon,
  ChevronDownIcon,
  EllipsisVerticalIcon,
  GripVerticalIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";
import { Suspense, useState } from "react";
import type { DragEvent } from "react";

import { Button } from "#/components/primitive/button/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#/components/primitive/dropdown-menu/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/primitive/input-group/input-group";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { isPlaced, isStubCore } from "#/components/shared/building-map/build-map-graph";
import { DEVICE_DRAG_TYPE, useShowDevice } from "#/components/shared/building-map/building-map";
import type { Placement, Placements } from "#/components/shared/building-map/building-map";
import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { toLatinDigits } from "#/lib/digits";
import { formatNumber } from "#/lib/locale";
import type { DeviceIcon, DeviceKind, DeviceState } from "#/lib/network-constants";
import { normalizePersianText } from "#/lib/persian-text";
import { cn } from "#/lib/utils";
import type { MapArea, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { allDevicesQuery } from "#/routes/map_buildingId/queries";

/*===== Devices Panel =====*/
// Beside the canvas in arrange mode, every device that can come onto this map, grouped by where it is: those in no
// building yet, then this building's devices not on the map, both open; then the ones already on it, and each other
// building's, closed until opened or searched. A row is dragged onto a floor to place it there; another building's
// device moves to this one as it lands. This building's cores without a box are the caps on their switches' links,
// their own group, to drag onto a floor as one. A core in no building is listed like any device: without a building
// it can't be drawn anywhere, so the panel is the only way to give it one. Dragging takes a pointer, so each
// row's menu places it too (on a floor, laid out there), takes it off the map, and links an other device to its switch
// (WCAG 2.5.7).

/** What a row shows and needs: a device on this snapshot, or another building's from the devices list. */
type PanelDevice = {
  id: number;
  name: string;
  mgmtIp: string;
  kind: DeviceKind;
  icon: DeviceIcon | null;
  state: DeviceState;
};

/** This building's devices off the map, on it, and its cores' port tags; or another building's (or none's), which come here when placed. */
type Where = "unplaced" | "placed" | "tags" | "elsewhere";

type Group = { key: string; title: string; hint?: string; devices: PanelDevice[]; where: Where; open: boolean };

export function DevicesPanel(props: {
  snapshot: MapSnapshot;
  placements: Placements;
  onPlace: (deviceId: number, placement: Placement) => void;
  /** Moves another building's device (or one in none) to this building; a floor, when given, is its place here. */
  onBringHere: (deviceId: number, placement: Placement) => void;
  /** Opens the link dialog for an other device. */
  onLink: (deviceId: number) => void;
  onAdd: () => void;
}) {
  const [query, setQuery] = useState("");

  return (
    // Laid absolutely inside, like the canvas: a long list scrolls instead of making the page taller than the window.
    <aside aria-labelledby="map-devices-title" className="relative w-72 shrink-0 border-s bg-card max-md:w-60">
      <div className="absolute inset-0 flex flex-col">
        {/*===== Header =====*/}
        <div className="flex flex-col gap-3 border-b p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="map-devices-title" className="text-h4">
              {m.map_devices_title()}
            </h2>
            <Button size="sm" variant="outline" onClick={props.onAdd}>
              <PlusIcon data-icon="inline-start" />
              {m.map_devices_add()}
            </Button>
          </div>
          <InputGroup>
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={m.map_devices_search()}
              aria-label={m.map_devices_search()}
            />
          </InputGroup>
        </div>

        {/*===== Groups =====*/}
        {/* Every building's devices come from the devices list, read when arranging starts. */}
        <Suspense
          fallback={
            <div className="flex flex-1 items-center justify-center">
              <Spinner aria-label={m.common_loading()} />
            </div>
          }
        >
          <Groups {...props} query={query} />
        </Suspense>
      </div>
    </aside>
  );
}

/*===== Groups =====*/

const byName = <T extends PanelDevice>(devices: T[]) =>
  devices.toSorted((one, other) => one.name.localeCompare(other.name));

function Groups({
  snapshot,
  placements,
  onPlace,
  onBringHere,
  onLink,
  query,
}: {
  snapshot: MapSnapshot;
  placements: Placements;
  onPlace: (deviceId: number, placement: Placement) => void;
  onBringHere: (deviceId: number, placement: Placement) => void;
  onLink: (deviceId: number) => void;
  query: string;
}) {
  const { data: everyDevice } = useSuspenseQuery(allDevicesQuery());
  const showDevice = useShowDevice();
  // Closed groups the admin opened, and open ones they closed, by key.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set());

  /*------ Devices Where Arranging Put Them ------*/
  const buildingId = snapshot.building.id;
  const own = snapshot.devices
    .filter((device) => device.buildingId === buildingId)
    .map((device) => ({ ...device, ...placements.get(device.id) }));
  // Not this building's, by the devices list; one that just came here waits for the snapshot to say so.
  const ownIds = new Set(own.map((device) => device.id));
  const elsewhere = everyDevice.filter((device) => device.buildingId !== buildingId && !ownIds.has(device.id));

  const needle = toLatinDigits(normalizePersianText(query)).toLowerCase();
  const matches = <T extends PanelDevice>(devices: T[]) =>
    needle
      ? devices.filter((device) => device.name.toLowerCase().includes(needle) || device.mgmtIp.includes(needle))
      : devices;

  /*------ Groups ------*/
  // Floors from the top down, then the outside areas, as the canvas stacks them.
  const floors = snapshot.areas.toSorted(
    (first, second) => Number(first.kind === "outside") - Number(second.kind === "outside") || second.sort - first.sort,
  );
  const otherBuildings = snapshot.buildings.filter((building) => building.id !== buildingId);
  const groups: Group[] = [
    {
      key: "no-building",
      title: m.map_devices_no_building(),
      hint: m.map_devices_no_building_hint(),
      devices: byName(matches(elsewhere.filter((device) => device.buildingId === null))),
      where: "elsewhere" as const,
      open: true,
    },
    {
      key: "unplaced",
      title: m.map_devices_unplaced(),
      hint: m.map_devices_unplaced_hint(),
      devices: byName(matches(own.filter((device) => !isPlaced(device) && !isStubCore(device)))),
      where: "unplaced" as const,
      open: true,
    },
    {
      key: "placed",
      title: m.map_devices_placed(),
      devices: byName(matches(own.filter((device) => isPlaced(device) && !isStubCore(device)))),
      where: "placed" as const,
      open: false,
    },
    {
      key: "tags",
      title: m.map_devices_core_tags(),
      devices: byName(matches(own.filter(isStubCore))),
      where: "tags" as const,
      open: false,
    },
    ...otherBuildings.map((building) => ({
      key: `building-${building.id}`,
      title: building.name,
      devices: byName(matches(elsewhere.filter((device) => device.buildingId === building.id))),
      where: "elsewhere" as const,
      open: false,
    })),
  ].filter((group) => group.devices.length > 0);

  if (groups.length === 0) {
    return <p className="p-5 text-body-sm text-muted-foreground">{m.map_devices_none()}</p>;
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2">
      {groups.map((group) => {
        // A search opens every group with a match.
        const open = needle !== "" || group.open !== toggled.has(group.key);
        const listId = `map-devices-${group.key}`;
        return (
          <section key={group.key} aria-labelledby={`${listId}-title`} className="mb-2 last:mb-0">
            <h3 id={`${listId}-title`}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() =>
                  setToggled((current) => {
                    const next = new Set(current);
                    if (!next.delete(group.key)) next.add(group.key);
                    return next;
                  })
                }
                className="flex w-full cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1 text-start text-caption font-medium text-muted-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
              >
                <ChevronDownIcon
                  aria-hidden
                  className={cn("size-3.5 shrink-0 transition-transform", !open && "-rotate-90 rtl:rotate-90")}
                />
                <span className="min-w-0 flex-1 truncate">{group.title}</span>
                <span className="tabular-nums">{formatNumber(group.devices.length)}</span>
              </button>
            </h3>
            {open && (
              <div id={listId}>
                {group.hint && <p className="px-2 pb-1 text-caption text-muted-foreground">{group.hint}</p>}
                <ul className="flex flex-col">
                  {group.devices.map((device) => (
                    <DeviceRow
                      key={device.id}
                      device={device}
                      where={group.where}
                      floors={floors}
                      onPlace={group.where === "elsewhere" ? onBringHere : onPlace}
                      onShow={showDevice}
                      onLink={onLink}
                    />
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/*===== Row =====*/

function DeviceRow({
  device,
  where,
  floors,
  onPlace,
  onShow,
  onLink,
}: {
  device: PanelDevice & { areaId?: number | null };
  where: Where;
  floors: MapArea[];
  /** Places it here: on a floor, or (another building's device) in this building with no floor yet. */
  onPlace: (deviceId: number, placement: Placement) => void;
  onShow: (deviceId: number) => void;
  onLink: (deviceId: number) => void;
}) {
  const placed = where === "placed";
  const elsewhere = where === "elsewhere";
  // An other device of this building is linked to its switch here; another building's comes here first.
  const linkable = device.kind === "other" && !elsewhere;
  // A core placed on a floor without a position is still drawn as port tags, not a box: one brought from elsewhere by
  // the menu joins the tags group, and dragging it onto a floor gives it its box.
  const floorChoices = elsewhere && device.kind === "core" ? [] : floors.filter((floor) => floor.id !== device.areaId);

  const onDragStart = (event: DragEvent) => {
    event.dataTransfer.setData(DEVICE_DRAG_TYPE, String(device.id));
    event.dataTransfer.effectAllowed = "move";
  };

  // Names and addresses read left to right, but sit at the row's reading start, beside the kind's icon.
  const text = (
    <span className="flex min-w-0 flex-1 flex-col items-start">
      <span dir="ltr" className="max-w-full truncate text-body-sm text-foreground">
        {device.name}
      </span>
      <span dir="ltr" className="max-w-full truncate font-mono text-caption text-muted-foreground tabular-nums">
        {device.mgmtIp}
      </span>
    </span>
  );

  return (
    <li>
      <div
        draggable
        onDragStart={onDragStart}
        title={
          placed
            ? undefined
            : elsewhere
              ? m.map_devices_drag_here({ name: device.name })
              : m.map_devices_drag({ name: device.name })
        }
        className="flex cursor-grab items-center gap-2 rounded-md ps-1 pe-0.5 hover:bg-muted active:cursor-grabbing"
      >
        <GripVerticalIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <DeviceGlyph device={device} aria-hidden className="size-4 shrink-0 text-brand-text" />
        {placed ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer rounded-sm py-1.5 outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
            aria-label={m.map_devices_show({ name: device.name })}
            onClick={() => onShow(device.id)}
          >
            {text}
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 py-1.5">{text}</span>
        )}
        <DeviceStateIcon state={device.state} />
        {/* A core's port tags become a box by dragging; a menu has nothing to offer them. */}
        {where !== "tags" && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label={m.map_devices_actions({ name: device.name })} />
              }
            >
              <EllipsisVerticalIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuGroup>
                <DropdownMenuLabel>{elsewhere ? m.map_devices_bring_to() : m.map_devices_place_on()}</DropdownMenuLabel>
                {floorChoices.map((floor) => (
                  // Laid out on the floor, below what is there: no position to pick without a pointer.
                  <DropdownMenuItem
                    key={floor.id}
                    onClick={() => onPlace(device.id, { areaId: floor.id, side: null, position: null })}
                  >
                    {floor.name}
                  </DropdownMenuItem>
                ))}
                {/* Into this building with no floor yet: it waits in "Not on the map". */}
                {elsewhere && (
                  <DropdownMenuItem onClick={() => onPlace(device.id, { areaId: null, side: null, position: null })}>
                    {m.map_devices_bring_unplaced()}
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              {linkable && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onLink(device.id)}>
                    <CableIcon />
                    {m.map_devices_link()}
                  </DropdownMenuItem>
                </>
              )}
              {placed && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => onPlace(device.id, { areaId: null, side: null, position: null })}
                  >
                    <Trash2Icon />
                    {m.map_devices_remove()}
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  );
}
