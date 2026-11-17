import { ArrowDownIcon, ArrowUpIcon, CableIcon, TriangleAlertIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";

import { formatBitRate } from "#/lib/traffic";
import type { DevicePort } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { portStatusLabel } from "#/routes/devices_deviceId/components/ports-table";

/*===== Port Panel =====*/
// The switch's front panel, drawn: every physical port where it sits on the box (odd numbers on top, even below, in
// banks of twelve, a stack's members one under another), lit by its state. It answers "which ports are in use, and
// where is the uplink?" at a glance, which the table below answers only row by row. Picking a port charts it.
//
// The panel is a picture of a physical object, so it stays left to right in Persian too: port 1 is on the left of the
// real switch. Virtual interfaces (VLANs, port channels) have no socket and sit in a row of chips under it.

/*------ Layout ------*/
const PHYSICAL = /^(Fa|Gi|Te|Tw|Fo|Hu|Eth)(\d+(?:\/\d+)*)$/i;
// Slowest first: on a Fast Ethernet switch the gigabit ports are its uplinks, drawn after the main bank.
const SPEED_ORDER = ["fa", "eth", "gi", "te", "tw", "fo", "hu"];
const BANK = 12;

type Socket = { port: DevicePort; number: number };
type Block = { key: string; banks: Socket[][] };
type Unit = { unit: number | null; blocks: Block[] };

/**
 * Sorts a device's ports onto its front panel. A three-part name (`Gi1/0/24`) is unit / module / port, so a stack's
 * members become separate units; a two-part one (`Gi0/24`) is one box. Each module and port type is a block, cut into
 * banks of twelve. Names that are not a physical port (`Vl1`, `Po10`) come back as `virtual`.
 */
export function layoutPanel(ports: DevicePort[]): { units: Unit[]; virtual: DevicePort[] } {
  const units = new Map<number | null, Map<string, { type: string; module: string; sockets: Socket[] }>>();
  const virtual: DevicePort[] = [];
  for (const port of ports) {
    const match = PHYSICAL.exec(port.name);
    if (!match) {
      virtual.push(port);
      continue;
    }
    const type = match[1].toLowerCase();
    const numbers = match[2].split("/").map(Number);
    const unit = numbers.length >= 3 ? numbers[0] : null;
    const module = numbers.slice(0, -1).join("/");
    const blocks = units.get(unit) ?? new Map();
    units.set(unit, blocks);
    const key = `${type}${module}`;
    const block = blocks.get(key) ?? { type, module, sockets: [] };
    blocks.set(key, block);
    block.sockets.push({ port, number: numbers.at(-1)! });
  }
  return {
    units: [...units.entries()]
      .toSorted(([a], [b]) => (a ?? 0) - (b ?? 0))
      .map(([unit, blocks]) => ({
        unit,
        blocks: [...blocks.entries()]
          .toSorted(
            ([, a], [, b]) =>
              a.module.localeCompare(b.module, "en", { numeric: true }) ||
              SPEED_ORDER.indexOf(a.type) - SPEED_ORDER.indexOf(b.type),
          )
          .map(([key, block]) => {
            const sockets = block.sockets.toSorted((a, b) => a.number - b.number);
            const banks: Socket[][] = [];
            for (let start = 0; start < sockets.length; start += BANK) banks.push(sockets.slice(start, start + BANK));
            return { key, banks };
          }),
      })),
    virtual,
  };
}

/*------ Port State ------*/
type Look = "up" | "down" | "other";

function lookOf(port: DevicePort): Look {
  if (port.operStatus === "up") return "up";
  if (port.operStatus === "down" || port.operStatus === "lowerLayerDown") return "down";
  return "other";
}

// A socket lit green when up, a dark empty hole when down, dashed when the switch reports anything else (not present,
// dormant, testing). Only the picked port takes the mint ring: one lit thing.
const SOCKET_LOOK: Record<Look, string> = {
  up: "bg-success-surface ring-success/45",
  down: "bg-background ring-border",
  other: "bg-background ring-transparent outline-1 outline-dashed outline-muted-foreground/50 -outline-offset-1",
};

/*===== Component =====*/

export function PortPanel({
  ports,
  model,
  selectedId,
  onSelect,
}: {
  ports: DevicePort[];
  model: string | null;
  selectedId: number | null;
  onSelect: (portId: number) => void;
}) {
  const { units, virtual } = layoutPanel(ports);
  // Hovered or focused, the readout below shows that port; otherwise the charted one.
  const [shown, setShown] = useState<number | null>(null);
  const shownPort = ports.find((port) => port.id === (shown ?? selectedId));
  const physical = units.flatMap((unit) => unit.blocks.flatMap((block) => block.banks.flat()));

  /*------ Keyboard ------*/
  // One tab stop for the whole panel (the charted port); the arrows walk the sockets in the order they are drawn:
  // left and right along the columns, up and down between the two rows.
  const panelRef = useRef<HTMLFieldSetElement>(null);
  const order = physical.map((socket) => socket.port.id);
  const focusable = selectedId !== null && order.includes(selectedId) ? selectedId : order[0];
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = order.indexOf(Number((event.target as HTMLElement).dataset.portId));
    if (current < 0) return;
    const step = {
      ArrowRight: 2,
      ArrowLeft: -2,
      ArrowDown: 1,
      ArrowUp: -1,
      Home: -current,
      End: order.length - 1 - current,
    }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = order[Math.min(order.length - 1, Math.max(0, current + step))];
    panelRef.current?.querySelector<HTMLElement>(`[data-port-id="${next}"]`)?.focus();
  };

  /*------ Summary ------*/
  const counts = {
    up: physical.filter((socket) => lookOf(socket.port) === "up").length,
    down: physical.filter((socket) => lookOf(socket.port) !== "up").length,
    errors: ports.filter((port) => port.errors24h > 0).length,
    linked: ports.filter((port) => port.peer).length,
  };

  const socketButton = ({ port, number }: Socket, index: number) => {
    const look = lookOf(port);
    const selected = port.id === selectedId;
    // Odd sockets sit on the top row with the clip below, even ones are drawn upside down, as on the real switch.
    const top = index % 2 === 0;
    return (
      <button
        key={port.id}
        type="button"
        data-port-id={port.id}
        tabIndex={port.id === focusable ? 0 : -1}
        aria-pressed={selected}
        aria-label={m.device_panel_port({ port: port.name, status: portStatusLabel(port.operStatus) })}
        onClick={() => onSelect(port.id)}
        onKeyDown={onKeyDown}
        onPointerEnter={() => setShown(port.id)}
        onPointerLeave={() => setShown(null)}
        onFocus={() => setShown(port.id)}
        onBlur={() => setShown(null)}
        className={`group/socket relative flex size-8 flex-col items-center rounded-sm ring-1 transition duration-100 hover:-translate-y-px focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${top ? "justify-end" : "justify-start"} ${SOCKET_LOOK[look]} ${selected ? "shadow-glow ring-2 ring-primary" : ""}`}
      >
        {/* The status LED, in the corner away from the clip. */}
        <span
          aria-hidden
          className={`absolute start-1 size-1.5 rounded-full ${top ? "top-1" : "bottom-1"} ${look === "up" ? "bg-success" : "bg-muted-foreground/25"}`}
        />
        {port.errors24h > 0 && (
          <span
            aria-hidden
            className={`absolute end-1 size-1.5 rounded-full bg-destructive ${top ? "top-1" : "bottom-1"}`}
          />
        )}
        {/* The RJ45 clip's notch. */}
        <span
          aria-hidden
          className={`h-1 w-3 bg-card ring-1 ring-border/70 ${top ? "rounded-t-sm" : "rounded-b-sm"}`}
        />
        {/* The port's number, as printed on the faceplate. */}
        <span
          aria-hidden
          className={`absolute inset-x-0 text-center font-mono text-caption leading-none tabular-nums ${top ? "top-2.5" : "bottom-2.5"} ${selected ? "text-foreground" : "text-muted-foreground"}`}
        >
          {number}
        </span>
        {/* A link to another device: a mint tick on the panel beside the socket. */}
        {port.peer && (
          <span
            aria-hidden
            className={`absolute inset-x-1.5 h-0.5 rounded-full bg-primary ${top ? "-top-1.5" : "-bottom-1.5"}`}
          />
        )}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/*===== Summary =====*/}
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-success" />
          {m.device_panel_up({ count: counts.up })}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full bg-muted-foreground/40" />
          {m.device_panel_down({ count: counts.down })}
        </li>
        {counts.linked > 0 && (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3 rounded-full bg-primary" />
            {m.device_panel_linked({ count: counts.linked })}
          </li>
        )}
        {counts.errors > 0 && (
          <li className="flex items-center gap-1.5 text-destructive">
            <span aria-hidden className="size-2 rounded-full bg-destructive" />
            {m.device_panel_errors({ count: counts.errors })}
          </li>
        )}
        <li className="ms-auto text-caption">{m.device_panel_hint()}</li>
      </ul>

      {/*===== Chassis =====*/}
      {/* Left to right from the scroll box out, so a narrow screen starts at port 1; `relative` keeps the hidden legend
          inside the box, or it would widen the page. */}
      <div dir="ltr" className="relative overflow-x-auto rounded-xl bg-card p-2 shadow-sm ring-1 ring-border">
        <fieldset ref={panelRef} className="m-0 flex w-fit min-w-full flex-col gap-2 border-0 p-0">
          <legend className="sr-only">{m.device_panel_label()}</legend>
          {units.map(({ unit, blocks }) => (
            <div
              key={unit ?? "box"}
              className="flex items-center gap-5 rounded-lg bg-muted px-4 py-3 ring-1 ring-border"
            >
              {/* The badge a real faceplate carries: model, and the member's number in a stack. */}
              <div className="flex shrink-0 flex-col gap-1">
                <span className="font-mono text-caption font-medium tracking-wide text-muted-foreground">
                  {model ?? "—"}
                </span>
                {units.length > 1 && unit !== null && (
                  <span className="text-caption text-muted-foreground">{m.device_panel_unit({ unit })}</span>
                )}
              </div>
              {/* The ports at the far end, as on the box: a Cisco faceplate has its badge and LEDs on the left. */}
              <div className="ms-auto flex gap-5">
                {blocks.map((block) => (
                  <div key={block.key} className="flex gap-3">
                    {block.banks.map((bank, bankIndex) => (
                      <div key={bankIndex} className="grid grid-flow-col grid-rows-2 gap-x-1 gap-y-2.5 py-1.5">
                        {bank.map((socket, index) => socketButton(socket, index))}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </fieldset>
      </div>

      {/*===== Readout =====*/}
      {/* What the panel can't print on a socket: the hovered or focused port, else the charted one. */}
      {shownPort && <PortReadout port={shownPort} />}

      {/*===== Virtual =====*/}
      {virtual.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-caption text-muted-foreground">{m.device_panel_virtual()}</span>
          {virtual.map((port) => {
            const selected = port.id === selectedId;
            return (
              <button
                key={port.id}
                type="button"
                dir="ltr"
                aria-pressed={selected}
                aria-label={m.device_panel_port({ port: port.name, status: portStatusLabel(port.operStatus) })}
                onClick={() => onSelect(port.id)}
                onPointerEnter={() => setShown(port.id)}
                onPointerLeave={() => setShown(null)}
                onFocus={() => setShown(port.id)}
                onBlur={() => setShown(null)}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 font-mono text-caption ring-1 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring ${selected ? "bg-card text-foreground ring-2 ring-primary" : "bg-card text-muted-foreground ring-border"}`}
              >
                <span
                  aria-hidden
                  className={`size-1.5 rounded-full ${lookOf(port) === "up" ? "bg-success" : "bg-muted-foreground/40"}`}
                />
                {port.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/*===== Readout =====*/

const rate = (bps: number | null) => (bps === null ? "—" : formatBitRate(bps));

/** One port's facts in a line: name, state, speed, both rates, errors, what is at the other end and its description. */
function PortReadout({ port }: { port: DevicePort }) {
  const up = lookOf(port) === "up";
  return (
    <div
      aria-live="polite"
      className="flex min-h-11 flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-card px-4 py-2 text-body-sm shadow-sm ring-1 ring-border"
    >
      <span className="flex items-center gap-2">
        <span aria-hidden className={`size-2 rounded-full ${up ? "bg-success" : "bg-muted-foreground/40"}`} />
        <bdi dir="ltr" className="font-mono font-medium">
          {port.name}
        </bdi>
        <span className="text-muted-foreground">{portStatusLabel(port.operStatus)}</span>
      </span>
      {port.speedMbps ? <span className="tabular-nums">{formatBitRate(port.speedMbps * 1e6)}</span> : null}
      <span className="flex items-center gap-3 text-muted-foreground tabular-nums">
        <span className="flex items-center gap-1" title={m.device_port_in()}>
          <ArrowDownIcon aria-hidden className="size-3.5" />
          <span className="sr-only">{m.device_port_in()}</span>
          {rate(port.inBps)}
        </span>
        <span className="flex items-center gap-1" title={m.device_port_out()}>
          <ArrowUpIcon aria-hidden className="size-3.5" />
          <span className="sr-only">{m.device_port_out()}</span>
          {rate(port.outBps)}
        </span>
      </span>
      {port.errors24h > 0 && (
        <span className="flex items-center gap-1.5 text-destructive">
          <TriangleAlertIcon aria-hidden className="size-3.5" />
          {m.device_panel_errors_count({ count: port.errors24h })}
        </span>
      )}
      {port.peer && (
        <span className="flex items-center gap-1.5">
          <CableIcon aria-hidden className="size-3.5 text-brand-text" />
          <bdi dir="ltr">
            {port.peer.name}
            {port.peer.port && <span className="text-muted-foreground"> {port.peer.port}</span>}
          </bdi>
        </span>
      )}
      {port.alias && (
        <bdi dir="ltr" className="ms-auto max-w-64 truncate text-caption text-muted-foreground" title={port.alias}>
          {port.alias}
        </bdi>
      )}
    </div>
  );
}
