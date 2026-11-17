import { useEffect, useRef } from "react";
import type { Terminal } from "@xterm/xterm";

import type { TerminalTab } from "#/atoms/terminal";
import { describeApiFailure } from "#/lib/api-error";
import { client } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Terminal View =====*/
// One switch's terminal: xterm.js in the page, the switch's output streamed from `terminal.open`, and the keys sent back
// through `terminal.input`. Unmounting it ends the stream, and with it the SSH session.

export type TerminalStatus =
  { kind: "connecting" } | { kind: "open" } | { kind: "ended" } | { kind: "failed"; message: string };

/** The bounds `terminal.open` and `terminal.resize` take. */
const clampSize = (cols: number, rows: number) => ({
  cols: Math.min(500, Math.max(20, cols)),
  rows: Math.min(200, Math.max(5, rows)),
});
/** `terminal.input` takes this much in one call; a longer paste goes in several, in order. */
const MAX_INPUT_CHARS = 16_384;
/** A drag of the window resizes the terminal many times; the switch is told once it settles. */
const RESIZE_SETTLE_MS = 150;

/** The terminal in the page's own colours and monospace font, read from the theme's variables. */
function readTheme() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => style.getPropertyValue(name).trim();
  return {
    // Without the Persian face the stack ends with: it is proportional, and on a machine with none of the monospace
    // faces before it, the terminal's grid of equal cells would space its letters apart.
    fontFamily: token("--font-mono")
      .split(",")
      .filter((family) => !family.includes("Vazirmatn"))
      .join(","),
    theme: {
      background: token("--card"),
      foreground: token("--card-foreground"),
      cursor: token("--ring"),
      cursorAccent: token("--card"),
      selectionBackground: token("--accent"),
      selectionForeground: token("--accent-foreground"),
    },
  };
}

export function TerminalView({
  tab,
  active,
  onStatus,
}: {
  tab: TerminalTab;
  /** The tab shown: it takes the keyboard's focus. */
  active: boolean;
  onStatus: (key: string, status: TerminalStatus) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const { key, deviceId, monitor } = tab;

  // Read by the terminal made later, once it is ready.
  const activeRef = useRef(active);
  useEffect(() => {
    activeRef.current = active;
    if (active) terminalRef.current?.focus();
  }, [active]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = new AbortController();
    let disposed = false;
    let cleanUp = () => {};

    void (async () => {
      const { Terminal, FitAddon } = await import("#/routes/site_layout/components/xterm");
      // Development's strict mode mounts twice: the first mount is gone by now, before it signed in to anything.
      if (disposed) return;

      /*------ Terminal ------*/
      const { fontFamily, theme } = readTheme();
      const terminal = new Terminal({ fontFamily, theme, fontSize: 13, cursorBlink: true, scrollback: 5000 });
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(host);
      fit.fit();
      terminalRef.current = terminal;
      if (activeRef.current) terminal.focus();
      // A hidden tab, or a column switched off, has no size: it is fitted when shown again. Placed in a column, it may
      // come after `active` focused it, while it was out of the page: the focus that went nowhere is taken here.
      const sizeObserver = new ResizeObserver(() => {
        if (host.clientWidth === 0) return;
        fit.fit();
        if (activeRef.current && document.activeElement === document.body) terminal.focus();
      });
      sizeObserver.observe(host);
      // The theme switches by a class on the root element.
      const themeObserver = new MutationObserver(() => {
        terminal.options.theme = readTheme().theme;
      });
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

      /*------ Keys ------*/
      // One call at a time, so keys arrive in order; keys typed meanwhile go in the next call together.
      let sessionId: string | null = null;
      let pending = "";
      let sending = false;
      const send = async () => {
        if (sending || sessionId === null) return;
        sending = true;
        try {
          while (pending !== "" && !controller.signal.aborted) {
            const data = pending.slice(0, MAX_INPUT_CHARS);
            pending = pending.slice(data.length);
            await client.terminal.input({ sessionId, data });
          }
        } catch {
          // The session is gone: the stream below says so.
          pending = "";
        } finally {
          sending = false;
        }
      };
      terminal.onData((data) => {
        pending += data;
        void send();
      });

      /*------ Size ------*/
      let resizeTimer: ReturnType<typeof setTimeout> | undefined;
      terminal.onResize(({ cols, rows }) => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (sessionId === null) return;
          client.terminal.resize({ sessionId, ...clampSize(cols, rows) }).catch(() => {});
        }, RESIZE_SETTLE_MS);
      });

      cleanUp = () => {
        clearTimeout(resizeTimer);
        sizeObserver.disconnect();
        themeObserver.disconnect();
        terminal.dispose();
        terminalRef.current = null;
      };

      /*------ Stream ------*/
      // What happens to the session is told below the terminal, in the page: xterm.js can't lay out Persian text.
      onStatus(key, { kind: "connecting" });
      try {
        const stream = await client.terminal.open(
          { deviceId, monitor, ...clampSize(terminal.cols, terminal.rows) },
          { signal: controller.signal },
        );
        for await (const event of stream) {
          if (event.kind === "ready") {
            sessionId = event.sessionId;
            onStatus(key, { kind: "open" });
            // Typed while it was signing in.
            void send();
          } else {
            terminal.write(event.data);
          }
        }
        sessionId = null;
        onStatus(key, { kind: "ended" });
      } catch (error) {
        if (controller.signal.aborted) return;
        const opened = sessionId !== null;
        sessionId = null;
        const message = describeApiFailure({ error, fallback: m.terminal_failed() }).message ?? m.terminal_failed();
        onStatus(key, opened ? { kind: "ended" } : { kind: "failed", message });
      }
    })();

    return () => {
      disposed = true;
      controller.abort();
      cleanUp();
    };
    // The tab's key, switch and mode are fixed for its life, and `onStatus` is the dock's stable setter: this runs once.
  }, [key, deviceId, monitor, onStatus]);

  // Always left to right: a switch's terminal is ASCII, whatever the page's language.
  return <div ref={hostRef} dir="ltr" className="size-full overflow-hidden" />;
}
