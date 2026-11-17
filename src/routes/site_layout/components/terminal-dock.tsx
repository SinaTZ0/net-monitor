import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { ChevronDownIcon, ChevronUpIcon, RotateCcwIcon, ScrollTextIcon, SquareTerminalIcon, XIcon } from "lucide-react";
import { useCallback, useState } from "react";

import {
  activeTerminalAtom,
  closeTerminalAtom,
  openTerminalAtom,
  terminalDockFoldedAtom,
  terminalTabsAtom,
} from "#/atoms/terminal";
import type { TerminalTab } from "#/atoms/terminal";
import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { cn } from "#/lib/utils";
import { m } from "#/paraglide/messages";
import { TerminalView } from "#/routes/site_layout/components/terminal-view";
import type { TerminalStatus } from "#/routes/site_layout/components/terminal-view";

/*===== Terminal Dock =====*/
// The terminals an admin opened from a device's menu, docked at the bottom of every page: a tab per terminal, the one
// shown below. It stays at the bottom of the window while the page scrolls. Folded, only the tabs show; the terminals
// keep running, since unmounting one would end its session.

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

export function TerminalDock() {
  const tabs = useAtomValue(terminalTabsAtom);
  const [active, setActive] = useAtom(activeTerminalAtom);
  const [folded, setFolded] = useAtom(terminalDockFoldedAtom);
  const closeTerminal = useSetAtom(closeTerminalAtom);
  const openTerminal = useSetAtom(openTerminalAtom);
  const [statuses, setStatuses] = useState<Record<string, TerminalStatus>>({});
  const onStatus = useCallback(
    (key: string, status: TerminalStatus) => setStatuses((previous) => ({ ...previous, [key]: status })),
    [],
  );

  if (tabs.length === 0) return null;
  const shown = tabs.find((tab) => tab.key === active) ?? tabs[0];

  /** A terminal that ended or failed opens again as a new tab in its place. */
  const reopen = (tab: TerminalTab) => {
    closeTerminal(tab.key);
    openTerminal({ deviceId: tab.deviceId, deviceName: tab.deviceName, monitor: tab.monitor });
  };

  return (
    <section aria-label={m.terminal_dock_label()} className="sticky bottom-0 z-30 border-t bg-card shadow-lg">
      {/*===== Tabs =====*/}
      <div className="flex items-center gap-1 border-b px-2 py-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const status = statuses[tab.key] ?? { kind: "connecting" };
            const isShown = tab.key === shown?.key;
            const Icon = tab.monitor ? ScrollTextIcon : SquareTerminalIcon;
            return (
              <div
                key={tab.key}
                className={cn(
                  "flex shrink-0 items-center rounded-md ps-1",
                  isShown ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  aria-current={isShown}
                  title={tab.monitor ? m.device_menu_ssh_monitor() : m.device_menu_ssh()}
                  className="flex items-center gap-2 rounded-sm px-1.5 py-1 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring"
                  onClick={() => {
                    setActive(tab.key);
                    setFolded(false);
                  }}
                >
                  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", STATUS_DOT[status.kind])} />
                  <Icon aria-hidden className="size-4 shrink-0" />
                  <bdi dir="ltr" className="font-medium">
                    {tab.deviceName}
                  </bdi>
                  <span className="sr-only">{STATUS_LABEL[status.kind]()}</span>
                </button>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={m.terminal_close({ name: tab.deviceName })}
                  onClick={() => closeTerminal(tab.key)}
                >
                  <XIcon />
                </Button>
              </div>
            );
          })}
        </div>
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

      {/*===== Terminals =====*/}
      {/* Hidden, not removed, while folded or behind another tab: each keeps its session. */}
      <div className={cn("relative h-terminal-dock", folded && "hidden")}>
        {tabs.map((tab) => {
          const status = statuses[tab.key];
          const isShown = tab.key === shown?.key;
          return (
            <div key={tab.key} className={cn("absolute inset-0 flex flex-col", !isShown && "invisible")}>
              <div className="min-h-0 flex-1 p-2">
                <TerminalView tab={tab} active={isShown && !folded} onStatus={onStatus} />
              </div>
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
                    <Button variant="outline" size="sm" onClick={() => reopen(tab)}>
                      <RotateCcwIcon data-icon="inline-start" />
                      {m.terminal_reopen()}
                    </Button>
                  )}
                </output>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
