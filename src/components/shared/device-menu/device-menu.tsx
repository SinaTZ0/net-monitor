import { useSetAtom } from "jotai";
import { EllipsisVerticalIcon, ScrollTextIcon, SquareTerminalIcon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import type { MouseEvent } from "react";

import { openTerminalAtom } from "#/atoms/terminal";
import { Button } from "#/components/primitive/button/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuFooter,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuItemContent,
  DropdownMenuItemDescription,
  DropdownMenuItemMedia,
  DropdownMenuItemTitle,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#/components/primitive/dropdown-menu/dropdown-menu";
import { Kbd, KbdGroup } from "#/components/primitive/kbd/kbd";
import { DeviceGlyph } from "#/components/shared/device-icon/device-icon";
import { DeviceStateBadge } from "#/components/shared/device-state/device-state";
import type { DeviceIcon, DeviceKind, DeviceState } from "#/lib/network-constants";
import { m } from "#/paraglide/messages";

/*===== Device Menu =====*/
// A switch's actions, for admins: from its ⋮ button, or a right-click on it (its box on the map, its row on the devices
// page). For now it opens terminals (`TerminalDock`).
//
// The browser's own menu stays one step away: a right-click while a device menu is open closes it and lets the
// browser's menu open instead, and Shift with the right-click always gives the browser's.

/*------ Right-Clicks While a Menu Is Open ------*/
// The menu closes on any press outside it, and the right button's press comes before its `contextmenu` event, so by
// then the menu is already closed. Whether one was open is read at the press instead, by a listener on `window` in the
// capture phase: it runs before every other, the menu's own included.
const openMenus = new Set<string>();
let browserMenuNext = false;
let watching = false;

function watchRightPresses() {
  if (watching) return;
  watching = true;
  window.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button === 2) browserMenuNext = openMenus.size > 0;
    },
    { capture: true },
  );
}

/** A point on the screen as the menu's anchor: where the right-click was. */
const pointAnchor = (x: number, y: number) => ({
  getBoundingClientRect: () => DOMRect.fromRect({ x, y, width: 0, height: 0 }),
});
type Anchor = ReturnType<typeof pointAnchor>;

export type DeviceMenuState = {
  open: boolean;
  anchor: Anchor | null;
  onOpenChange: (open: boolean) => void;
  /** For the device's element: opens the menu where it was right-clicked. */
  onContextMenu: (event: MouseEvent<HTMLElement>) => void;
};

/** The menu's state, shared by the device's element (its right-click) and its `DeviceMenu`. */
export function useDeviceMenu(): DeviceMenuState {
  const id = useId();
  const [open, setOpenState] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);

  // Kept beside the state, synchronously: the right press reads it before React renders again.
  const setOpen = useCallback(
    (next: boolean) => {
      if (next) openMenus.add(id);
      else openMenus.delete(id);
      setOpenState(next);
    },
    [id],
  );
  useEffect(() => {
    watchRightPresses();
    return () => {
      openMenus.delete(id);
    };
  }, [id]);

  // Only the ⋮ button opens it through here: it is placed by the button.
  const onOpenChange = useCallback(
    (next: boolean) => {
      if (next) setAnchor(null);
      setOpen(next);
    },
    [setOpen],
  );

  const onContextMenu = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.shiftKey) return;
      if (browserMenuNext || openMenus.size > 0) {
        browserMenuNext = false;
        setOpen(false);
        return;
      }
      event.preventDefault();
      // From the keyboard (the menu key, Shift+F10) there is no pointer: the menu opens at the element's corner.
      const fromKeyboard = event.clientX === 0 && event.clientY === 0;
      const box = event.currentTarget.getBoundingClientRect();
      setAnchor(fromKeyboard ? pointAnchor(box.left, box.bottom) : pointAnchor(event.clientX, event.clientY));
      setOpen(true);
    },
    [setOpen],
  );

  return { open, anchor, onOpenChange, onContextMenu };
}

/** What the menu shows of its device: who it is in the header, and whether it is answering. */
export type DeviceMenuDevice = {
  id: number;
  name: string;
  kind: DeviceKind;
  icon?: DeviceIcon | null;
  mgmtIp: string;
  model?: string | null;
  state: DeviceState;
};

/**
 * The ⋮ button and the menu it opens. Pass the state `useDeviceMenu` made, whose `onContextMenu` the device's element
 * takes too.
 *
 * The menu is headed by the device as a card (its icon, name, address, model and state), so a right-click far from
 * the device's name still says which switch it is about. Each action says in a line what it opens.
 */
export function DeviceMenu({
  device,
  state,
  triggerClassName,
}: {
  device: DeviceMenuDevice;
  state: DeviceMenuState;
  triggerClassName?: string;
}) {
  const openTerminal = useSetAtom(openTerminalAtom);
  const open = (monitor: boolean) => openTerminal({ deviceId: device.id, deviceName: device.name, monitor });
  // Down, or cut off behind one: SSH will most likely time out. The actions stay: the state may be a poll behind.
  const notAnswering = device.state === "down" || device.state === "unreachable";

  return (
    // Not modal: a modal menu covers the page, and the right-click that should reach the browser would land on it.
    <DropdownMenu open={state.open} onOpenChange={state.onOpenChange} modal={false}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={m.device_menu_open({ name: device.name })}
            className={triggerClassName}
          />
        }
      >
        <EllipsisVerticalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" anchor={state.anchor ?? undefined} className="w-auto max-w-sm min-w-72">
        <DropdownMenuGroup>
          {/*===== Device =====*/}
          <DropdownMenuLabel variant="header">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-card text-brand-text ring-1 ring-border">
              <DeviceGlyph device={device} aria-hidden className="size-5" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <bdi dir="ltr" className="truncate text-body-sm">
                {device.name}
              </bdi>
              <span className="truncate text-caption font-normal text-muted-foreground">
                <bdi dir="ltr" className="font-mono tabular-nums">
                  {device.mgmtIp}
                </bdi>
                {device.model && (
                  <>
                    {" · "}
                    <bdi dir="ltr">{device.model}</bdi>
                  </>
                )}
              </span>
            </span>
            <DeviceStateBadge state={device.state} className="self-start" />
            {notAnswering && (
              <span className="flex basis-full items-start gap-2 text-caption font-normal text-warning">
                <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                {m.device_menu_not_answering()}
              </span>
            )}
          </DropdownMenuLabel>

          {/*===== Actions =====*/}
          <DropdownMenuItem onClick={() => open(false)}>
            <DropdownMenuItemMedia>
              <SquareTerminalIcon />
            </DropdownMenuItemMedia>
            <DropdownMenuItemContent>
              <DropdownMenuItemTitle>{m.device_menu_ssh()}</DropdownMenuItemTitle>
              <DropdownMenuItemDescription>{m.device_menu_ssh_hint()}</DropdownMenuItemDescription>
            </DropdownMenuItemContent>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => open(true)}>
            <DropdownMenuItemMedia>
              <ScrollTextIcon />
            </DropdownMenuItemMedia>
            <DropdownMenuItemContent>
              <DropdownMenuItemTitle>{m.device_menu_ssh_monitor()}</DropdownMenuItemTitle>
              <DropdownMenuItemDescription>{m.device_menu_ssh_monitor_hint()}</DropdownMenuItemDescription>
            </DropdownMenuItemContent>
          </DropdownMenuItem>
        </DropdownMenuGroup>

        {/*===== Browser Menu =====*/}
        {/* For a mouse only: on touch there is no right-click to change. The words are for sighted users; the
            behaviour is the browser's own convention. */}
        <DropdownMenuFooter aria-hidden className="pointer-coarse:hidden">
          <KbdGroup>
            <Kbd>Shift</Kbd>+<Kbd>{m.device_menu_right_click()}</Kbd>
          </KbdGroup>
          {m.device_menu_browser_menu()}
        </DropdownMenuFooter>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
