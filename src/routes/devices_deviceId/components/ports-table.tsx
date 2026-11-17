import { Link } from "@tanstack/react-router";

import { formatNumber } from "#/lib/locale";
import { formatBitRate } from "#/lib/traffic";
import type { DevicePort } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Ports Table =====*/
// Every port of the device (PLAN.md 3.7): status, speed, traffic now, errors over the last day, and what is at the
// other end. A port's name charts it above.

/** A port's state in words: up, down (down or below a down layer), or what the switch reports otherwise. */
export function portStatusLabel(status: string | null): string {
  if (status === "up") return m.port_status_up();
  if (status === "down" || status === "lowerLayerDown") return m.port_status_down();
  return status ?? "—";
}

function PortStatus({ status }: { status: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className={`size-2 rounded-full ${status === "up" ? "bg-success" : "bg-muted-foreground/40"}`}
      />
      {portStatusLabel(status)}
    </span>
  );
}

export function PortsTable({
  ports,
  selectedId,
  onSelect,
}: {
  ports: DevicePort[];
  selectedId: number | null;
  onSelect: (portId: number) => void;
}) {
  const cell = "px-3 py-2";
  return (
    <div className="relative overflow-x-auto rounded-lg bg-card shadow-sm ring-1 ring-border">
      <table className="w-full text-body-sm">
        <caption className="sr-only">{m.device_ports_title()}</caption>
        <thead className="bg-muted text-start text-kicker text-muted-foreground ltr:tracking-wider ltr:uppercase">
          <tr>
            <th scope="col" className={`${cell} text-start font-medium`}>
              {m.device_port()}
            </th>
            <th scope="col" className={`${cell} text-start font-medium`}>
              {m.device_port_description()}
            </th>
            <th scope="col" className={`${cell} text-start font-medium`}>
              {m.device_port_status()}
            </th>
            <th scope="col" className={`${cell} text-end font-medium`}>
              {m.device_port_speed()}
            </th>
            <th scope="col" className={`${cell} text-end font-medium`}>
              {m.device_port_in()}
            </th>
            <th scope="col" className={`${cell} text-end font-medium`}>
              {m.device_port_out()}
            </th>
            <th scope="col" className={`${cell} text-end font-medium`}>
              {m.device_port_errors()}
            </th>
            <th scope="col" className={`${cell} text-start font-medium`}>
              {m.device_port_peer()}
            </th>
          </tr>
        </thead>
        <tbody>
          {ports.map((port) => {
            const selected = port.id === selectedId;
            return (
              <tr
                key={port.id}
                className={`border-t ${selected ? "bg-accent" : ""}`}
                aria-current={selected || undefined}
              >
                <th scope="row" className={`${cell} text-start font-medium`}>
                  <button
                    type="button"
                    dir="ltr"
                    className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                    aria-label={m.device_port_chart({ port: port.name })}
                    onClick={() => onSelect(port.id)}
                  >
                    {port.name}
                  </button>
                </th>
                <td className={`${cell} max-w-48 truncate text-muted-foreground`} dir="ltr" title={port.alias}>
                  {port.alias}
                </td>
                <td className={cell}>
                  <PortStatus status={port.operStatus} />
                </td>
                <td className={`${cell} text-end tabular-nums`}>
                  {port.speedMbps ? formatBitRate(port.speedMbps * 1e6) : "—"}
                </td>
                <td className={`${cell} text-end tabular-nums`}>
                  {port.inBps === null ? "—" : formatBitRate(port.inBps)}
                </td>
                <td className={`${cell} text-end tabular-nums`}>
                  {port.outBps === null ? "—" : formatBitRate(port.outBps)}
                </td>
                <td className={`${cell} text-end tabular-nums ${port.errors24h > 0 ? "text-destructive" : ""}`}>
                  {formatNumber(port.errors24h)}
                </td>
                <td className={cell}>
                  {port.peer &&
                    (port.peer.deviceId === null ? (
                      <span dir="ltr">{port.peer.name}</span>
                    ) : (
                      <Link
                        to="/devices/$deviceId"
                        params={{ deviceId: String(port.peer.deviceId) }}
                        dir="ltr"
                        className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
                      >
                        {port.peer.name}
                        {port.peer.port && <span className="text-muted-foreground"> {port.peer.port}</span>}
                      </Link>
                    ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
