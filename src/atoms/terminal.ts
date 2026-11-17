import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

/*===== Open Terminals =====*/
// The terminals open in the dock at the bottom of every page (`TerminalDock`), opened from a device's menu on the map
// or the devices page. Kept above the routes, so a terminal keeps running while the admin moves between pages.

export type TerminalTab = {
  /** This tab's own key: the same switch can be open twice. */
  key: string;
  deviceId: number;
  deviceName: string;
  /** Opened with `terminal monitor`: the switch's log messages show in it. */
  monitor: boolean;
};

/*===== Source State =====*/
export const terminalTabsAtom = atom<TerminalTab[]>([]);
export const activeTerminalAtom = atom<string | null>(null);
/** Folded down to its tab strip, the terminals still running. */
export const terminalDockFoldedAtom = atom(false);
/**
 * Side by side, the terminals switched off in the tab strip: they keep running out of sight. Kept as the hidden ones,
 * so a terminal opened later shows.
 */
export const terminalSplitHiddenAtom = atom<string[]>([]);

/*------ Saved in the Browser ------*/
// Read when first used, not on the server: the dock only renders once a terminal is opened, in the browser.
const SAVED = { getOnInit: true } as const;
/** On a desktop, the terminals one at a time behind tabs, or side by side. A phone always shows them one at a time. */
export const terminalDockLayoutAtom = atomWithStorage<"tabs" | "split">(
  "terminal-dock-layout",
  "tabs",
  undefined,
  SAVED,
);
/** The terminals' height in pixels, as the admin dragged it; `null` is the default (`h-terminal-dock`). */
export const terminalDockHeightAtom = atomWithStorage<number | null>("terminal-dock-height", null, undefined, SAVED);

/*===== Actions =====*/
let nextKey = 0;

/** Opens a new terminal tab on the switch, shows it, and unfolds the dock. */
export const openTerminalAtom = atom(null, (get, set, tab: Omit<TerminalTab, "key">) => {
  nextKey += 1;
  const key = `terminal-${nextKey}`;
  set(terminalTabsAtom, [...get(terminalTabsAtom), { ...tab, key }]);
  set(activeTerminalAtom, key);
  set(terminalDockFoldedAtom, false);
});

/** Closes a tab, which ends its SSH session; the tab beside it is shown in its place. */
export const closeTerminalAtom = atom(null, (get, set, key: string) => {
  const tabs = get(terminalTabsAtom);
  const index = tabs.findIndex((tab) => tab.key === key);
  if (index === -1) return;
  const rest = tabs.filter((tab) => tab.key !== key);
  set(terminalTabsAtom, rest);
  set(
    terminalSplitHiddenAtom,
    get(terminalSplitHiddenAtom).filter((hidden) => hidden !== key),
  );
  if (get(activeTerminalAtom) === key) set(activeTerminalAtom, rest[Math.min(index, rest.length - 1)]?.key ?? null);
});
