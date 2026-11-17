import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  PlayIcon,
  RotateCwIcon,
  SaveIcon,
  SquareIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type { ComponentProps } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#/components/primitive/alert-dialog/alert-dialog";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "#/components/primitive/field/field";
import { Progress, ProgressLabel } from "#/components/primitive/progress/progress";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { SetupPlanLines, SetupPlanNotes, planLineCount } from "#/components/shared/setup-plan/setup-plan";
import { SetupStepList, currentStepLabel } from "#/components/shared/setup-steps/setup-steps";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { finishedDone, isApplicable, isSaveable, useGroupSetup } from "#/hooks/use-group-setup";
import type { Entry } from "#/hooks/use-group-setup";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { client, orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import {
  BatchRow,
  BatchRowWide,
  BatchTable,
  LaterBadge,
  SwitchCell,
} from "#/routes/devices_add/components/batch-table";
import { setupSettingsQuery } from "#/routes/devices_add/queries";

/*===== Set Up =====*/
// The range's switches through the group set-up (`useGroupSetup`): all read and planned, three at once; one yes applies
// them one switch at a time, Stop ends the run after the switch in hand, and a switch that failed is tried again on
// its own. Each switch set up moves on to its check stage at once, so leaving keeps it there; the rest stay at "Set
// up". Saving on the switches (write memory) is a second yes.

/** Whether the switch's apply ended without setting it up (its old config was put back). */
const didNotFinish = (entry: Entry) => !!entry.applying && !entry.applying.running && !finishedDone(entry);

export function BatchSetup({ members, onDone }: { members: DeviceRow[]; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const { data: settings } = useSuspenseQuery(setupSettingsQuery());
  const [here] = useState(() => members.filter((entry) => entry.setupStage === "setup").map((entry) => entry.id));
  const setup = useGroupSetup({
    deviceIds: here,
    enabled: Boolean(settings.monitor),
    onApplied: async (deviceId, done) => {
      if (done) await client.device.setStage({ deviceIds: [deviceId], stage: "check" });
    },
  });
  const [confirming, setConfirming] = useState(false);
  const next = useMutation(
    orpc.device.setStage.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.device.key() });
        onDone();
      },
    }),
  );
  const failure = next.error ? describeApiFailure({ error: next.error, fallback: m.add_switch_failed() }) : null;

  /*------ Counts ------*/
  const list = here.flatMap((deviceId) => (setup.entries[deviceId] ? [setup.entries[deviceId]] : []));
  const count = (test: (entry: Entry) => boolean) => list.filter(test).length;
  const reading = count((entry) => entry.reading.status === "reading");
  const applicable = list.filter(isApplicable);
  const lines = applicable.reduce(
    (total, entry) => total + (entry.reading.status === "ready" ? planLineCount(entry.reading.prepared.plan) : 0),
    0,
  );
  const saveable = count(isSaveable);
  const applied = count((entry) => entry.applying !== null);
  const applying = setup.phase === "applying";
  const busy = setup.phase !== "idle" || reading > 0;
  const current = members.find((entry) => entry.id === setup.inHand);
  const done = count(finishedDone);
  const failed = count(didNotFinish);
  // Waiting its turn: ready, in this run, not started yet.
  const waiting = applying ? count((entry) => isApplicable(entry) && entry.applying === null) : 0;
  const inRun = done + failed + waiting + (current ? 1 : 0);

  return (
    <>
      {!settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      <SetupSettingsSummary settings={settings} />

      {/*===== Plan and Apply =====*/}
      {/* While applying, a band of light crosses the card now and then: a run of many switches is long. */}
      <Card live={applying}>
        <CardHeader>
          <CardTitle>{m.add_stage_setup()}</CardTitle>
          <CardDescription>
            {applying
              ? `${m.add_batch_progress({ at: Math.min(done + failed + 1, inRun), total: inRun })} · ${m.add_batch_stop_note()}`
              : m.add_batch_setup_intro()}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-5">
            {applying ? (
              <Progress value={done + failed} max={Math.max(inRun, 1)}>
                <ProgressLabel>
                  <LiveDot />
                  {m.add_batch_apply_tally({ done, failed, waiting })}
                </ProgressLabel>
              </Progress>
            ) : (
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground" aria-live="polite">
                {reading > 0 && (
                  <li className="flex items-center gap-2 text-foreground">
                    <Spinner />
                    {m.setup_group_count_reading({ count: reading })}
                  </li>
                )}
                <li>{m.setup_group_count_ready({ count: applicable.length })}</li>
                <li>{m.setup_group_count_done({ count: done })}</li>
                <li>
                  {m.setup_group_count_failed({
                    count: count((entry) => entry.reading.status === "failed" || didNotFinish(entry)),
                  })}
                </li>
              </ul>
            )}

            {!applying && settings.monitor && (
              <Field orientation="horizontal">
                <Switch
                  id={`${id}-clock`}
                  checked={setup.clock}
                  disabled={busy}
                  onCheckedChange={setup.changeClock}
                  aria-describedby={`${id}-clock-hint`}
                />
                <FieldContent>
                  <FieldLabel htmlFor={`${id}-clock`}>{m.setup_clock()}</FieldLabel>
                  <FieldDescription id={`${id}-clock-hint`}>
                    {m.setup_clock_hint({ server: settings.ntpServer || "—" })}
                  </FieldDescription>
                </FieldContent>
              </Field>
            )}

            <FormAlert message={failure?.message ?? undefined} />
            <div className="flex flex-wrap gap-2">
              {applying ? (
                <Button variant="outline" disabled={setup.stopRequested} onClick={setup.stop}>
                  {setup.stopRequested ? <Spinner data-icon="inline-start" /> : <SquareIcon data-icon="inline-start" />}
                  {current &&
                    (setup.stopRequested
                      ? m.add_batch_stopping({ name: current.name })
                      : m.add_batch_stop({ name: current.name }))}
                </Button>
              ) : (
                <>
                  {applicable.length > 0 && (
                    <Button variant="highlight" disabled={busy} onClick={() => setConfirming(true)}>
                      <PlayIcon data-icon="inline-start" />
                      {m.setup_group_apply({ count: applicable.length })}
                    </Button>
                  )}
                  <Button
                    variant={applied > 0 || (applicable.length === 0 && reading === 0) ? "highlight" : "ghost"}
                    disabled={busy || next.isPending}
                    onClick={() => next.mutate({ deviceIds: here, stage: "check" })}
                  >
                    {next.isPending && <Spinner data-icon="inline-start" />}
                    {applied > 0 || (applicable.length === 0 && reading === 0)
                      ? m.add_batch_next_check({ count: here.length })
                      : m.add_batch_skip()}
                    {applied > 0 && <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />}
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/*===== Each Switch =====*/}
      <BatchTable>
        {members.map((entry) => {
          const state = setup.entries[entry.id];
          if (!here.includes(entry.id) || !state) {
            return (
              <BatchRow key={entry.id} dim>
                <SwitchCell name={entry.name} address={entry.mgmtIp} model={entry.model} />
                <span className="text-body-sm text-muted-foreground">{DEVICE_KIND_LABEL[entry.kind]()}</span>
                <span>
                  <LaterBadge entry={entry} />
                </span>
              </BatchRow>
            );
          }
          return (
            <SetupRow
              key={entry.id}
              device={entry}
              entry={state}
              queued={applying && isApplicable(state) && state.applying === null}
              busy={setup.phase !== "idle"}
              onReadAgain={() => setup.readAgain(entry.id)}
              onTryAgain={() => void setup.applyAll([entry.id])}
            />
          );
        })}
      </BatchTable>

      {/*===== Save =====*/}
      {(saveable > 0 || count((entry) => entry.saving !== null) > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>{m.setup_group_step_save()}</CardTitle>
            <CardDescription>{m.setup_group_save_intro()}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button disabled={setup.phase !== "idle" || saveable === 0} onClick={() => void setup.saveAll()}>
              {setup.phase === "saving" ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
              {m.setup_group_save({ count: saveable })}
            </Button>
          </CardContent>
        </Card>
      )}

      {/*===== Confirm =====*/}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.setup_group_confirm_title({ count: applicable.length })}</AlertDialogTitle>
            <AlertDialogDescription>{m.setup_group_confirm_body({ lines })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{m.device_add_cancel()}</AlertDialogCancel>
            <AlertDialogAction
              variant="highlight"
              onClick={() => {
                setConfirming(false);
                void setup.applyAll();
              }}
            >
              <PlayIcon data-icon="inline-start" />
              {m.setup_group_apply({ count: applicable.length })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/*===== Live Dot =====*/
/** A mint dot that pings while the run goes on; still with reduced motion. */
function LiveDot() {
  return (
    <span aria-hidden className="relative flex size-2.5 shrink-0">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75 motion-reduce:animate-none" />
      <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
    </span>
  );
}

/*===== One Switch =====*/
/** The badge that sums the switch up, most recent first. */
function badgeOf(entry: Entry, queued: boolean): { variant: ComponentProps<typeof Badge>["variant"]; label: string } {
  if (entry.saving?.status === "saved") return { variant: "success", label: m.setup_group_badge_saved() };
  if (entry.saving?.status === "failed") return { variant: "destructive", label: m.setup_group_badge_save_failed() };
  if (entry.applying?.running) return { variant: "default", label: m.setup_group_badge_applying() };
  if (finishedDone(entry)) return { variant: "success", label: m.setup_group_badge_done() };
  if (entry.applying) return { variant: "destructive", label: m.setup_group_badge_failed() };
  if (queued) return { variant: "outline", label: m.add_batch_badge_queued() };
  switch (entry.reading.status) {
    case "reading":
      return { variant: "secondary", label: m.setup_group_badge_reading() };
    case "failed":
      return { variant: "destructive", label: m.setup_group_badge_read_failed() };
    case "ready": {
      const count = planLineCount(entry.reading.prepared.plan);
      return count > 0
        ? { variant: "warning", label: m.setup_group_badge_lines({ count }) }
        : { variant: "outline", label: m.setup_group_badge_nothing() };
    }
  }
}

const detailsSummaryClasses =
  "w-fit cursor-pointer rounded-sm text-body-sm text-brand-text outline-none focus-visible:outline-2 focus-visible:outline-ring";

function SetupRow({
  device,
  entry,
  queued,
  busy,
  onReadAgain,
  onTryAgain,
}: {
  device: DeviceRow;
  entry: Entry;
  queued: boolean;
  busy: boolean;
  onReadAgain: () => void;
  onTryAgain: () => void;
}) {
  const badge = badgeOf(entry, queued);
  const { reading, applying, saving } = entry;
  const finished = applying?.steps.find((step) => step.step === "finished");
  const step = applying?.running ? currentStepLabel(applying.steps) : null;
  const failedText = finished?.status === "failed" ? finished.detail : applying?.error;

  return (
    <BatchRow live={!!applying?.running}>
      <SwitchCell
        name={device.name}
        address={device.mgmtIp}
        model={device.model}
        note={step && <span className="text-caption font-medium text-brand-text">{step}</span>}
      />
      <span className="text-body-sm text-muted-foreground">{DEVICE_KIND_LABEL[device.kind]()}</span>
      <span className="flex flex-wrap items-center gap-3">
        <Badge variant={badge.variant}>
          {(reading.status === "reading" || applying?.running || saving?.status === "saving") && (
            <Spinner data-icon="inline-start" />
          )}
          {badge.label}
        </Badge>
        {reading.status === "failed" && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onReadAgain}>
            <RotateCwIcon data-icon="inline-start" />
            {m.setup_read_again()}
          </Button>
        )}
        {didNotFinish(entry) && (
          <Button variant="outline" size="sm" disabled={busy} onClick={onTryAgain}>
            <RotateCwIcon data-icon="inline-start" />
            {m.add_batch_try_again()}
          </Button>
        )}
      </span>

      {/*------ Its Plan, Steps and Trouble ------*/}
      {reading.status === "failed" && (
        <BatchRowWide>
          <FormAlert message={reading.error} />
        </BatchRowWide>
      )}
      {reading.status === "ready" && !applying && planLineCount(reading.prepared.plan) > 0 && (
        <BatchRowWide>
          <SetupPlanNotes notes={reading.prepared.plan.notes.filter((note) => note.level === "warning")} />
          <details>
            <summary className={detailsSummaryClasses}>{m.setup_group_show_plan()}</summary>
            <div className="mt-3 flex flex-col gap-4">
              <SetupPlanNotes notes={reading.prepared.plan.notes.filter((note) => note.level === "info")} />
              <SetupPlanLines plan={reading.prepared.plan} />
            </div>
          </details>
        </BatchRowWide>
      )}
      {applying && applying.steps.length > 0 && (
        <BatchRowWide>
          <details open={applying.running || undefined}>
            <summary className={detailsSummaryClasses}>{m.setup_group_show_steps()}</summary>
            <div className="mt-3">
              <SetupStepList steps={applying.steps} running={applying.running} />
            </div>
          </details>
        </BatchRowWide>
      )}
      {failedText && (
        <BatchRowWide>
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>{m.setup_failed_title()}</AlertTitle>
            <AlertDescription>{failedText}</AlertDescription>
          </Alert>
        </BatchRowWide>
      )}
      {saving?.status === "failed" && (
        <BatchRowWide>
          <FormAlert message={saving.error} />
        </BatchRowWide>
      )}
      {saving?.status === "saved" && saving.unsaved !== false && (
        <BatchRowWide>
          <p className="text-body-sm text-muted-foreground">{m.setup_saved_unknown()}</p>
        </BatchRowWide>
      )}
    </BatchRow>
  );
}
