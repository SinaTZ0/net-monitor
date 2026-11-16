import { TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { formatDate } from "#/lib/locale";
import type { CollectorStatus } from "#/orpc/collector/contract";
import { m } from "#/paraglide/messages";

/*===== Collector Status =====*/
// The map's states are only as fresh as the collector's last ping round (PLAN.md 3.1): its heartbeat says when that
// was, and a missing one means every state shown is old.

/** Shown only while the collector is silent: the states on the page are from its last round, or from nothing. */
export function StaleBanner({ status }: { status: CollectorStatus }) {
  if (!status.stale) return null;
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{m.collector_stale_title()}</AlertTitle>
      <AlertDescription>
        {status.lastHeartbeatAt
          ? m.collector_stale_since({
              time: formatDate(status.lastHeartbeatAt, { dateStyle: "medium", timeStyle: "short" }),
            })
          : m.collector_stale_never()}
      </AlertDescription>
    </Alert>
  );
}

/** "Updated 14:32:10": the time of the collector's last round. */
export function LastUpdated({ status }: { status: CollectorStatus }) {
  if (!status.lastHeartbeatAt) return null;
  return (
    <p className="text-caption text-muted-foreground">
      {m.collector_last_round({ time: formatDate(status.lastHeartbeatAt, { timeStyle: "medium" }) })}
    </p>
  );
}
