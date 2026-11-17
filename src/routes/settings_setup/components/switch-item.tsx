import { Link } from "@tanstack/react-router";
import { CircleAlertIcon, RotateCwIcon } from "lucide-react";
import type { ComponentProps } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { SetupPlanLines, SetupPlanNotes, planLineCount } from "#/components/shared/setup-plan/setup-plan";
import { SetupStepList, currentStepLabel } from "#/components/shared/setup-steps/setup-steps";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { finishedDone } from "#/routes/settings_setup/hooks/use-group-setup";
import type { Entry } from "#/routes/settings_setup/hooks/use-group-setup";

/*===== One Switch =====*/
// A switch's line in the group: where it is (reading, its plan, applying, set up, saved), its plan folded away, and
// the steps once applying starts. A switch that couldn't be read can be read again on its own.

/** The badge that sums the switch up, most recent stage first. */
function badgeOf(entry: Entry): { variant: ComponentProps<typeof Badge>["variant"]; label: string } {
  if (entry.saving?.status === "saved") return { variant: "success", label: m.setup_group_badge_saved() };
  if (entry.saving?.status === "failed") return { variant: "destructive", label: m.setup_group_badge_save_failed() };
  if (entry.applying?.running) return { variant: "info", label: m.setup_group_badge_applying() };
  if (finishedDone(entry)) return { variant: "success", label: m.setup_group_badge_done() };
  if (entry.applying) return { variant: "destructive", label: m.setup_group_badge_failed() };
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

export function SwitchItem({
  device,
  entry,
  busy,
  onReadAgain,
}: {
  device: DeviceRow;
  entry: Entry;
  busy: boolean;
  onReadAgain: () => void;
}) {
  const badge = badgeOf(entry);
  const { reading, applying, saving } = entry;
  const finished = applying?.steps.find((step) => step.step === "finished");
  const step = applying?.running ? currentStepLabel(applying.steps) : null;

  return (
    <li className="flex flex-col gap-3 border-b px-4 py-3 last:border-b-0">
      {/*------ Header ------*/}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link
          to="/settings/setup/$deviceId"
          params={{ deviceId: String(device.id) }}
          className="rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <bdi dir="ltr">{device.name}</bdi>
        </Link>
        <bdi dir="ltr" className="font-mono text-body-sm text-muted-foreground tabular-nums">
          {device.mgmtIp}
        </bdi>
        <span className="text-body-sm text-muted-foreground">{device.buildingName ?? m.device_no_building()}</span>
        <Badge variant={badge.variant} className="ms-auto">
          {(reading.status === "reading" || applying?.running || saving?.status === "saving") && (
            <Spinner data-icon="inline-start" />
          )}
          {badge.label}
        </Badge>
      </div>
      {step && <p className="text-body-sm text-muted-foreground">{step}</p>}

      {/*------ Reading ------*/}
      {reading.status === "failed" && (
        <div className="flex flex-wrap items-center gap-3">
          <FormAlert message={reading.error} />
          <Button variant="outline" size="sm" disabled={busy} onClick={onReadAgain}>
            <RotateCwIcon data-icon="inline-start" />
            {m.setup_read_again()}
          </Button>
        </div>
      )}
      {reading.status === "ready" && (
        <>
          <SetupPlanNotes notes={reading.prepared.plan.notes.filter((note) => note.level === "warning")} />
          {planLineCount(reading.prepared.plan) > 0 && (
            <details>
              <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-brand-text outline-none focus-visible:outline-2 focus-visible:outline-ring">
                {m.setup_group_show_plan()}
              </summary>
              <div className="mt-3 flex flex-col gap-4">
                <SetupPlanNotes notes={reading.prepared.plan.notes.filter((note) => note.level === "info")} />
                <SetupPlanLines plan={reading.prepared.plan} />
              </div>
            </details>
          )}
        </>
      )}

      {/*------ Applying ------*/}
      {applying && applying.steps.length > 0 && (
        <details open={applying.running || finished?.status === "failed" || undefined}>
          <summary className="w-fit cursor-pointer rounded-sm text-body-sm text-brand-text outline-none focus-visible:outline-2 focus-visible:outline-ring">
            {m.setup_group_show_steps()}
          </summary>
          <div className="mt-3">
            <SetupStepList steps={applying.steps} running={applying.running} />
          </div>
        </details>
      )}
      {(finished?.status === "failed" || applying?.error) && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>{m.setup_failed_title()}</AlertTitle>
          <AlertDescription>{finished?.status === "failed" ? finished.detail : applying?.error}</AlertDescription>
        </Alert>
      )}

      {/*------ Saving ------*/}
      {saving?.status === "failed" && <FormAlert message={saving.error} />}
      {saving?.status === "saved" && saving.unsaved !== false && (
        <p className="text-body-sm text-muted-foreground">{m.setup_saved_unknown()}</p>
      )}
    </li>
  );
}
