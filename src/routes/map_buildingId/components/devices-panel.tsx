import { useNavigate } from "@tanstack/react-router";
import {
  EllipsisVerticalIcon,
  GripVerticalIcon,
  HourglassIcon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  WrenchIcon,
} from "lucide-react";
import { useState } from "react";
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
import { isPlaced, isStubCore } from "#/components/shared/building-map/build-map-graph";
import { DEVICE_DRAG_TYPE, useShowDevice } from "#/components/shared/building-map/building-map";
import type { Placement, Placements } from "#/components/shared/building-map/building-map";
import { DEVICE_KIND_ICON } from "#/components/shared/building-map/device-node";
import { DeviceStateIcon } from "#/components/shared/device-state/device-state";
import { normalizePersianText } from "#/lib/persian-text";
import { formatNumber } from "#/lib/locale";
import { toLatinDigits } from "#/lib/digits";
import type { MapArea, MapDevice, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Devices Panel =====*/
// Beside the canvas in arrange mode: the building's devices by where they are, the ones not on the map first. A row is
// dragged onto a floor to place it there; a placed one is clicked to find it on the canvas. Dragging takes a pointer,
// so each row's menu places it too (on a floor, laid out there) and takes it off the map (WCAG 2.5.7).

type Group = { key: string; title: string; hint?: string; devices: MapDevice[]; placed: boolean };

export function DevicesPanel({
  snapshot,
  placements,
  onPlace,
  onAdd,
}: {
  snapshot: MapSnapshot;
  placements: Placements;
  onPlace: (deviceId: number, placement: Placement) => void;
  onAdd: () => void;
}) {
  const [query, setQuery] = useState("");
  const showDevice = useShowDevice();

  /*------ Devices Where Arranging Put Them ------*/
  const own = snapshot.devices
    .filter((device) => device.buildingId === snapshot.building.id)
    .map((device) => ({ ...device, ...placements.get(device.id) }));
  const needle = toLatinDigits(normalizePersianText(query)).toLowerCase();
  const matches = needle
    ? own.filter((device) => device.name.toLowerCase().includes(needle) || device.mgmtIp.includes(needle))
    : own;

  /*------ Groups ------*/
  // Floors from the top down, then the outside areas, as the canvas stacks them.
  const floors = snapshot.areas.toSorted(
    (first, second) => Number(first.kind === "outside") - Number(second.kind === "outside") || second.sort - first.sort,
  );
  const groups: Group[] = [
    {
      key: "unplaced",
      title: m.map_devices_unplaced(),
      hint: m.map_devices_unplaced_hint(),
      devices: matches.filter((device) => !isPlaced(device) && !isStubCore(device)),
      placed: false,
    },
    ...floors.map((area) => ({
      key: `area-${area.id}`,
      title: area.name,
      devices: matches.filter((device) => device.areaId === area.id && !isStubCore(device)),
      placed: true,
    })),
    {
      key: "off-floor",
      title: m.map_devices_off_floor(),
      devices: matches.filter((device) => device.areaId === null && device.position !== null && !isStubCore(device)),
      placed: true,
    },
    { key: "tags", title: m.map_devices_core_tags(), devices: matches.filter(isStubCore), placed: false },
  ].filter((group) => group.devices.length > 0);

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
            <Button size="sm" variant="outline" onClick={onAdd}>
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
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {groups.length === 0 ? (
            <p className="p-3 text-body-sm text-muted-foreground">{m.map_devices_none()}</p>
          ) : (
            groups.map((group) => (
              <section key={group.key} aria-labelledby={`map-devices-${group.key}`} className="mb-3 last:mb-0">
                <h3
                  id={`map-devices-${group.key}`}
                  className="flex items-baseline justify-between gap-2 px-2 py-1 text-caption font-medium text-muted-foreground"
                >
                  {group.title}
                  <span className="tabular-nums">{formatNumber(group.devices.length)}</span>
                </h3>
                {group.hint && <p className="px-2 pb-1 text-caption text-muted-foreground">{group.hint}</p>}
                <ul className="flex flex-col">
                  {group.devices.map((device) => (
                    <DeviceRow
                      key={device.id}
                      device={device}
                      placed={group.placed}
                      floors={floors}
                      onPlace={onPlace}
                      onShow={showDevice}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}

/*===== Row =====*/

function DeviceRow({
  device,
  placed,
  floors,
  onPlace,
  onShow,
}: {
  device: MapDevice;
  placed: boolean;
  floors: MapArea[];
  onPlace: (deviceId: number, placement: Placement) => void;
  onShow: (deviceId: number) => void;
}) {
  const navigate = useNavigate();
  const Icon = DEVICE_KIND_ICON[device.kind];
  // A core without a position is its port tags: dragged onto a floor it becomes a box; a menu has nothing to offer.
  const tags = isStubCore(device);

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
        title={placed ? undefined : m.map_devices_drag({ name: device.name })}
        className="flex cursor-grab items-center gap-2 rounded-md ps-1 pe-0.5 hover:bg-muted active:cursor-grabbing"
      >
        <GripVerticalIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
        <Icon aria-hidden className="size-4 shrink-0 text-brand-text" />
        {placed ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer rounded-sm py-1.5 outline-none focus-visible:outline-2 focus-visible:outline-ring"
            aria-label={m.map_devices_show({ name: device.name })}
            onClick={() => onShow(device.id)}
          >
            {text}
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 py-1.5">{text}</span>
        )}
        {device.pending ? (
          <span className="inline-flex shrink-0">
            <HourglassIcon aria-hidden className="size-4 text-muted-foreground" />
            <span className="sr-only">{m.map_device_waiting()}</span>
          </span>
        ) : (
          <DeviceStateIcon state={device.state} />
        )}
        {!tags && (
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
                <DropdownMenuLabel>{m.map_devices_place_on()}</DropdownMenuLabel>
                {floors
                  .filter((floor) => floor.id !== device.areaId)
                  .map((floor) => (
                    // Laid out on the floor, below what is there: no position to pick without a pointer.
                    <DropdownMenuItem
                      key={floor.id}
                      onClick={() => onPlace(device.id, { areaId: floor.id, side: null, position: null })}
                    >
                      {floor.name}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuGroup>
              {device.pending && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() =>
                      void navigate({ to: "/settings/setup/$deviceId", params: { deviceId: String(device.id) } })
                    }
                  >
                    <WrenchIcon />
                    {m.setup_start()}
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
