import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import type { ReactNode } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";

import { Button } from "#/components/primitive/button/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { toast } from "#/components/primitive/toast/toast";
import { deviceFormCheck } from "#/components/shared/device-form/device-form.schema";
import type { DeviceFormValues } from "#/components/shared/device-form/device-form.schema";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { DEVICE_KINDS } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import type { DeviceFormOptions } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Add Device =====*/
// An admin adds a device the seed and CDP don't know (PLAN.md 3.7): from the map's arrange mode, or from an unknown
// CDP neighbour on `/settings/topology`, which fills in what CDP told about it. Without a floor the device waits in the
// map's devices panel; with one it is laid out there.

/** What the form opens with; the rest starts empty, as a switch waiting for setup. */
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

/** Switches get the monitor's lines from the setup page (PLAN.md 3.10); access points and the rest are only pinged. */
const needsSetup = (kind: DeviceFormValues["kind"]) => kind === "switch" || kind === "core";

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
  // Switches are polled and archived, access points are only pinged: the toggles start as the kind's usual.
  const polled = (initial?.kind ?? "switch") !== "ap";
  const settable = needsSetup(initial?.kind ?? "switch");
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
      pending: settable,
      snmpEnabled: polled,
      sshEnabled: polled,
      ...initial,
    },
  });
  const onKindChange = () => {
    const kind = form.getValues("kind");
    form.setValue("pending", needsSetup(kind));
    form.setValue("snmpEnabled", kind !== "ap");
    form.setValue("sshEnabled", kind !== "ap");
  };

  const create = useMutation(
    orpc.device.create.mutationOptions({
      onSuccess: async (_result, input) => {
        // The new device is on the map (or in its panel), in the device lists, may settle a topology difference, and
        // may wait on the setup page.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.setup.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({
          title: m.device_added({ name: input.name.trim() }),
          description: input.pending ? m.device_added_pending() : undefined,
          type: "success",
        });
        onDone();
      },
    }),
  );
  const failure = create.error ? describeApiFailure({ error: create.error, fallback: m.device_add_failed() }) : null;

  const submit = form.handleSubmit((values) =>
    create.mutate({
      name: values.name,
      mgmtIp: values.mgmtIp,
      // Setup reads the model from the switch's `show version`; the hidden field may still hold an earlier entry.
      model: values.pending ? "" : values.model,
      kind: values.kind,
      buildingId: Number(values.buildingId),
      areaId: values.areaId === NONE ? null : Number(values.areaId),
      parentDeviceId: values.parentDeviceId === NONE ? null : Number(values.parentDeviceId),
      pending: values.pending,
      snmpEnabled: values.snmpEnabled,
      sshEnabled: values.sshEnabled,
    }),
  );

  /*------ Choices ------*/
  const buildingId = useWatch({ control: form.control, name: "buildingId" });
  const pending = useWatch({ control: form.control, name: "pending" });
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

  const toggle = (name: "pending" | "snmpEnabled" | "sshEnabled", label: string, hint: string) => (
    <Field orientation="horizontal">
      <Controller
        control={form.control}
        name={name}
        render={({ field: control }) => (
          <Switch
            id={fieldId(name)}
            checked={control.value}
            onCheckedChange={control.onChange}
            aria-describedby={fieldId(`${name}-hint`)}
          />
        )}
      />
      <FieldContent>
        <FieldLabel htmlFor={fieldId(name)}>{label}</FieldLabel>
        <FieldDescription id={fieldId(`${name}-hint`)}>{hint}</FieldDescription>
      </FieldContent>
    </Field>
  );

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {field({
          name: "name",
          label: m.device_form_name(),
          hint: m.device_form_name_hint(),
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
          control: select({ name: "kind", items: kindItems, onChange: onKindChange }),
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
        {/* A device that waits for setup gets its model from the switch, so only the others ask for it. */}
        {!pending &&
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
        {toggle("pending", m.device_form_pending(), m.device_form_pending_hint())}
        {/* The setup page turns these on once the switch has the monitor's account and SNMP user. */}
        {!pending && toggle("snmpEnabled", m.device_form_snmp(), m.device_form_snmp_hint())}
        {!pending && toggle("sshEnabled", m.device_form_ssh(), m.device_form_ssh_hint())}

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={create.isPending}>
            {create.isPending && <Spinner data-icon="inline-start" />}
            {m.device_add_submit()}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            {m.device_add_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
