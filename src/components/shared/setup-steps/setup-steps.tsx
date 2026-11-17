import { CheckIcon, MinusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Spinner } from "#/components/primitive/spinner/spinner";
import { cn } from "#/lib/utils";
import type { SetupStep, SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Setup Steps =====*/
// A switch's setup as it runs (`setup.run`): each step as the server starts and ends it, read out as it changes. The
// last event, `finished`, is the outcome, which each page shows in its own way rather than as a step.

const STEP_LABEL: Record<Exclude<SetupStep, "finished">, () => string> = {
  check: m.setup_run_check,
  access: m.setup_run_access,
  reach: m.setup_run_reach,
  apply: m.setup_run_apply,
  verify: m.setup_run_verify,
  rollback: m.setup_run_rollback,
  activate: m.setup_run_activate,
  archive: m.setup_run_archive,
  syslog: m.setup_run_syslog,
};

const STATUS: Record<
  Exclude<SetupStepEvent["status"], "running">,
  { icon: LucideIcon; tone: string; label: () => string }
> = {
  done: { icon: CheckIcon, tone: "text-success", label: m.setup_status_done },
  warning: { icon: TriangleAlertIcon, tone: "text-warning", label: m.setup_status_warning },
  failed: { icon: XIcon, tone: "text-destructive", label: m.setup_status_failed },
  skipped: { icon: MinusIcon, tone: "text-muted-foreground", label: m.setup_status_skipped },
};

/** Adds a streamed step: its `done` replaces its `running`, and the steps keep the order they started in. */
export function mergeStep(steps: SetupStepEvent[], step: SetupStepEvent): SetupStepEvent[] {
  return steps.some((entry) => entry.step === step.step)
    ? steps.map((entry) => (entry.step === step.step ? step : entry))
    : [...steps, step];
}

/** The label of the step running now, or of the last one started; null before the first. */
export function currentStepLabel(steps: SetupStepEvent[]): string | null {
  const shown = steps.filter((step) => step.step !== "finished");
  const current = shown.find((step) => step.status === "running") ?? shown.at(-1);
  return current ? STEP_LABEL[current.step as Exclude<SetupStep, "finished">]() : null;
}

export function SetupStepList({ steps, running }: { steps: SetupStepEvent[]; running: boolean }) {
  const shown = steps.filter(
    (step): step is SetupStepEvent & { step: Exclude<SetupStep, "finished"> } => step.step !== "finished",
  );

  return (
    <ol className="flex flex-col gap-3" aria-live="polite" aria-busy={running}>
      {shown.map((step) => {
        const status = step.status === "running" ? null : STATUS[step.status];
        const Icon = status?.icon;
        return (
          <li key={step.step} className="flex items-start gap-3">
            <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center">
              {Icon ? <Icon aria-hidden className={cn("size-5", status.tone)} /> : <Spinner />}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="text-body">
                {STEP_LABEL[step.step]()}
                <span className="sr-only">: {status ? status.label() : m.setup_status_running()}</span>
              </p>
              {step.detail && (
                <p className={cn("text-body-sm", status?.tone ?? "text-muted-foreground")}>{step.detail}</p>
              )}
              {step.lines.length > 0 && (
                <details>
                  <summary className="w-fit cursor-pointer rounded-sm text-caption text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid">
                    {m.setup_run_lines()}
                  </summary>
                  <pre
                    dir="ltr"
                    className="mt-1 overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-caption leading-relaxed"
                  >
                    {step.lines.join("\n")}
                  </pre>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
