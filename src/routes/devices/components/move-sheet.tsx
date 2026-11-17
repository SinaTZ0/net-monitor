import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import type { DeviceFormOptions, DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Move =====*/
// Puts the selected devices in one building and floor (`device.move`); the network tree sets their upstream devices. A
// device whose floor changes is laid out again on the map; one without a floor waits in the map's devices panel.

export function MoveSheet({
  open,
  onOpenChange,
  devices,
  onMoved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  devices: DeviceRow[];
  onMoved: () => void;
}) {
  // Read only while open: a sheet that is never opened costs no request.
  const options = useQuery({ ...orpc.device.formOptions.queryOptions(), enabled: open });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{m.devices_move_title({ count: devices.length })}</SheetTitle>
          <SheetDescription>{m.devices_move_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {options.data ? (
            <MoveForm
              options={options.data}
              devices={devices}
              onCancel={() => onOpenChange(false)}
              onMoved={() => {
                onOpenChange(false);
                onMoved();
              }}
            />
          ) : options.error ? (
            <FormAlert
              message={
                describeApiFailure({ error: options.error, fallback: m.devices_group_failed() }).message ?? undefined
              }
            />
          ) : (
            <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
              <Spinner />
              {m.device_form_loading()}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
const NONE = "none";

type Choice = "buildingId" | "areaId";

function MoveForm({
  options,
  devices,
  onCancel,
  onMoved,
}: {
  options: DeviceFormOptions;
  devices: DeviceRow[];
  onCancel: () => void;
  onMoved: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  // The building most of them are in already, so moving between floors is one choice.
  const [values, setValues] = useState<Record<Choice, string>>({
    buildingId: String(devices[0]?.buildingId ?? options.buildings[0]?.id ?? ""),
    areaId: NONE,
  });

  const move = useMutation(
    orpc.device.move.mutationOptions({
      onSuccess: async ({ moved }) => {
        // Their place on the maps and the lists that show it.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.availability.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.devices_move_done({ count: moved }), type: "success" });
        onMoved();
      },
    }),
  );
  const failure = move.error ? describeApiFailure({ error: move.error, fallback: m.devices_group_failed() }) : null;

  /*------ Choices ------*/
  const buildingItems = options.buildings.map((building) => ({ value: String(building.id), label: building.name }));
  const areaItems = [
    { value: NONE, label: m.device_form_area_none() },
    ...(options.buildings.find((building) => String(building.id) === values.buildingId)?.areas ?? []).map((area) => ({
      value: String(area.id),
      label: area.name,
    })),
  ];
  const submit = () =>
    move.mutate({
      deviceIds: devices.map((device) => device.id),
      buildingId: Number(values.buildingId),
      areaId: values.areaId === NONE ? null : Number(values.areaId),
    });

  const field = ({
    name,
    label,
    hint,
    items,
  }: {
    name: Choice;
    label: string;
    hint?: string;
    items: { value: string; label: string }[];
  }) => {
    const error = failure?.fields[name];
    return (
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
        <Select
          items={items}
          value={values[name]}
          disabled={move.isPending}
          onValueChange={(value) =>
            setValues((current) => ({
              ...current,
              [name]: value ?? NONE,
              // Another building's floors don't fit: its floor is chosen again.
              ...(name === "buildingId" ? { areaId: NONE } : {}),
            }))
          }
        >
          <SelectTrigger
            id={`${id}-${name}`}
            className="w-full"
            aria-invalid={!!error}
            aria-describedby={
              [hint && `${id}-${name}-hint`, error && `${id}-${name}-error`].filter(Boolean).join(" ") || undefined
            }
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hint && <FieldDescription id={`${id}-${name}-hint`}>{hint}</FieldDescription>}
        <FieldError id={`${id}-${name}-error`}>{error}</FieldError>
      </Field>
    );
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      noValidate
    >
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {field({ name: "buildingId", label: m.device_form_building(), items: buildingItems })}
        {field({ name: "areaId", label: m.device_form_area(), hint: m.devices_move_area_hint(), items: areaItems })}

        {/*===== Actions =====*/}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={move.isPending}>
            {move.isPending && <Spinner data-icon="inline-start" />}
            {m.devices_move_submit({ count: devices.length })}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            {m.device_add_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
