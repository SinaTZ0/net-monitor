import { useSetAtom } from "jotai";
import { EllipsisVerticalIcon, ScrollTextIcon, SquareTerminalIcon } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import type { MouseEvent } from "react";

import { openTerminalAtom } from "#/atoms/terminal";
import { Button } from "#/components/primitive/button/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "#/components/primitive/dropdown-menu/dropdown-menu";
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

/**
 * The ⋮ button and the menu it opens. Pass the state `useDeviceMenu` made, whose `onContextMenu` the device's element
 * takes too.
 */
export function DeviceMenu({
  device,
  state,
  triggerClassName,
}: {
  device: { id: number; name: string };
  state: DeviceMenuState;
  triggerClassName?: string;
}) {
  const openTerminal = useSetAtom(openTerminalAtom);
  const open = (monitor: boolean) => openTerminal({ deviceId: device.id, deviceName: device.name, monitor });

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
      <DropdownMenuContent align="end" anchor={state.anchor ?? undefined} className="min-w-56 whitespace-nowrap">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <bdi dir="ltr">{device.name}</bdi>
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={() => open(false)}>
            <SquareTerminalIcon />
            {m.device_menu_ssh()}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => open(true)}>
            <ScrollTextIcon />
            {m.device_menu_ssh_monitor()}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
