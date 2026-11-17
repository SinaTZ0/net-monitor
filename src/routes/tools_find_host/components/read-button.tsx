import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCwIcon } from "lucide-react";

import { Button } from "#/components/primitive/button/button";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Read Button =====*/
// Reads now what an answer came from, so it is fresh: the switch a card shows, and for an IP the cores' ARP tables too.
// The answer is asked for every 2 s while the read runs (`findQuery`), so it updates by itself.

type Props = {
  /** The switch to read again; absent to read the ARP tables only. */
  deviceId?: number;
  /** Read the cores' ARP tables too (an IP query). */
  arp: boolean;
  /** A read is already running for this answer. */
  reading: boolean;
  disabled: boolean;
  label: string;
};

export function ReadButton({ deviceId, arp, reading, disabled, label }: Props) {
  const queryClient = useQueryClient();
  const read = useMutation(
    orpc.host.read.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.host.find.key() });
        toast.add({ title: m.host_read_queued(), type: "success" });
      },
      onError: (error) => {
        toast.add({
          title: describeApiFailure({ error, fallback: m.host_read_failed() }).message ?? m.host_read_failed(),
          type: "error",
        });
      },
    }),
  );
  const busy = read.isPending || reading;

  return (
    <Button
      variant="outline"
      className="w-full sm:w-fit"
      disabled={busy || disabled}
      onClick={() => read.mutate({ deviceId, arp })}
    >
      {busy ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
      {busy ? m.host_reading() : label}
    </Button>
  );
}
