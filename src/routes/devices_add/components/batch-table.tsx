import { CircleCheckIcon, CircleMinusIcon, CircleXIcon, ClockIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { Spinner } from "#/components/primitive/spinner/spinner";
import type { SetupStage } from "#/lib/network-constants";
import { cn } from "#/lib/utils";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Batch Table =====*/
// A range's switches, one row each, as they move through the flow's stages together: three columns on a wide screen
// (the switch, what is asked or shown of it at this stage, a third fact), stacked as a card each on a phone.

const COLUMNS = "md:grid md:grid-cols-batch md:gap-4";

export function BatchTable({ head, children }: { head?: ReactNode; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
      {head && (
        <div
          aria-hidden
          className={cn("hidden border-b bg-muted/50 px-4 py-2 text-caption text-muted-foreground", COLUMNS)}
        >
          {head}
        </div>
      )}
      <ul className="flex flex-col">{children}</ul>
    </div>
  );
}

/**
 * One switch's row; `dim` for a switch already past the stage the page is at, `live` for the one a run is working on
 * now: tinted, in a breathing mint ring, so it stands out in a long range.
 */
export function BatchRow({
  children,
  dim = false,
  live = false,
}: {
  children: ReactNode;
  dim?: boolean;
  live?: boolean;
}) {
  return (
    <li
      className={cn(
        "flex flex-col gap-2 border-b px-4 py-3 last:border-b-0 md:items-center",
        COLUMNS,
        dim && "bg-muted/40 opacity-60",
        live && "live-ring bg-accent/60",
      )}
    >
      {children}
    </li>
  );
}

/** A full-width row under the columns: a switch's set-up steps, or why it failed. */
export function BatchRowWide({ children }: { children: ReactNode }) {
  return <div className="md:col-span-3">{children}</div>;
}

const STAGE_LABEL: Record<SetupStage, () => string> = {
  kind: m.add_stage_kind,
  setup: m.add_stage_setup,
  check: m.add_stage_check,
};

/** What a row past the page's stage shows instead of its controls: the stage it waits at, or that it's finished. */
export function LaterBadge({ entry }: { entry: Pick<DeviceRow, "setupStage"> }) {
  return (
    <Badge variant="outline">
      {entry.setupStage ? m.add_batch_at_stage({ stage: STAGE_LABEL[entry.setupStage]() }) : m.add_batch_row_finished()}
    </Badge>
  );
}

/*===== The Switch =====*/
export function SwitchCell({
  name,
  address,
  model,
  note,
}: {
  name: string;
  address: string;
  model: string | null;
  note?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex min-w-0 flex-col">
        {/* Self-aligned: a left-to-right name would stretch to the far edge of a right-to-left column. */}
        <bdi dir="ltr" className="max-w-full self-start truncate font-medium text-foreground">
          {name}
        </bdi>
        <span className="flex flex-wrap gap-x-2 self-start text-caption text-muted-foreground">
          <bdi dir="ltr" className="font-mono tabular-nums">
            {address}
          </bdi>
          {model && <bdi dir="ltr">{model}</bdi>}
        </span>
      </span>
      {note}
    </span>
  );
}

/*===== Ticks =====*/
export type TickState = "done" | "waiting" | "off" | "failed" | "queued";

const TICK_ICON: Record<TickState, ReactNode> = {
  done: <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />,
  waiting: <Spinner aria-hidden className="size-4 shrink-0" />,
  off: <CircleMinusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
  failed: <CircleXIcon aria-hidden className="size-4 shrink-0 text-destructive" />,
  queued: <ClockIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />,
};

export function Tick({ state, label }: { state: TickState; label: string }) {
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-body-sm",
        state === "queued" ? "text-muted-foreground" : "text-foreground",
      )}
    >
      {TICK_ICON[state]}
      {label}
    </span>
  );
}
