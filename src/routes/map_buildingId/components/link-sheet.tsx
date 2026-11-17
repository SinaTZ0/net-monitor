import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UnlinkIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "#/components/primitive/button/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { TrafficChart, TrafficRangePicker } from "#/components/shared/traffic-chart/traffic-chart";
import { describeApiFailure } from "#/lib/api-error";
import { formatNumber } from "#/lib/locale";
import { formatBitRate, utilisation } from "#/lib/traffic";
import type { TrafficRange } from "#/lib/traffic";
import { orpc } from "#/orpc/client";
import type { MapLink, MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";
import { linkSeriesQuery } from "#/routes/map_buildingId/queries";

/*===== Link Sheet =====*/
// A link's traffic beside the map (PLAN.md 3.7: "click an edge → traffic chart for that link"): its two ends, the rates
// now and how full it is, and a chart over 1 hour to 30 days.

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b py-2 last:border-b-0">
      <dt className="shrink-0 text-body-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-end text-body-sm text-foreground">{children}</dd>
    </div>
  );
}

export function LinkSheet({
  snapshot,
  linkId,
  range,
  onRangeChange,
  onClose,
  canRemove,
}: {
  snapshot: MapSnapshot;
  linkId: number | undefined;
  range: TrafficRange;
  onRangeChange: (range: TrafficRange) => void;
  onClose: () => void;
  /** An admin: a link drawn to an other device can be removed here. */
  canRemove: boolean;
}) {
  const link = linkId === undefined ? undefined : snapshot.links.find((entry) => entry.id === linkId);

  return (
    <Sheet open={link !== undefined} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="end" size="wide" className="overflow-y-auto">
        {link && (
          <LinkDetails
            snapshot={snapshot}
            link={link}
            range={range}
            onRangeChange={onRangeChange}
            canRemove={canRemove}
            onRemoved={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function LinkDetails({
  snapshot,
  link,
  range,
  onRangeChange,
  canRemove,
  onRemoved,
}: {
  snapshot: MapSnapshot;
  link: MapLink;
  range: TrafficRange;
  onRangeChange: (range: TrafficRange) => void;
  canRemove: boolean;
  onRemoved: () => void;
}) {
  const devices = new Map(snapshot.devices.map((device) => [device.id, device]));
  // Links to other devices are drawn by hand in arrange mode, so they're removed by hand; CDP finds the rest.
  const drawn = [link.aDeviceId, link.bDeviceId].some((id) => id !== null && devices.get(id)?.kind === "other");
  const queryClient = useQueryClient();
  const remove = useMutation(
    orpc.map.removeLink.mutationOptions({
      onSuccess: async () => {
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.map_link_removed(), type: "success" });
        onRemoved();
      },
      onError: (error) =>
        toast.add({
          title:
            describeApiFailure({ error, fallback: m.map_link_remove_failed() }).message ?? m.map_link_remove_failed(),
          type: "error",
        }),
    }),
  );
  const aName = devices.get(link.aDeviceId)?.name ?? "?";
  const bName = link.bDeviceId === null ? (link.bLabel ?? "?") : (devices.get(link.bDeviceId)?.name ?? "?");
  const title = `${aName} – ${bName}`;
  // The previous range's chart stays while the next one loads, so the sheet doesn't jump.
  const { data, isFetching, isError } = useQuery({
    ...linkSeriesQuery({ linkId: link.id, range }),
    placeholderData: keepPreviousData,
  });
  const traffic = link.traffic;
  const share = traffic && utilisation({ bps: Math.max(traffic.downBps, traffic.upBps), speedMbps: traffic.speedMbps });

  return (
    <div className="flex flex-col gap-6">
      <SheetHeader>
        <SheetTitle>
          <span dir="ltr">{title}</span>
        </SheetTitle>
        <SheetDescription>{m.map_link_sheet_description()}</SheetDescription>
      </SheetHeader>

      <dl className="px-6">
        <Row label={m.map_link_ends()}>
          <span dir="ltr">
            {aName} {link.aPort} ↔ {bName} {link.bPort ?? ""}
          </span>
        </Row>
        <Row label={m.map_link_down_now()}>{traffic ? formatBitRate(traffic.downBps) : "—"}</Row>
        <Row label={m.map_link_up_now()}>{traffic ? formatBitRate(traffic.upBps) : "—"}</Row>
        <Row label={m.map_link_speed()}>{traffic?.speedMbps ? formatBitRate(traffic.speedMbps * 1e6) : "—"}</Row>
        <Row label={m.map_link_utilisation_label()}>
          {share == null ? "—" : formatNumber(share, { style: "percent", maximumFractionDigits: 1 })}
        </Row>
      </dl>

      {canRemove && drawn && (
        <div className="px-6">
          <Button
            variant="outline"
            size="sm"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ linkId: link.id })}
          >
            {remove.isPending ? <Spinner data-icon="inline-start" /> : <UnlinkIcon data-icon="inline-start" />}
            {m.map_link_remove()}
          </Button>
        </div>
      )}

      <section className="flex flex-col gap-3 px-6 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-h4">
            {m.map_link_chart_title()}
            {isFetching && <Spinner aria-label={m.common_loading()} className="size-4" />}
          </h3>
          <TrafficRangePicker value={range} onChange={onRangeChange} />
        </div>
        {isError ? (
          <p className="text-body-sm text-destructive">{m.traffic_load_failed()}</p>
        ) : data ? (
          <TrafficChart
            label={m.map_link_chart_label({ name: title })}
            times={data.points.map((point) => point.t)}
            speedMbps={data.speedMbps}
            series={[
              {
                key: "down",
                label: m.traffic_down(),
                color: "var(--chart-series-1)",
                values: data.points.map((point) => point.down),
                peaks: data.points.map((point) => point.downMax),
              },
              {
                key: "up",
                label: m.traffic_up(),
                color: "var(--chart-series-2)",
                values: data.points.map((point) => point.up),
                peaks: data.points.map((point) => point.upMax),
              },
            ]}
          />
        ) : (
          <div className="flex h-60 items-center justify-center">
            <Spinner aria-label={m.common_loading()} />
          </div>
        )}
      </section>
    </div>
  );
}
