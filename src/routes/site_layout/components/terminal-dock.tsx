import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  RotateCcwIcon,
  ScrollTextIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent, RefObject } from "react";
import { createPortal } from "react-dom";

import {
  activeTerminalAtom,
  closeTerminalAtom,
  openTerminalAtom,
  terminalDockFoldedAtom,
  terminalDockHeightAtom,
  terminalDockLayoutAtom,
  terminalSplitHiddenAtom,
  terminalTabsAtom,
} from "#/atoms/terminal";
import type { TerminalTab } from "#/atoms/terminal";
import { Button } from "#/components/primitive/button/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "#/components/primitive/resizable/resizable";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "#/components/primitive/tabs/tabs";
import { ToggleGroup, ToggleGroupItem } from "#/components/primitive/toggle-group/toggle-group";
import { useIsMobile } from "#/hooks/use-mobile";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";
import { TerminalView } from "#/routes/site_layout/components/terminal-view";
import type { TerminalStatus } from "#/routes/site_layout/components/terminal-view";

/*===== Terminal Dock =====*/
// The terminals an admin opened from a device's menu, docked at the bottom of every page: a tab per terminal, and below
// them the one shown, or on a desktop several side by side, each switched on or off by its tab. It stays at the bottom of the window while the page
// scrolls, and its top edge drags to make it taller. Folded, only the tabs show; the terminals keep running.
//
// Each terminal lives in an element of its own (a portal), which the layout places in its tab's panel or its column:
// switching between the two layouts, or opening another terminal beside it, moves the element and keeps the terminal.
// Rendered in place, React would unmount it, and unmounting a terminal ends its session.

const STATUS_DOT: Record<TerminalStatus["kind"], string> = {
  connecting: "bg-warning",
  open: "bg-success",
  ended: "bg-muted-foreground",
  failed: "bg-destructive",
};

const STATUS_LABEL: Record<TerminalStatus["kind"], () => string> = {
  connecting: m.terminal_status_connecting,
  open: m.terminal_status_open,
  ended: m.terminal_status_ended,
  failed: m.terminal_status_failed,
};

/** Narrower than this, a switch's 80-column lines wrap badly: the columns stop shrinking. */
const MIN_COLUMN_PX = 260;

export function TerminalDock() {
  const tabs = useAtomValue(terminalTabsAtom);
  const [active, setActive] = useAtom(activeTerminalAtom);
  const [folded, setFolded] = useAtom(terminalDockFoldedAtom);
  const [layout, setLayout] = useAtom(terminalDockLayoutAtom);
  const [height, setHeight] = useAtom(terminalDockHeightAtom);
  const [splitHidden, setSplitHidden] = useAtom(terminalSplitHiddenAtom);
  const closeTerminal = useSetAtom(closeTerminalAtom);
  const openTerminal = useSetAtom(openTerminalAtom);
  const isMobile = useIsMobile();
  const [statuses, setStatuses] = useState<Record<string, TerminalStatus>>({});
  const onStatus = useCallback(
    (key: string, status: TerminalStatus) => setStatuses((previous) => ({ ...previous, [key]: status })),
    [],
  );
  const hosts = useTerminalHosts(tabs);
  const panesRef = useRef<HTMLDivElement>(null);

  if (tabs.length === 0) return null;
  const canSplit = !isMobile && tabs.length > 1;
  const split = canSplit && layout === "split";
  // Side by side, the columns switched on; one at a time, any of them can be shown.
  const switchedOn = split ? tabs.filter((tab) => !splitHidden.includes(tab.key)) : tabs;
  const visible = switchedOn.length > 0 ? switchedOn : tabs;
  const shown = visible.find((tab) => tab.key === active) ?? visible[0];

  /** A terminal that ended or failed opens again as a new tab in its place. */
  const reopen = (tab: TerminalTab) => {
    closeTerminal(tab.key);
    openTerminal({ deviceId: tab.deviceId, deviceName: tab.deviceName, monitor: tab.monitor });
  };
  const show = (key: string) => {
    setActive(key);
    setFolded(false);
  };
  /** Side by side, a tab switches its column on or off. The last column stays: switching it off would show nothing. */
  const toggleColumns = (keys: string[]) => {
    if (keys.length === 0) return;
    setSplitHidden(tabs.filter((tab) => !keys.includes(tab.key)).map((tab) => tab.key));
    // A column switched on takes the keyboard.
    const added = keys.find((key) => !visible.some((tab) => tab.key === key));
    if (added) setActive(added);
    setFolded(false);
  };
  const closeButton = (tab: TerminalTab) => (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={m.terminal_close({ name: tab.deviceName })}
      onClick={() => closeTerminal(tab.key)}
    >
      <XIcon />
    </Button>
  );

  const pane = (tab: TerminalTab) => (
    <TerminalPane
      host={hosts.get(tab.key)}
      status={statuses[tab.key]}
      // Side by side, the one typed into is marked, like its tab.
      marked={split && tab.key === shown.key}
      onReopen={() => reopen(tab)}
    />
  );

  /*------ Tabs ------*/
  const bar = (
    <div className="flex items-center gap-1 border-b px-2 py-1">
      {split ? (
        /*------ Side by Side: Columns On and Off ------*/
        <ToggleGroup
          multiple
          size="sm"
          spacing={1}
          value={visible.map((tab) => tab.key)}
          onValueChange={(keys) => toggleColumns(keys.map(String))}
          aria-label={m.terminal_split_shown()}
          className="min-w-0 flex-1 overflow-x-auto"
        >
          {tabs.map((tab) => (
            // The toggle and its close button read as one, as a tab and its button do.
            <div
              key={tab.key}
              className="flex shrink-0 items-center rounded-md hover:bg-muted/60 has-aria-pressed:bg-muted"
            >
              <ToggleGroupItem value={tab.key} title={m.terminal_split_toggle()}>
                <TabLabel tab={tab} status={statuses[tab.key]} />
              </ToggleGroupItem>
              {closeButton(tab)}
            </div>
          ))}
        </ToggleGroup>
      ) : (
        /*------ One at a Time: Tabs ------*/
        <TabsList variant="strip" className="min-w-0 flex-1">
          {tabs.map((tab) => (
            // The tab and its close button read as one: the current one's fill and the hover cover both.
            <div
              key={tab.key}
              className="flex shrink-0 items-center rounded-md hover:bg-muted/60 has-data-active:bg-muted"
            >
              <TabsTrigger
                value={tab.key}
                title={tab.monitor ? m.device_menu_ssh_monitor() : m.device_menu_ssh()}
                // The tab that is already shown unfolds the dock again.
                onClick={() => show(tab.key)}
              >
                <TabLabel tab={tab} status={statuses[tab.key]} />
              </TabsTrigger>
              {closeButton(tab)}
            </div>
          ))}
        </TabsList>
      )}
      {canSplit && (
        <Button
          variant={split ? "secondary" : "ghost"}
          size="icon-sm"
          aria-label={m.terminal_side_by_side()}
          aria-pressed={split}
          onClick={() => {
            setLayout(split ? "tabs" : "split");
            setFolded(false);
          }}
        >
          <Columns2Icon />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={folded ? m.terminal_unfold() : m.terminal_fold()}
        aria-expanded={!folded}
        onClick={() => setFolded(!folded)}
      >
        {folded ? <ChevronUpIcon /> : <ChevronDownIcon />}
      </Button>
    </div>
  );

  /*------ Terminals ------*/
  // Hidden, not removed, while folded or behind another tab: each keeps its session.
  const panes = (
    <div
      ref={panesRef}
      className={cn("relative h-terminal-dock", folded && "hidden")}
      // The height the admin dragged it to, in place of the token's default.
      // A phone has no handle, so it keeps the default.
      style={height === null || isMobile ? undefined : ({ "--spacing-terminal-dock": `${height}px` } as CSSProperties)}
    >
      {split ? (
        // Remade with the set of columns, so each one switched on or opened starts with an equal share. A terminal
        // switched off has no place in it, and keeps running out of sight.
        <ResizablePanelGroup key={visible.map((tab) => tab.key).join()} orientation="horizontal">
          {visible.map((tab, index) => (
            <Fragment key={tab.key}>
              {index > 0 && <ResizableHandle withHandle />}
              <ResizablePanel id={tab.key} defaultSize={`${100 / visible.length}`} minSize={MIN_COLUMN_PX}>
                {pane(tab)}
              </ResizablePanel>
            </Fragment>
          ))}
        </ResizablePanelGroup>
      ) : (
        tabs.map((tab) => (
          <TabsContent key={tab.key} value={tab.key} keepMounted className="absolute inset-0">
            {pane(tab)}
          </TabsContent>
        ))
      )}
    </div>
  );

  return (
    <section aria-label={m.terminal_dock_label()} className="sticky bottom-0 z-30 border-t bg-card shadow-lg">
      {!isMobile && !folded && <DockHeightHandle height={height} onHeight={setHeight} panesRef={panesRef} />}

      {split ? (
        // Columns switched on and off: no tabs here, as several show at once.
        <div className="flex flex-col">
          {bar}
          {panes}
        </div>
      ) : (
        <Tabs value={shown.key} onValueChange={(key) => show(String(key))}>
          {bar}
          {panes}
        </Tabs>
      )}

      {/*------ The Terminals Themselves ------*/}
      {tabs.map((tab) => {
        const host = hosts.get(tab.key);
        return (
          host &&
          createPortal(
            // Typing into a column makes its tab the current one. React passes the portal's events to the dock, not to
            // the column the element sits in, so this is the place to hear them.
            <div className="size-full" onFocus={() => setActive(tab.key)}>
              <TerminalView tab={tab} active={tab.key === shown.key && !folded} onStatus={onStatus} />
            </div>,
            host,
            tab.key,
          )
        );
      })}
    </section>
  );
}

/*===== Tab Label =====*/
/** What a tab shows, as a tab or as a toggle: its session's state, its kind, and the switch's name. */
function TabLabel({ tab, status = { kind: "connecting" } }: { tab: TerminalTab; status: TerminalStatus | undefined }) {
  const Icon = tab.monitor ? ScrollTextIcon : SquareTerminalIcon;
  return (
    <>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[status.kind])} />
      <Icon aria-hidden />
      <bdi dir="ltr" className="font-medium">
        {tab.deviceName}
      </bdi>
      <span className="sr-only">{STATUS_LABEL[status.kind]()}</span>
    </>
  );
}

/*===== Terminal Hosts =====*/
/**
 * An element per open terminal, made once and kept until its tab closes: the terminal is rendered into it, and the
 * layout moves it from place to place (`TerminalSlot`).
 */
function useTerminalHosts(tabs: TerminalTab[]): Map<string, HTMLDivElement> {
  const [hosts] = useState(() => new Map<string, HTMLDivElement>());
  // Made during render, so the first render already has a place for it: the dock renders only in the browser, once a
  // terminal is opened.
  for (const tab of tabs) {
    if (!hosts.has(tab.key)) {
      const host = document.createElement("div");
      host.className = "size-full";
      hosts.set(tab.key, host);
    }
  }
  useEffect(() => {
    const open = new Set(tabs.map((tab) => tab.key));
    for (const [key, host] of hosts) {
      if (!open.has(key)) {
        host.remove();
        hosts.delete(key);
      }
    }
  }, [hosts, tabs]);
  return hosts;
}

/** Where a terminal's element goes in the layout. */
function TerminalSlot({ host }: { host: HTMLDivElement }) {
  const place = useCallback(
    (slot: HTMLDivElement | null) => {
      if (!slot) return;
      slot.append(host);
      return () => {
        // The next layout may have taken it already.
        if (host.parentElement === slot) host.remove();
      };
    },
    [host],
  );
  return <div ref={place} className="size-full" />;
}

/*===== Terminal Pane =====*/
/** A terminal's place: the terminal, and below it what happened to its session until it is open. */
function TerminalPane({
  host,
  status,
  marked,
  onReopen,
}: {
  host: HTMLDivElement | undefined;
  status: TerminalStatus | undefined;
  marked: boolean;
  onReopen: () => void;
}) {
  return (
    <div className={cn("flex size-full flex-col", marked && "bg-muted/40")}>
      <div className="min-h-0 flex-1 p-2">{host && <TerminalSlot host={host} />}</div>
      {/*------ Status ------*/}
      {status?.kind !== "open" && (
        <output className="flex min-h-11 items-center gap-3 border-t px-3 py-1.5 text-body-sm text-muted-foreground">
          {status?.kind === "failed" ? (
            <span className="flex-1 text-destructive">{status.message}</span>
          ) : status?.kind === "ended" ? (
            <span className="flex-1">{m.terminal_ended()}</span>
          ) : (
            <span className="flex flex-1 items-center gap-2">
              <Spinner />
              {m.terminal_connecting()}
            </span>
          )}
          {(status?.kind === "ended" || status?.kind === "failed") && (
            <Button variant="outline" size="sm" onClick={onReopen}>
              <RotateCcwIcon data-icon="inline-start" />
              {m.terminal_reopen()}
            </Button>
          )}
        </output>
      )}
    </div>
  );
}

/*===== Height Handle =====*/
// The dock's top edge, dragged up or down. Not a `ResizableHandle`: that one splits a group of panels, and the page
// above the dock isn't one (it scrolls the window). It reads and moves the same way, keys included.

const MIN_HEIGHT_PX = 160;
/** What stays of the page above the dock at its tallest: the top bar and a little more. */
const PAGE_LEFT_PX = 160;
const KEY_STEP_PX = 32;

const maxHeight = () => Math.max(MIN_HEIGHT_PX, window.innerHeight - PAGE_LEFT_PX);
const clampHeight = (px: number) => Math.round(Math.min(maxHeight(), Math.max(MIN_HEIGHT_PX, px)));

function DockHeightHandle({
  height,
  onHeight,
  panesRef,
}: {
  height: number | null;
  /** `null` goes back to the default height. */
  onHeight: (height: number | null) => void;
  panesRef: RefObject<HTMLDivElement | null>;
}) {
  const drag = useRef<{ y: number; height: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const current = () => panesRef.current?.offsetHeight ?? MIN_HEIGHT_PX;

  const onPointerDown = (event: PointerEvent<HTMLHRElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, height: current() };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLHRElement>) => {
    if (!drag.current) return;
    // Up makes it taller.
    onHeight(clampHeight(drag.current.height + drag.current.y - event.clientY));
  };
  const onPointerEnd = () => {
    drag.current = null;
    setDragging(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLHRElement>) => {
    const next =
      event.key === "ArrowUp"
        ? current() + KEY_STEP_PX
        : event.key === "ArrowDown"
          ? current() - KEY_STEP_PX
          : event.key === "Home"
            ? MIN_HEIGHT_PX
            : event.key === "End"
              ? maxHeight()
              : null;
    if (next === null) return;
    event.preventDefault();
    onHeight(clampHeight(next));
  };

  return (
    // A focusable separator is a splitter (WAI-ARIA's window splitter pattern): a widget, which the rules don't know.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <hr
      aria-orientation="horizontal"
      aria-label={m.terminal_resize()}
      aria-valuenow={height ?? undefined}
      aria-valuemin={MIN_HEIGHT_PX}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      data-dragging={dragging || undefined}
      className="absolute inset-x-0 -top-1 z-10 m-0 h-2 cursor-row-resize touch-none border-0 outline-none after:absolute after:inset-x-0 after:top-1/2 after:h-px after:-translate-y-1/2 after:transition-colors hover:after:h-0.5 hover:after:bg-ring/60 focus-visible:after:h-0.5 focus-visible:after:bg-ring data-dragging:after:h-0.5 data-dragging:after:bg-ring"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      // Back to the default height, as a double-click on a panel handle resets it.
      onDoubleClick={() => onHeight(null)}
      onKeyDown={onKeyDown}
    />
  );
}
