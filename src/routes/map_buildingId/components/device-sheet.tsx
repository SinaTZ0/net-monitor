import { Link, getRouteApi } from "@tanstack/react-router";
import { HourglassIcon } from "lucide-react";
import type { ReactNode } from "react";

import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Badge } from "#/components/primitive/badge/badge";
import { DeviceStateBadge } from "#/components/shared/device-state/device-state";
import { formatDate, formatNumber } from "#/lib/locale";
import { DEVICE_KIND_LABEL, DEVICE_SIDE_LABEL } from "#/lib/device-labels";
import type { MapDevice, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Device Sheet =====*/
// A device's summary beside the map (PLAN.md 3.7): its state and since when, what it is, where it is, and its links.
// Its page (`/devices/$deviceId`) has the ports and their traffic.

const dateTime = { dateStyle: "medium", timeStyle: "medium" } as const;
const routeApi = getRouteApi("/_site-layout/_app-layout/map/$buildingId");

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0">
      <dt className="shrink-0 text-body-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end text-body-sm text-foreground">{children}</dd>
    </div>
  );
}

/** Text that reads left to right in every language: addresses, ports, hostnames. */
function Ltr({ children }: { children: ReactNode }) {
  return (
    <span dir="ltr" className="break-all">
      {children}
    </span>
  );
}

export function DeviceSheet({
  snapshot,
  deviceId,
  onClose,
}: {
  snapshot: MapSnapshot;
  deviceId: number | undefined;
  onClose: () => void;
}) {
  const devices = new Map(snapshot.devices.map((device) => [device.id, device]));
  const device = deviceId === undefined ? undefined : devices.get(deviceId);

  return (
    <Sheet open={device !== undefined} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-md">
        {device && <DeviceDetails snapshot={snapshot} device={device} devices={devices} />}
      </SheetContent>
    </Sheet>
  );
}

function DeviceDetails({
  snapshot,
  device,
  devices,
}: {
  snapshot: MapSnapshot;
  device: MapDevice;
  devices: Map<number, MapDevice>;
}) {
  const { viewer } = routeApi.useRouteContext();
  const area = snapshot.areas.find((entry) => entry.id === device.areaId);
  const building = snapshot.buildings.find((entry) => entry.id === device.buildingId);
  const parent = device.parentDeviceId === null ? undefined : devices.get(device.parentDeviceId);
  const place = [building?.name, area?.name, device.side && DEVICE_SIDE_LABEL[device.side]()]
    .filter(Boolean)
    .join(" · ");

  /*------ Links ------*/
  const links = snapshot.links.flatMap((link) => {
    if (link.aDeviceId === device.id) {
      const other = link.bDeviceId === null ? undefined : devices.get(link.bDeviceId);
      return [{ id: link.id, rawPort: link.aPort, other: other?.name ?? link.bLabel ?? "?", otherPort: link.bPort }];
    }
    if (link.bDeviceId === device.id) {
      const other = devices.get(link.aDeviceId);
      return [{ id: link.id, rawPort: link.bPort ?? "?", other: other?.name ?? "?", otherPort: link.aPort }];
    }
    return [];
  });

  return (
    <>
      <SheetHeader>
        <SheetTitle>
          <Ltr>{device.name}</Ltr>
        </SheetTitle>
        <SheetDescription>{DEVICE_KIND_LABEL[device.kind]()}</SheetDescription>
      </SheetHeader>

      {device.kind !== "ap" && (
        <div className="px-6">
          <Link
            to="/devices/$deviceId"
            params={{ deviceId: String(device.id) }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {m.device_open_page()}
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-6 px-6 pb-6">
        {/*===== State =====*/}
        <dl>
          <Row label={m.device_field_state()}>
            {/* Not watched until it's set up (PLAN.md 3.10): its state would say nothing. */}
            {device.pending ? (
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <Badge variant="secondary">
                  <HourglassIcon />
                  {m.setup_state_pending()}
                </Badge>
                {viewer.role === "admin" && (
                  <Link
                    to="/settings/setup/$deviceId"
                    params={{ deviceId: String(device.id) }}
                    className="rounded-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {m.setup_start()}
                  </Link>
                )}
              </span>
            ) : (
              <DeviceStateBadge state={device.state} />
            )}
          </Row>
          {device.since && <Row label={m.device_field_since()}>{formatDate(device.since, dateTime)}</Row>}
          <Row label={m.device_field_rtt()}>
            {device.rttMs === null
              ? "—"
              : m.device_rtt_ms({ ms: formatNumber(device.rttMs, { maximumFractionDigits: 2 }) })}
          </Row>
          {device.lastPingAt && <Row label={m.device_field_last_ping()}>{formatDate(device.lastPingAt, dateTime)}</Row>}
        </dl>

        {/*===== Identity =====*/}
        <dl>
          <Row label={m.device_field_address()}>
            <Ltr>{device.mgmtIp}</Ltr>
          </Row>
          {place && <Row label={m.device_field_place()}>{place}</Row>}
          {parent && (
            <Row label={m.device_field_parent()}>
              <Ltr>{parent.name}</Ltr>
            </Row>
          )}
          {device.model && (
            <Row label={m.device_field_model()}>
              <Ltr>{device.model}</Ltr>
            </Row>
          )}
          {device.osVersion && (
            <Row label={m.device_field_os()}>
              <Ltr>{device.osVersion}</Ltr>
            </Row>
          )}
        </dl>

        {/*===== Links =====*/}
        {links.length > 0 && (
          <section className="flex flex-col gap-2">
            <h3 className="text-h4">{m.device_links_title()}</h3>
            <ul className="flex flex-col">
              {links.map((link) => (
                <li
                  key={link.id}
                  className="flex items-baseline justify-between gap-4 border-b py-2 text-body-sm last:border-b-0"
                >
                  <span className="shrink-0 text-muted-foreground" title={link.rawPort}>
                    <Ltr>{link.rawPort}</Ltr>
                  </span>
                  <span className="min-w-0 text-end">
                    <Ltr>
                      {link.other}
                      {link.otherPort && <span className="text-muted-foreground"> · {link.otherPort}</span>}
                    </Ltr>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </>
  );
}
