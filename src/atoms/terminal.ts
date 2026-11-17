import { atom } from "jotai";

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
  if (get(activeTerminalAtom) === key) set(activeTerminalAtom, rest[Math.min(index, rest.length - 1)]?.key ?? null);
});
