import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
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
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Remove Building =====*/
// Deletes an empty building with its floors (`building.remove`). One with devices can't go: they would take their
// history with them, so the dialog says how many to move or remove first, and links to the devices page that does it.

export type RemoveBuildingState = { buildingId: number; name: string; devices: number } | null;

export function RemoveBuildingDialog({ state, onClose }: { state: RemoveBuildingState; onClose: () => void }) {
  const queryClient = useQueryClient();
  const remove = useMutation(
    orpc.building.remove.mutationOptions({
      onSuccess: async () => {
        onClose();
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.tv.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.building_removed(), type: "success" });
      },
    }),
  );
  const failure = remove.error ? describeApiFailure({ error: remove.error, fallback: m.place_failed() }).message : null;
  const inUse = (state?.devices ?? 0) > 0;

  return (
    <AlertDialog
      open={state !== null}
      onOpenChange={(next) => {
        if (next) return;
        remove.reset();
        onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <Trash2Icon />
          </AlertDialogMedia>
          <AlertDialogTitle>{m.building_remove_title({ name: state?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {inUse ? m.building_error_in_use({ count: state?.devices ?? 0 }) : m.building_remove_body()}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <FormAlert message={failure ?? undefined} />

        <AlertDialogFooter>
          <AlertDialogCancel>{m.device_add_cancel()}</AlertDialogCancel>
          {inUse ? (
            // A link styled as a button: `<Button render={<Link />}>` would announce it as a button.
            <Link to="/devices" className={buttonVariants()}>
              {m.building_remove_open_devices()}
            </Link>
          ) : (
            <AlertDialogAction
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => state && remove.mutate({ buildingId: state.buildingId })}
            >
              {remove.isPending ? <Spinner data-icon="inline-start" /> : <Trash2Icon data-icon="inline-start" />}
              {m.building_remove_confirm()}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
