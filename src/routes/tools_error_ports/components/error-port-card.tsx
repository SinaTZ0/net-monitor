import { ActivityIcon, CircleCheckIcon, TagIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Badge } from "#/components/primitive/badge/badge";
import { formatDuration, formatNumber } from "#/lib/locale";
import type { LinkKind } from "#/lib/network-constants";
import type { ErrorPort } from "#/orpc/ports/contract";
import type { ErrorCause } from "#/orpc/ports/error-causes";
import { m } from "#/paraglide/messages";

/*===== Error Port Card =====*/
// One port with errors, read at the closet: which switch port and wall jack, whether it is still erring, how bad it is
// against the traffic it carries, and what to check first, in plain words.

type Props = {
  entry: ErrorPort;
  /** «Building · Floor» of the port's switch, when it has one. */
  place: string | null;
  /** The server's clock, for "how long ago". */
  now: Date;
};

const CAUSE_TEXT: Record<ErrorCause, () => string> = {
  "duplex-set": m.errport_cause_duplex_set,
  duplex: m.errport_cause_duplex,
  cable: m.errport_cause_cable,
  "link-cable": m.errport_cause_link_cable,
  nic: m.errport_cause_nic,
};

const LINK_TEXT: Record<LinkKind, () => string> = {
  uplink: m.errport_link_uplink,
  chain: m.errport_link_chain,
  ap: m.errport_link_ap,
};

/** Below this the port barely carried anything, and errors per gigabyte would be a meaningless huge number. */
const MIN_BYTES_FOR_RATE = 1e6;

/** Errors per gigabyte moved, one decimal while small. */
function rateText(entry: ErrorPort): string {
  if (entry.bytes < MIN_BYTES_FOR_RATE) return m.errport_rate_idle();
  const perGb = (entry.inErrors + entry.outErrors) / (entry.bytes / 1e9);
  return m.errport_rate({ rate: formatNumber(perGb, { maximumFractionDigits: perGb < 10 ? 1 : 0 }) });
}

export function ErrorPortCard({ entry, place, now }: Props) {
  const total = entry.inErrors + entry.outErrors;
  const ago = (at: Date) => m.ports_ago({ duration: formatDuration(now.getTime() - at.getTime()) });

  return (
    <article className="flex flex-col gap-3 rounded-lg bg-card p-4 ring-1 ring-border">
      {/*===== Port =====*/}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-h4">
            <bdi dir="ltr">
              {entry.deviceName} · {entry.port}
            </bdi>
          </h3>
          {place && <p className="text-body-sm text-muted-foreground">{place}</p>}
        </div>
        {entry.lastHourErrors > 0 ? (
          <Badge variant="warning">
            <ActivityIcon aria-hidden />
            {m.errport_still()}
          </Badge>
        ) : (
          <Badge variant="secondary">
            <CircleCheckIcon aria-hidden />
            {m.errport_quiet({ duration: formatDuration(now.getTime() - entry.lastAt.getTime()) })}
          </Badge>
        )}
      </div>

      {(entry.link || entry.duplex || entry.operStatus !== "up") && (
        <div className="flex flex-wrap gap-2">
          {entry.link && <Badge variant="outline">{LINK_TEXT[entry.link]()}</Badge>}
          {entry.duplex && (
            <Badge variant="outline">
              {entry.duplex === "half" ? m.errport_duplex_half() : m.errport_duplex_full()}
            </Badge>
          )}
          {entry.operStatus !== "up" && <Badge variant="secondary">{m.errport_port_down()}</Badge>}
        </div>
      )}

      {entry.jack && (
        <p className="flex items-center gap-2 text-body">
          <TagIcon aria-hidden className="size-4 shrink-0 text-primary" />
          <span dir="auto">{m.ports_jack({ label: entry.jack })}</span>
        </p>
      )}
      {entry.description && (
        <p className="text-body-sm break-words text-muted-foreground" dir="auto">
          {entry.description}
        </p>
      )}

      {/*===== Facts =====*/}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm">
        <Fact label={m.errport_fact_errors()}>
          <span className="text-h4 tabular-nums">{formatNumber(total)}</span>
          <span className="block text-muted-foreground">
            {m.errport_split({ received: entry.inErrors, sent: entry.outErrors })}
          </span>
        </Fact>
        <Fact label={m.errport_fact_rate()}>{rateText(entry)}</Fact>
        <Fact label={m.errport_fact_last()}>
          {ago(entry.lastAt)}
          {entry.lastHourErrors > 0 && (
            <span className="block text-muted-foreground">{m.errport_last_hour({ count: entry.lastHourErrors })}</span>
          )}
        </Fact>
        <Fact label={m.errport_fact_polls()}>{m.errport_polls({ count: entry.pollsWithErrors })}</Fact>
      </dl>

      {/*===== Likely Causes =====*/}
      <div className="flex flex-col gap-1.5">
        <h4 className="text-caption text-muted-foreground">{m.errport_causes_title()}</h4>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-body-sm">
          {entry.causes.map((cause) => (
            <li key={cause}>{CAUSE_TEXT[cause]()}</li>
          ))}
        </ul>
      </div>
    </article>
  );
}

/*===== Parts =====*/

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
