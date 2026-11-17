import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheckBigIcon, RepeatIcon, TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/primitive/empty/empty";
import { NoDevices } from "#/components/shared/no-devices/no-devices";
import { Kicker, PageHeader } from "#/components/shared/page-header/page-header";
import { formatList } from "#/lib/locale";
import { LOOP_MIN_MACS } from "#/lib/mac-flap";
import { pageMeta } from "#/lib/seo";
import type { LoopList, LoopSwitchProblem, LoopWindowDays } from "#/orpc/loop/contract";
import { m } from "#/paraglide/messages";
import { FlapCard } from "#/routes/tools_loops/components/flap-card";
import { LOOP_REFRESH_MS, listQuery } from "#/routes/tools_loops/queries";
import { loopSearchSchema } from "#/routes/tools_loops/search-params";

/*===== Route =====*/
// `/tools/loops` (PLAN.md 3.12, item 5): the MAC flaps the switches logged, per switch and port pair, loops first and
// in the warning tone; then the switches whose own address another machine uses. Polled while open: a loop takes a
// floor down, and whoever is chasing it wants to see it stop.

export const Route = createFileRoute("/_site-layout/_app-layout/tools/loops")({
  validateSearch: loopSearchSchema,
  loaderDeps: ({ search }) => ({ days: search.days ?? 1 }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(listQuery(deps.days)),
  head: (args) => pageMeta({ args, title: m.loop_title(), description: m.loop_description(), index: false }),
  component: LoopsPage,
});

const WINDOWS: { days: LoopWindowDays; label: () => string }[] = [
  { days: 1, label: m.loop_window_day },
  { days: 7, label: m.loop_window_week },
];

/*===== Page =====*/
function LoopsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const days = search.days ?? 1;
  const { data } = useSuspenseQuery(listQuery(days));
  const isAdmin = Route.useRouteContext({ select: (context) => context.viewer.role === "admin" });

  const loops = data.groups.filter((group) => group.loop);
  const moves = data.groups.filter((group) => !group.loop);

  return (
    <section className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-10">
      <PageHeader
        kicker={m.section_tools()}
        title={m.loop_title()}
        intro={m.loop_intro()}
        hint={m.loop_hint({ seconds: LOOP_REFRESH_MS / 1000, minMacs: LOOP_MIN_MACS })}
      />

      {data.switchCount === 0 ? (
        <NoDevices
          icon={<RepeatIcon />}
          title={m.loop_empty_title()}
          details={m.loop_empty_details()}
          isAdmin={isAdmin}
        />
      ) : (
        <>
          {/*===== Period =====*/}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2">
              <Kicker>{m.loop_window_legend()}</Kicker>
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              {WINDOWS.map((entry) => (
                <Button
                  key={entry.days}
                  variant="outline"
                  aria-pressed={entry.days === days}
                  onClick={() => void navigate({ search: entry.days === 1 ? {} : { days: entry.days }, replace: true })}
                >
                  {entry.label()}
                </Button>
              ))}
            </div>
          </fieldset>

          <TrustNote troubled={data.troubled} />

          {/* The lists change as the page polls: a loop appearing is announced. */}
          <div className="flex flex-col gap-6" aria-live="polite">
            {data.groups.length === 0 ? (
              <Empty size="inline" tone="success">
                <EmptyHeader>
                  <EmptyMedia>
                    <CircleCheckBigIcon />
                  </EmptyMedia>
                  <EmptyTitle as="h2">{days === 1 ? m.loop_none_day() : m.loop_none_week()}</EmptyTitle>
                  <EmptyDescription>{m.loop_none_details()}</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <>
                {/*===== Likely Loops =====*/}
                {loops.length > 0 && (
                  <section className="flex flex-col gap-3" aria-labelledby="loop-loops">
                    <h2 id="loop-loops">
                      <Kicker>{m.loop_loops_title({ count: loops.length })}</Kicker>
                    </h2>
                    <ul className="flex flex-col gap-3">
                      {loops.map((group) => (
                        <li key={`${group.deviceId} ${group.ports[0].name} ${group.ports[1].name}`}>
                          <FlapCard group={group} now={data.now} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/*===== Machines Moving =====*/}
                {moves.length > 0 && (
                  <section className="flex flex-col gap-3" aria-labelledby="loop-moves">
                    <div className="flex flex-col gap-1">
                      <h2 id="loop-moves">
                        <Kicker>{m.loop_moves_title({ count: moves.length })}</Kicker>
                      </h2>
                      <p className="text-body-sm text-muted-foreground">{m.loop_moves_details()}</p>
                    </div>
                    <ul className="flex flex-col gap-3">
                      {moves.map((group) => (
                        <li key={`${group.deviceId} ${group.ports[0].name} ${group.ports[1].name}`}>
                          <FlapCard group={group} now={data.now} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/*===== Trust =====*/
// A quiet page means "no loop" only for switches whose logs reach the monitor; the others are named, folded, since a
// fresh install can have many.

function problemText(problem: LoopSwitchProblem): string {
  switch (problem) {
    case "no_logging":
      return m.jack_problem_no_logging();
    case "not_set_up":
      return m.jack_problem_not_set_up();
    case "down":
      return m.jack_problem_down();
    case "never_logged":
      return m.loop_problem_never_logged();
  }
}

function TrustNote({ troubled }: { troubled: LoopList["troubled"] }) {
  if (troubled.length === 0) return null;
  return (
    <Alert variant="warning">
      <TriangleAlertIcon />
      <AlertTitle>{m.loop_trust_title({ count: troubled.length })}</AlertTitle>
      <AlertDescription>
        <p>{m.loop_trust_details()}</p>
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer items-center underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
            {m.loop_trust_list({ count: troubled.length })}
          </summary>
          <ul className="flex flex-col gap-1">
            {troubled.map((entry) => (
              <li key={entry.id}>
                <bdi dir="ltr" className="font-medium">
                  {entry.name}
                </bdi>
                {": "}
                {formatList(entry.problems.map(problemText))}
              </li>
            ))}
          </ul>
        </details>
      </AlertDescription>
    </Alert>
  );
}
