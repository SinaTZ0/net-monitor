import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ServerOffIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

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
import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { deviceFormCheck } from "#/components/shared/device-form/device-form.schema";
import type { DeviceFormValues } from "#/components/shared/device-form/device-form.schema";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { DEVICE_KINDS, kindNeedsSetup } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import type { DeviceCreateOutput, DeviceFormOptions } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Add Device =====*/
// An admin adds a device the seed and CDP don't know (PLAN.md 3.7): from the map's arrange mode, or from an unknown
// CDP neighbour on `/settings/topology`, which fills in what CDP told about it. Without a floor the device waits in the
// map's devices panel; with one it is laid out there.
//
// A switch or core is added one of two ways (PLAN.md 3.10): "Add" monitors it now, once the monitor's own SSH sign-in
// works (which also reads its model); "Add without activating" leaves it waiting for the setup page. When the sign-in
// fails nothing is stored, and a dialog offers to add it waiting instead. Left without a name, "Add" names the switch
// by its own hostname. Access points and the rest are only pinged, so they have the one button and the model field.

/** What the form opens with; the rest starts empty, as a switch. */
export type DeviceFormInitial = Partial<DeviceFormValues>;

/**
 * The add form in a side sheet. Its choices (buildings, floors, devices) are read when it opens; it is admins-only, so
 * no page loads them ahead.
 */
export function AddDeviceSheet({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: DeviceFormInitial;
}) {
  // Read only while open: a sheet that is never opened costs no request.
  const options = useQuery({ ...orpc.device.formOptions.queryOptions(), enabled: open });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{m.device_add_title()}</SheetTitle>
          <SheetDescription>{m.device_add_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {options.data ? (
            <DeviceForm
              // Each opening starts from its own values.
              key={JSON.stringify(initial)}
              options={options.data}
              initial={initial}
              onDone={() => onOpenChange(false)}
            />
          ) : options.error ? (
            <FormAlert
              message={
                describeApiFailure({ error: options.error, fallback: m.device_add_failed() }).message ?? undefined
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
const NONE = "";

type NotReady = Extract<DeviceCreateOutput, { kind: "not-ready" }>;

/** The toast's second line: what happens next for the device just added. */
function addedNote({ result, setup }: { result: DeviceCreateOutput; setup: boolean }) {
  if (result.kind === "waiting") return m.device_added_pending();
  if (result.kind !== "added" || !setup) return undefined;
  return result.missing.length > 0 ? m.device_added_missing() : m.device_added_monitored();
}

function DeviceForm({
  options,
  initial,
  onDone,
}: {
  options: DeviceFormOptions;
  initial?: DeviceFormInitial;
  onDone: () => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [notReady, setNotReady] = useState<NotReady | null>(null);
  const form = useForm<DeviceFormValues>({
    resolver: zodResolver(deviceFormCheck),
    defaultValues: {
      name: "",
      mgmtIp: "",
      model: "",
      kind: "switch",
      // A device found beside a parent is most likely in the parent's building.
      buildingId: String(
        options.devices.find((device) => String(device.id) === initial?.parentDeviceId)?.buildingId ??
          options.buildings[0]?.id ??
          NONE,
      ),
      areaId: NONE,
      parentDeviceId: NONE,
      ...initial,
    },
  });

  const create = useMutation(
    orpc.device.create.mutationOptions({
      onSuccess: async (result, input) => {
        // Nothing was stored: the dialog asks what to do.
        if (result.kind === "not-ready") return setNotReady(result);
        // The new device is on the map (or in its panel), in the device lists, may settle a topology difference, and
        // may wait on the setup page.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.setup.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({
          title: m.device_added({ name: result.kind === "added" ? result.name : input.name.trim() }),
          description: addedNote({ result, setup: kindNeedsSetup(input.kind) }),
          type: result.kind === "added" && result.missing.length > 0 ? "warning" : "success",
        });
        onDone();
      },
    }),
  );
  const failure = create.error ? describeApiFailure({ error: create.error, fallback: m.device_add_failed() }) : null;

  const submit = (activate: boolean) =>
    form.handleSubmit((values) =>
      create.mutate({
        name: values.name,
        mgmtIp: values.mgmtIp,
        // Hidden for a switch, but what CDP said stays until its own `show version` says better.
        model: values.model,
        kind: values.kind,
        buildingId: Number(values.buildingId),
        areaId: values.areaId === NONE ? null : Number(values.areaId),
        parentDeviceId: values.parentDeviceId === NONE ? null : Number(values.parentDeviceId),
        activate,
      }),
    );

  /*------ Choices ------*/
  const buildingId = useWatch({ control: form.control, name: "buildingId" });
  const setup = kindNeedsSetup(useWatch({ control: form.control, name: "kind" }));
  const activating = create.isPending && create.variables.activate;
  const buildingItems = options.buildings.map((building) => ({ value: String(building.id), label: building.name }));
  const areaItems = [
    { value: NONE, label: m.device_form_area_none() },
    ...(options.buildings.find((building) => String(building.id) === buildingId)?.areas ?? []).map((area) => ({
      value: String(area.id),
      label: area.name,
    })),
  ];
  // An access point is the end of a chain: it is nobody's parent.
  const parentItems = [
    { value: NONE, label: m.device_form_parent_none() },
    ...options.devices
      .filter((device) => device.kind !== "ap")
      .map((device) => ({ value: String(device.id), label: device.name })),
  ];
  const kindItems = DEVICE_KINDS.map((kind) => ({ value: kind, label: DEVICE_KIND_LABEL[kind]() }));

  /*------ Errors ------*/
  // The form's own check first, then what the server said about the same field.
  const errorOf = (name: keyof DeviceFormValues) => form.formState.errors[name]?.message ?? failure?.fields[name];
  const fieldId = (name: string) => `${id}-${name}`;
  const described = (name: keyof DeviceFormValues, hint: boolean) => {
    const ids = [hint && fieldId(`${name}-hint`), errorOf(name) && fieldId(`${name}-error`)].filter(Boolean);
    return {
      "aria-invalid": !!errorOf(name),
      "aria-describedby": ids.length > 0 ? ids.join(" ") : undefined,
    };
  };

  const field = ({
    name,
    label,
    hint,
    control,
  }: {
    name: keyof DeviceFormValues;
    label: string;
    hint?: string;
    control: ReactNode;
  }) => (
    <Field data-invalid={!!errorOf(name) || undefined}>
      <FieldLabel htmlFor={fieldId(name)}>{label}</FieldLabel>
      {control}
      {hint && <FieldDescription id={fieldId(`${name}-hint`)}>{hint}</FieldDescription>}
      <FieldError id={fieldId(`${name}-error`)}>{errorOf(name)}</FieldError>
    </Field>
  );

  const select = ({
    name,
    items,
    hint,
    onChange,
  }: {
    name: "kind" | "buildingId" | "areaId" | "parentDeviceId";
    items: { value: string; label: string }[];
    hint?: boolean;
    onChange?: () => void;
  }) => (
    <Controller
      control={form.control}
      name={name}
      render={({ field: control }) => (
        <Select
          items={items}
          value={control.value}
          onValueChange={(value) => {
            control.onChange(value ?? NONE);
            onChange?.();
          }}
        >
          <SelectTrigger id={fieldId(name)} className="w-full" {...described(name, hint ?? false)}>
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
      )}
    />
  );

  return (
    <form onSubmit={(event) => void submit(true)(event)} noValidate>
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {field({
          name: "name",
          label: m.device_form_name(),
          // A switch's own hostname fills an empty name when the monitor signs in.
          hint: setup ? m.device_form_name_hint_switch() : m.device_form_name_hint(),
          control: (
            <Input
              id={fieldId("name")}
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              {...described("name", true)}
              {...form.register("name")}
            />
          ),
        })}
        {field({
          name: "mgmtIp",
          label: m.device_field_address(),
          hint: m.device_form_ip_hint(),
          control: (
            <Input
              id={fieldId("mgmtIp")}
              dir="ltr"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder="192.168.1.10"
              {...described("mgmtIp", true)}
              {...form.register("mgmtIp")}
            />
          ),
        })}
        {field({
          name: "kind",
          label: m.device_form_kind(),
          control: select({ name: "kind", items: kindItems }),
        })}
        {field({
          name: "buildingId",
          label: m.device_form_building(),
          // Another building's floors don't fit: its floor is chosen again.
          control: select({
            name: "buildingId",
            items: buildingItems,
            onChange: () => form.setValue("areaId", NONE),
          }),
        })}
        {field({
          name: "areaId",
          label: m.device_form_area(),
          hint: m.device_form_area_hint(),
          control: select({ name: "areaId", items: areaItems, hint: true }),
        })}
        {field({
          name: "parentDeviceId",
          label: m.device_field_parent(),
          hint: m.device_form_parent_hint(),
          control: select({ name: "parentDeviceId", items: parentItems, hint: true }),
        })}
        {/* A switch's model comes from its own `show version`; an access point can't be asked. */}
        {!setup &&
          field({
            name: "model",
            label: m.device_field_model(),
            hint: m.device_form_model_hint(),
            control: (
              <Input
                id={fieldId("model")}
                dir="ltr"
                autoComplete="off"
                spellCheck={false}
                {...described("model", true)}
                {...form.register("model")}
              />
            ),
          })}

        {/*===== Actions =====*/}
        <div className="flex flex-col gap-3">
          {setup && <p className="text-body-sm text-muted-foreground">{m.device_add_choice_hint()}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={create.isPending}>
              {(activating || (create.isPending && !setup)) && <Spinner data-icon="inline-start" />}
              {activating && setup ? m.device_add_checking() : m.device_add_submit()}
            </Button>
            {setup && (
              <Button type="button" variant="outline" disabled={create.isPending} onClick={() => void submit(false)()}>
                {create.isPending && !activating && <Spinner data-icon="inline-start" />}
                {m.device_add_waiting()}
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={onDone}>
              {m.device_add_cancel()}
            </Button>
          </div>
        </div>
      </FieldGroup>

      {/*===== The Monitor Couldn't Sign In =====*/}
      <AlertDialog open={notReady !== null} onOpenChange={(open) => !open && setNotReady(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogMedia>
              <ServerOffIcon />
            </AlertDialogMedia>
            <AlertDialogTitle>{m.device_not_ready_title()}</AlertDialogTitle>
            <AlertDialogDescription>
              {notReady?.cause === "off" ? m.device_not_ready_off() : m.device_not_ready_body()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {notReady?.reason && (
            <p className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-body-sm text-muted-foreground">
              <span>{m.device_not_ready_reason()}</span>
              <bdi dir="ltr" className="font-mono text-foreground">
                {notReady.reason}
              </bdi>
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{m.device_not_ready_back()}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setNotReady(null);
                void submit(false)();
              }}
            >
              {m.device_add_waiting()}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
