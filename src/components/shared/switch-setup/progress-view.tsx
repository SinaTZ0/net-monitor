import { CheckIcon, CircleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { SetupStepList } from "#/components/shared/setup-steps/setup-steps";
import type { SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";

/*===== Progress =====*/
// Step 2: each step as the server starts and ends it. The last event, `finished`, is the outcome, shown below the list.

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

  return (
    <Card live={running}>
      <CardHeader>
        <CardTitle>{m.setup_step_apply()}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <SetupStepList steps={steps} running={running} />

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
