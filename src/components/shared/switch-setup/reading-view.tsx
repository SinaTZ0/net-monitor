import { RotateCwIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { LiveDot } from "#/components/shared/live-dot/live-dot";
import { m } from "#/paraglide/messages";

/*===== Reading =====*/
// Step 1 before its plan is in: the monitor reading the switch with its own account, or why it couldn't.

export function ReadingView({
  failure,
  disabled,
  onRetry,
}: {
  /** Null while reading. */
  failure: string | null;
  disabled: boolean;
  onRetry: () => void;
}) {
  return (
    <Card live={failure === null}>
      <CardHeader>
        <CardTitle>{m.setup_step_plan()}</CardTitle>
      </CardHeader>
      <CardContent>
        {failure === null ? (
          <output className="flex items-center gap-2 text-body-sm text-muted-foreground">
            <LiveDot />
            {m.setup_reading()}
          </output>
        ) : (
          <div className="flex flex-col gap-4">
            <FormAlert message={failure} />
            <div>
              <Button variant="outline" disabled={disabled} onClick={onRetry}>
                <RotateCwIcon data-icon="inline-start" />
                {m.setup_read_again()}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
