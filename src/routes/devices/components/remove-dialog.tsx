import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "#/components/primitive/alert-dialog/alert-dialog";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Remove =====*/
// Takes the selected devices out of the monitor (`device.remove`) after a yes that names them: their ports, links,
// traffic and config backups go with them, and nothing on the switches changes. Their events stay.

/** Names listed in the question; the rest are counted. */
const NAMES_SHOWN = 8;

export function RemoveDialog({
  open,
  onOpenChange,
  devices,
  onRemoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  devices: DeviceRow[];
  onRemoved: () => void;
}) {
  const queryClient = useQueryClient();
  const remove = useMutation(
    orpc.device.remove.mutationOptions({
      onSuccess: async ({ removed }) => {
        onOpenChange(false);
        onRemoved();
        // Gone from every map, list and the archive.
        await Promise.all(
          [
            orpc.map.key(),
            orpc.device.key(),
            orpc.topology.key(),
            orpc.config.key(),
            orpc.availability.key(),
            orpc.event.key(),
          ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
        toast.add({ title: m.devices_remove_done({ count: removed }), type: "success" });
      },
    }),
  );
  const failure = remove.error
    ? describeApiFailure({ error: remove.error, fallback: m.devices_group_failed() }).message
    : null;
  const more = devices.length - NAMES_SHOWN;

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) remove.reset();
        onOpenChange(next);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <Trash2Icon />
          </AlertDialogMedia>
          <AlertDialogTitle>{m.devices_remove_title({ count: devices.length })}</AlertDialogTitle>
          <AlertDialogDescription>{m.devices_remove_body()}</AlertDialogDescription>
        </AlertDialogHeader>

        <ul className="flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-muted px-3 py-2 text-body-sm text-foreground">
          {devices.slice(0, NAMES_SHOWN).map((device) => (
            <li key={device.id}>
              <bdi dir="ltr">{device.name}</bdi>
            </li>
          ))}
          {more > 0 && <li className="text-muted-foreground">{m.devices_remove_more({ count: more })}</li>}
        </ul>
        <FormAlert message={failure ?? undefined} />

        <AlertDialogFooter>
          <AlertDialogCancel>{m.device_add_cancel()}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ deviceIds: devices.map((device) => device.id) })}
          >
            {remove.isPending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
            {m.devices_remove_confirm({ count: devices.length })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
