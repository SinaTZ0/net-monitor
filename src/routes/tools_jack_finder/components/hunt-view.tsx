import {
  CircleCheckBigIcon,
  PlugIcon,
  RotateCcwIcon,
  SquareIcon,
  TagIcon,
  TimerOffIcon,
  TriangleAlertIcon,
  UnplugIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { LiveDot } from "#/components/shared/live-dot/live-dot";
import { Kicker } from "#/components/shared/page-header/page-header";
import { formatDate, formatList, formatNumber } from "#/lib/locale";
import { cn } from "#/lib/utils";
import type { JackPortEvent, JackScope, JackSwitch, JackSwitchProblem } from "#/orpc/jack/contract";
import { m } from "#/paraglide/messages";
import { JackNameForm } from "#/routes/tools_jack_finder/components/jack-name-form";
import { rankPorts } from "#/routes/tools_jack_finder/ranking";
import type { PortCandidate } from "#/routes/tools_jack_finder/ranking";

/*===== Hunt View =====*/
// The running hunt, read on a phone at arm's length: the answer first and large, then what else changed, then whether
// every switch can be trusted to report, then the raw lines.

type Props = {
  scope: JackScope;
  watch: { now: Date; ended: boolean; events: JackPortEvent[] };
  since: number;
  onNext: () => void;
  onStop: () => void;
  restarting: boolean;
  /** Admins may name the jack found. */
  canName: boolean;
};

/** Lines shown in the feed; the ranking uses them all. */
const FEED_LINES = 12;
/** Other candidates listed under the answer. */
const OTHER_PORTS = 5;

const timeOfDay = { timeStyle: "medium" } as const;

export function HuntView({ scope, watch, since, onNext, onStop, restarting, canName }: Props) {
  const switches = new Map(scope.switches.map((entry) => [entry.id, entry]));
  const { candidates, found } = rankPorts({
    events: watch.events,
    isExcluded: (deviceId, port) => switches.get(deviceId)?.trunkPorts.includes(port) ?? false,
  });
  const top = candidates[0];
  useFoundBuzz(found);
  // The port being named, kept as it was when the form opened: the ranking can still change while the name is typed.
  const [naming, setNaming] = useState<{ deviceId: number; port: string } | null>(null);
  const foundLabel = found ? switches.get(found.deviceId)?.jacks[found.port] : undefined;

  const placeName = scope.area?.name ?? m.jack_whole_building();
  const troubled = scope.switches.filter((entry) => entry.problems.length > 0);

  return (
    <div className="flex flex-col gap-5">
      {/*===== Status Bar =====*/}
      {/* On a phone the buttons take a row of their own, wide enough to hit with a cable in the other hand. */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="text-h4">{m.jack_scope({ place: placeName, building: scope.building.name })}</span>
          <span className="text-body-sm text-muted-foreground">
            {m.jack_watching({ count: scope.switches.length })}
            {!watch.ended && ` · ${elapsed(watch.now.getTime() - since)}`}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button variant="outline" onClick={onStop}>
            <SquareIcon data-icon="inline-start" />
            {m.jack_stop()}
          </Button>
          <Button variant={found ? "highlight" : "outline"} onClick={onNext} disabled={restarting}>
            <RotateCcwIcon data-icon="inline-start" />
            {m.jack_next()}
          </Button>
        </div>
      </div>

      {/*===== Answer =====*/}
      {/* Announced as it changes, so the answer is heard without looking at the screen. */}
      <div aria-live="polite" aria-atomic="true">
        {watch.ended ? (
          <AnswerPanel tone="muted" icon={<TimerOffIcon className="size-8 text-muted-foreground" />}>
            <p className="text-h3">{m.jack_ended_title()}</p>
            <p className="text-body text-muted-foreground">{m.jack_ended_details()}</p>
          </AnswerPanel>
        ) : top ? (
          <AnswerPanel
            tone={found ? "found" : "guess"}
            icon={found ? <CircleCheckBigIcon className="size-8 text-success" /> : <LiveDot className="mt-2" />}
          >
            <Kicker>{found ? m.jack_found() : m.jack_guess()}</Kicker>
            <PortTitle candidate={top} device={switches.get(top.deviceId)} />
            <p className="text-body-sm text-muted-foreground">
              {m.jack_changes({ count: top.changes })} · {top.lastState === "up" ? m.jack_now_up() : m.jack_now_down()}
            </p>
            {!found && <p className="text-body-sm">{m.jack_keep_going()}</p>}
          </AnswerPanel>
        ) : (
          <AnswerPanel tone="muted" icon={<LiveDot className="mt-2" />}>
            <p className="text-h3">{m.jack_listening_title()}</p>
            <p className="text-body text-muted-foreground">{m.jack_listening_details()}</p>
          </AnswerPanel>
        )}
      </div>

      {/*===== Name =====*/}
      {/* Outside the live region: typing a name or its error shouldn't read the whole answer out again. */}
      {canName && !watch.ended && naming ? (
        <JackNameForm
          key={`${naming.deviceId} ${naming.port}`}
          deviceId={naming.deviceId}
          port={naming.port}
          label={switches.get(naming.deviceId)?.jacks[naming.port] ?? ""}
          onDone={() => setNaming(null)}
        />
      ) : (
        canName &&
        found &&
        !watch.ended && (
          <Button
            variant="outline"
            size="lg"
            className="w-full sm:w-fit"
            onClick={() => setNaming({ deviceId: found.deviceId, port: found.port })}
          >
            <TagIcon data-icon="inline-start" />
            {foundLabel ? m.jack_rename_action() : m.jack_name_action()}
          </Button>
        )
      )}

      {/*===== Trust =====*/}
      {troubled.length > 0 && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.jack_problems_title()}</AlertTitle>
          <AlertDescription>
            <ul className="flex flex-col gap-1">
              {troubled.map((entry) => (
                <li key={entry.id}>
                  <span dir="ltr" className="font-medium">
                    {entry.name}
                  </span>
                  {": "}
                  {formatList(entry.problems.map((problem) => problemText(problem, entry)))}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {/*===== Other Ports =====*/}
      {candidates.length > 1 && (
        <section className="flex flex-col gap-2" aria-labelledby="jack-others">
          <h2 id="jack-others">
            <Kicker>{m.jack_others_title()}</Kicker>
          </h2>
          <ul className="divide-y divide-border overflow-hidden rounded-lg bg-card ring-1 ring-border">
            {candidates.slice(1, 1 + OTHER_PORTS).map((entry) => (
              <li key={`${entry.deviceId} ${entry.port}`} className="flex items-center gap-3 px-4 py-3">
                <StateIcon state={entry.lastState} />
                <span className="min-w-0 flex-1 truncate">
                  <bdi dir="ltr">
                    {switches.get(entry.deviceId)?.name} · {entry.port}
                  </bdi>
                </span>
                <span className="text-body-sm text-muted-foreground">{m.jack_changes({ count: entry.changes })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/*===== Feed =====*/}
      {/* An ended hunt sends no lines, so the feed would claim nothing changed. */}
      {!watch.ended && (
        <section className="flex flex-col gap-2" aria-labelledby="jack-feed">
          <h2 id="jack-feed">
            <Kicker>{m.jack_feed_title()}</Kicker>
          </h2>
          {watch.events.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">{m.jack_feed_empty()}</p>
          ) : (
            <ol className="flex flex-col gap-1 rounded-lg bg-muted p-3 ring-1 ring-border">
              {watch.events.slice(0, FEED_LINES).map((entry) => (
                <li key={entry.id} className="flex items-center gap-3 text-body-sm">
                  <time dateTime={entry.at.toISOString()} className="shrink-0 text-muted-foreground tabular-nums">
                    {formatDate(entry.at, timeOfDay)}
                  </time>
                  <StateIcon state={entry.state} />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi dir="ltr">
                      {switches.get(entry.deviceId)?.name} · {entry.port}
                    </bdi>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {/*===== Switches =====*/}
      <details className="group rounded-lg bg-card ring-1 ring-border">
        <summary className="flex min-h-11 cursor-pointer items-center px-4 text-body-sm outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
          {m.jack_switches_title({ count: scope.switches.length })}
        </summary>
        <ul className="flex flex-col gap-1 px-4 pb-3">
          {scope.switches.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-3 text-body-sm">
              <span dir="ltr">{entry.name}</span>
              <span className="text-muted-foreground">
                {entry.lastSyslogAt
                  ? m.jack_last_log({
                      time: formatDate(entry.lastSyslogAt, { dateStyle: "short", timeStyle: "short" }),
                    })
                  : m.jack_never_logged()}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/*===== Parts =====*/

function AnswerPanel({
  tone,
  icon,
  children,
}: {
  tone: "found" | "guess" | "muted";
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-4 rounded-xl p-5 ring-1 sm:p-6",
        tone === "found" && "bg-success-surface ring-success/40",
        tone === "guess" && "bg-card ring-primary/40",
        tone === "muted" && "bg-card ring-border",
      )}
    >
      <span className="flex size-8 shrink-0 items-start justify-center">{icon}</span>
      <div className="flex min-w-0 flex-col gap-1.5">{children}</div>
    </div>
  );
}

/** The answer itself, as large as the screen allows: the switch on one line, its port under it. */
function PortTitle({ candidate, device }: { candidate: PortCandidate; device: JackSwitch | undefined }) {
  const vlan = device?.vlans[candidate.port];
  const description = device?.descriptions[candidate.port];
  const jack = device?.jacks[candidate.port];
  return (
    <div className="flex flex-col gap-1">
      {/* Each name is isolated as left to right, but lines up with the page: under the icon in Persian too. */}
      <p>
        <span className="block truncate text-h3">
          <bdi dir="ltr">{device?.name ?? "—"}</bdi>
        </span>
        <span className="block text-display tabular-nums">
          <bdi dir="ltr">{candidate.port}</bdi>
        </span>
      </p>
      {jack && (
        <p className="flex items-center gap-2 text-h4">
          <TagIcon aria-hidden className="size-5 shrink-0 text-primary" />
          <span dir="auto">{m.jack_named({ label: jack })}</span>
        </p>
      )}
      {(vlan !== undefined || description) && (
        <p className="text-body-sm text-muted-foreground">
          {vlan !== undefined && m.jack_vlan({ vlan })}
          {vlan !== undefined && description && " · "}
          {description && <span dir="auto">{description}</span>}
        </p>
      )}
    </div>
  );
}

function StateIcon({ state }: { state: "up" | "down" }) {
  return state === "up" ? (
    <PlugIcon aria-label={m.jack_now_up()} className="size-4 shrink-0 text-success" />
  ) : (
    <UnplugIcon aria-label={m.jack_now_down()} className="size-4 shrink-0 text-destructive" />
  );
}

/*===== Helpers =====*/

function problemText(problem: JackSwitchProblem, entry: JackSwitch): string {
  switch (problem) {
    case "no_logging":
      return m.jack_problem_no_logging();
    case "not_set_up":
      return m.jack_problem_not_set_up();
    case "down":
      return m.jack_problem_down();
    case "silent_ports":
      return m.jack_problem_silent_ports({ ports: entry.silentPorts.join(", ") });
  }
}

/** Minutes and seconds since the start (`۰۲:۱۵`), in the locale's digits. */
function elapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = formatNumber(Math.floor(seconds / 60), { minimumIntegerDigits: 2 });
  return `${minutes}:${formatNumber(seconds % 60, { minimumIntegerDigits: 2 })}`;
}

/**
 * A short buzz when a port is first found (Android; iOS gives web pages no vibration), so the person hunting needn't
 * watch the screen while handling the cable. Once per port, not on every poll.
 */
function useFoundBuzz(found: PortCandidate | null) {
  const key = found ? `${found.deviceId} ${found.port}` : null;
  // A port already found when the page opens (a reload) is no news: only a change while watching buzzes.
  const buzzed = useRef(key);
  useEffect(() => {
    if (key === null || buzzed.current === key) return;
    buzzed.current = key;
    if ("vibrate" in navigator) navigator.vibrate([120, 80, 120]);
  }, [key]);
}
