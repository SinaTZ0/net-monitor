import { useMutation, useQueryClient } from "@tanstack/react-query";

import { toast } from "#/components/primitive/toast/toast";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Check Again =====*/

/**
 * The monitor signs in to the switch with its own account again (`setup.activate`) and checks which of the template's
 * sections it still lacks; the devices list and the device page show them. The toast says how it went.
 */
export function useCheckAgain(name: string) {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.setup.activate.mutationOptions({
      onSuccess: async ({ missing }) => {
        await Promise.all(
          [orpc.device.key(), orpc.map.key(), orpc.availability.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        const complete = missing.length === 0;
        toast.add({
          title: complete ? m.setup_check_complete({ name }) : m.setup_check_still_missing({ name }),
          type: complete ? "success" : "warning",
        });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
          type: "error",
        }),
    }),
  );
}
