import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { placeNameSchema } from "#/orpc/building/validation";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Building Sheet =====*/
// Adds a building (`building.create`) and opens its empty map, where its floors are added; or renames one
// (`building.rename`).

export type BuildingSheetState = { kind: "add" } | { kind: "rename"; buildingId: number; name: string } | null;

const buildingFormCheck = z.object({ name: z.string() }).superRefine((values, context) => {
  const parsed = placeNameSchema.safeParse(values);
  for (const issue of parsed.error?.issues ?? []) {
    context.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});

/** What changed when a building did: the campus and maps, and the building menus of the device forms. */
function useInvalidatePlaces() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      [orpc.map.key(), orpc.device.key(), orpc.tv.key()].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
}

export function BuildingSheet({ state, onClose }: { state: BuildingSheetState; onClose: () => void }) {
  const renaming = state?.kind === "rename";

  return (
    <Sheet open={state !== null} onOpenChange={(next) => !next && onClose()}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{renaming ? m.building_rename_title() : m.building_add_title()}</SheetTitle>
          <SheetDescription>
            {renaming ? m.building_rename_description() : m.building_add_description()}
          </SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {state && <BuildingForm key={renaming ? state.buildingId : "new"} state={state} onDone={onClose} />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
function BuildingForm({ state, onDone }: { state: NonNullable<BuildingSheetState>; onDone: () => void }) {
  const id = useId();
  const navigate = useNavigate();
  const invalidate = useInvalidatePlaces();
  const form = useForm<{ name: string }>({
    resolver: zodResolver(buildingFormCheck),
    defaultValues: { name: state.kind === "rename" ? state.name : "" },
  });

  const create = useMutation(
    orpc.building.create.mutationOptions({
      onSuccess: async ({ id: buildingId }) => {
        await invalidate();
        toast.add({ title: m.building_added(), type: "success" });
        onDone();
        // Its map is empty: that's where its floors are added.
        await navigate({ to: "/map/$buildingId", params: { buildingId: String(buildingId) } });
      },
    }),
  );
  const rename = useMutation(
    orpc.building.rename.mutationOptions({
      onSuccess: async () => {
        await invalidate();
        toast.add({ title: m.building_renamed(), type: "success" });
        onDone();
      },
    }),
  );
  const pending = create.isPending || rename.isPending;
  const error = create.error ?? rename.error;
  const failure = error ? describeApiFailure({ error, fallback: m.place_failed() }) : null;
  const nameError = form.formState.errors.name?.message ?? failure?.fields.name;

  const submit = ({ name }: { name: string }) => {
    if (state.kind === "rename") rename.mutate({ buildingId: state.buildingId, name });
    else create.mutate({ name });
  };

  return (
    <form onSubmit={(event) => void form.handleSubmit(submit)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        <Field data-invalid={!!nameError || undefined}>
          <FieldLabel htmlFor={`${id}-name`}>{m.building_field_name()}</FieldLabel>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            aria-invalid={!!nameError}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            {...form.register("name")}
          />
          <FieldError id={`${id}-name-error`}>{nameError}</FieldError>
        </Field>

        {/*===== Actions =====*/}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending && <Spinner data-icon="inline-start" />}
            {state.kind === "rename" ? m.building_rename_submit() : m.building_add_submit()}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            {m.device_add_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
