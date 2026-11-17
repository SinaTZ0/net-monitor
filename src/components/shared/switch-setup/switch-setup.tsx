import { useMutation, useQueryClient } from "@tanstack/react-query";
import { TriangleAlertIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { mergeStep } from "#/components/shared/setup-steps/setup-steps";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { PlanView } from "#/components/shared/switch-setup/plan-view";
import { ProgressView } from "#/components/shared/switch-setup/progress-view";
import { ReadingView } from "#/components/shared/switch-setup/reading-view";
import { SaveView } from "#/components/shared/switch-setup/save-view";
import { describeApiFailure } from "#/lib/api-error";
import { client, orpc } from "#/orpc/client";
import type { SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Switch Setup =====*/
// Setting a switch up with the monitor's own account (PLAN.md 3.10), in three parts: reading it on opening (a backup
// and a few `show`s, then the plan), applying the plan with each step shown as it runs, then a separate save to the
// startup-config. The add flow's set-up stage and the device's own setup page.

type Applying = { steps: SetupStepEvent[]; running: boolean; error: string | null };

type SetupSettings = { monitor: string; ntpServer: string; snmp: boolean; account: boolean };

export function SwitchSetup({
  device,
  settings,
  onFinished,
}: {
  device: { id: number; name: string };
  settings: SetupSettings;
  /** Called once applying ends well: the switch has the monitor's lines and is monitored with them. */
  onFinished?: () => void;
}) {
  const deviceId = device.id;
  const queryClient = useQueryClient();
  const [clock, setClock] = useState(true);
  const [applying, setApplying] = useState<Applying | null>(null);
  const prepare = useMutation(orpc.setup.prepare.mutationOptions());
  const prepared = prepare.data ?? null;
  const prepareFailure = prepare.error
    ? (describeApiFailure({ error: prepare.error, fallback: m.setup_failed() }).message ?? m.setup_failed())
    : null;

  /*------ Reading ------*/
  // Reading changes nothing on the switch, so it runs on opening, once per device (React runs effects twice in
  // development).
  const { mutate: readSwitch } = prepare;
  const readFor = useRef<number | null>(null);
  useEffect(() => {
    if (!settings.monitor || readFor.current === deviceId) return;
    readFor.current = deviceId;
    readSwitch({ deviceId, clock: true });
  }, [deviceId, settings.monitor, readSwitch]);

  const read = (nextClock: boolean) => {
    setClock(nextClock);
    setApplying(null);
    prepare.mutate({ deviceId, clock: nextClock });
  };

  /*------ Applying ------*/
  const apply = async () => {
    if (!prepared) return;
    setApplying({ steps: [], running: true, error: null });
    let done = false;
    try {
      const events = await client.setup.run({ deviceId, clock, planHash: prepared.planHash });
      for await (const step of events) {
        if (step.step === "finished") done = step.status === "done";
        setApplying((current) => ({ running: true, error: null, steps: mergeStep(current?.steps ?? [], step) }));
      }
      setApplying((current) => current && { ...current, running: false });
    } catch (error) {
      setApplying((current) => ({
        steps: current?.steps ?? [],
        running: false,
        error: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
      }));
    } finally {
      // What the switch lacks may have changed: on the devices page, and its SNMP polling on the map and the archive.
      await Promise.all(
        [orpc.setup.key(), orpc.device.key(), orpc.map.key(), orpc.config.key(), orpc.availability.key()].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
    }
    if (done) onFinished?.();
  };

  const finished = applying?.steps.find((step) => step.step === "finished");
  const busy = prepare.isPending || Boolean(applying?.running);

  return (
    <div className="flex flex-col gap-6">
      {!settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      <SetupSettingsSummary settings={settings} />

      {settings.monitor &&
        (prepared ? (
          <PlanView
            deviceId={deviceId}
            prepared={prepared}
            ntpServer={settings.ntpServer}
            clock={clock}
            disabled={busy || finished !== undefined}
            applying={Boolean(applying?.running)}
            onClockChange={read}
            onApply={() => void apply()}
          />
        ) : (
          <ReadingView failure={prepareFailure} disabled={busy} onRetry={() => read(clock)} />
        ))}
      {applying && <ProgressView steps={applying.steps} running={applying.running} error={applying.error} />}
      {finished?.status === "done" && <SaveView deviceId={deviceId} name={device.name} />}
    </div>
  );
}
