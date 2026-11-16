import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckIcon, SaveIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import type { SwitchAccount } from "#/routes/settings_setup_deviceId/components/sign-in-form";

/*===== Save =====*/
// Step 4: `write memory`, a separate yes. Until then a reload takes the switch back to what it had, which is the way
// out if anything about the new lines is wrong.

export function SaveView({ deviceId, account, name }: { deviceId: number; account: SwitchAccount; name: string }) {
  const queryClient = useQueryClient();
  const save = useMutation(
    orpc.setup.save.mutationOptions({
      // The archive read it again: its "unsaved" flag changed.
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.config.key() }),
    }),
  );
  const failure = save.error ? describeApiFailure({ error: save.error, fallback: m.setup_failed() }).message : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.setup_step_save()}</CardTitle>
        <CardDescription>{m.setup_save_intro({ name })}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <FormAlert message={failure ?? undefined} />
          {save.data ? (
            <Alert variant="success">
              <CheckIcon />
              <AlertTitle>{m.setup_saved_title()}</AlertTitle>
              <AlertDescription>
                {save.data.unsaved === false ? m.setup_saved_body() : m.setup_saved_unknown()}
              </AlertDescription>
            </Alert>
          ) : (
            <div>
              <Button
                disabled={save.isPending}
                onClick={() => save.mutate({ deviceId, username: account.username, password: account.password })}
              >
                {save.isPending ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
                {m.setup_save()}
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
