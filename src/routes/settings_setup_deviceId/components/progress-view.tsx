import { CheckIcon, CircleAlertIcon, MinusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { cn } from "#/lib/utils";
import type { SetupStep, SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Progress =====*/
// Step 3: each step as the server starts and ends it, read out as it changes. The last event, `finished`, is the
// outcome, shown below the list rather than as a step of its own.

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

export function ProgressView({
  steps,
  running,
  error,
}: {
  steps: SetupStepEvent[];
  running: boolean;
  error: string | null;
}) {
  const finished = steps.find((step) => step.step === "finished");
  const shown = steps.filter(
    (step): step is SetupStepEvent & { step: Exclude<SetupStep, "finished"> } => step.step !== "finished",
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.setup_step_apply()}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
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
                        <summary className="w-fit cursor-pointer rounded-sm text-caption text-muted-foreground outline-none focus-visible:outline-2 focus-visible:outline-ring">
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

          {/*------ Outcome ------*/}
          {finished?.status === "done" && (
            <Alert variant="success">
              <CheckIcon />
              <AlertTitle>{m.setup_done_title()}</AlertTitle>
              <AlertDescription>{m.setup_done_body()}</AlertDescription>
            </Alert>
          )}
          {finished?.status === "failed" && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>{m.setup_failed_title()}</AlertTitle>
              <AlertDescription>{finished.detail}</AlertDescription>
            </Alert>
          )}
          {error && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>{m.setup_failed_title()}</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
