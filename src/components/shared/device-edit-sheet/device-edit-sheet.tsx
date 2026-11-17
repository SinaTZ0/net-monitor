import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "#/components/primitive/button/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { DeviceIconPicker } from "#/components/shared/device-icon/device-icon";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { DEVICE_KINDS, kindNeedsSetup } from "#/lib/network-constants";
import type { DeviceKind } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import type { DeviceEditOptions } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Device Edit Sheet =====*/
// An admin corrects what a device is and its address (`device.update`), from the map's device sheet and from the devices
// pages. Where it is and what it hangs from only show here: its floor changes by dragging it on the map, its building in
// the map's Arrange panel, and its upstream device comes from the network tree (CDP), which runs again on saving.

export function DeviceEditSheet({
  deviceId,
  onClose,
}: {
  /** The device to edit; undefined keeps the sheet closed. */
  deviceId: number | undefined;
  onClose: () => void;
}) {
  // Read each time it opens: the network tree may have moved it while the page stayed open.
  const options = useQuery({
    ...orpc.device.editOptions.queryOptions({ input: { deviceId: deviceId ?? 0 } }),
    enabled: deviceId !== undefined,
    staleTime: 0,
  });
  const loaded = options.data && options.data.device.id === deviceId ? options.data : undefined;

  return (
    <Sheet open={deviceId !== undefined} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="end" className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>
            {loaded ? m.device_edit_title({ name: loaded.device.name }) : m.device_edit_title_loading()}
          </SheetTitle>
          <SheetDescription>{m.device_edit_description()}</SheetDescription>
        </SheetHeader>
        <div className="px-4 pb-6">
          {loaded ? (
            // Keyed by the device: another device's sheet starts from its own values.
            <EditForm key={loaded.device.id} options={loaded} onDone={onClose} />
          ) : options.error ? (
            <FormAlert
              message={
                describeApiFailure({ error: options.error, fallback: m.device_edit_failed() }).message ?? undefined
              }
            />
          ) : (
            <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
              <Spinner />
              {m.common_loading()}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/*===== Form =====*/
function EditForm({ options, onDone }: { options: DeviceEditOptions; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const { device } = options;
  const [values, setValues] = useState({
    kind: device.kind as DeviceKind,
    mgmtIp: device.mgmtIp,
    name: device.name,
    model: device.model ?? "",
    icon: device.icon,
  });
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));
  const ownName = kindNeedsSetup(values.kind);

  const update = useMutation(
    orpc.device.update.mutationOptions({
      onSuccess: async ({ changed }) => {
        // What it is shapes the maps, the lists, the drift findings, the tree's upstream devices and who alerts.
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key(), orpc.availability.key(), orpc.event.key()].map(
            (queryKey) => queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({
          title: changed.length > 0 ? m.device_edit_saved() : m.device_edit_unchanged(),
          type: changed.length > 0 ? "success" : "info",
        });
        onDone();
      },
    }),
  );
  const failure = update.error ? describeApiFailure({ error: update.error, fallback: m.device_edit_failed() }) : null;

  /*------ Choices ------*/
  const kindItems = DEVICE_KINDS.map((kind) => ({ value: kind, label: DEVICE_KIND_LABEL[kind]() }));
  const place = [device.buildingName ?? m.device_no_building(), device.areaName ?? m.device_edit_no_floor()].join(
    " · ",
  );

  const field = ({
    name,
    label,
    hint,
    children,
  }: {
    name: string;
    label: string;
    hint?: ReactNode;
    children: (described: { id: string; "aria-invalid": boolean; "aria-describedby"?: string }) => ReactNode;
  }) => {
    const error = failure?.fields[name];
    const describedBy = [hint && `${id}-${name}-hint`, error && `${id}-${name}-error`].filter(Boolean).join(" ");
    return (
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
        {children({ id: `${id}-${name}`, "aria-invalid": !!error, "aria-describedby": describedBy || undefined })}
        {hint && <FieldDescription id={`${id}-${name}-hint`}>{hint}</FieldDescription>}
        <FieldError id={`${id}-${name}-error`}>{error}</FieldError>
      </Field>
    );
  };

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        update.mutate({
          deviceId: device.id,
          kind: values.kind,
          mgmtIp: values.mgmtIp,
          name: values.name,
          model: values.model,
          icon: values.icon,
        });
      }}
    >
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {/*===== Where It Is =====*/}
        <dl className="flex flex-col gap-2 rounded-md bg-muted px-3 py-2 text-body-sm">
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{m.device_field_place()}</dt>
            <dd className="text-foreground">{place}</dd>
            <dd className="text-caption text-muted-foreground">{m.device_edit_place_hint()}</dd>
          </div>
          <div className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground">{m.device_field_parent()}</dt>
            <dd dir={device.parentName ? "ltr" : undefined} className="text-start text-foreground">
              {device.parentName ?? m.device_edit_value_none()}
            </dd>
            <dd className="text-caption text-muted-foreground">
              {m.device_edit_parent_tree()}{" "}
              <Link
                to="/network-tree"
                className="rounded-sm text-brand-text underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-solid"
              >
                {m.device_edit_parent_tree_link()}
              </Link>
            </dd>
          </div>
        </dl>

        {/*===== What It Is =====*/}
        {field({
          name: "kind",
          label: m.device_edit_kind(),
          hint: m.device_edit_kind_hint(),
          children: (described) => (
            <Select
              items={kindItems}
              value={values.kind}
              disabled={update.isPending}
              onValueChange={(value) => value && set({ kind: value as DeviceKind })}
            >
              <SelectTrigger className="w-full" {...described}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {kindItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ),
        })}

        {ownName ? (
          <div className="flex flex-col gap-1 text-body-sm">
            <span className="text-muted-foreground">{m.device_edit_own_name()}</span>
            <span dir="ltr" className="text-start text-foreground">
              {[device.name, device.model].filter(Boolean).join(" · ")}
            </span>
          </div>
        ) : (
          <>
            {field({
              name: "name",
              label: m.device_edit_name(),
              children: (described) => (
                <Input
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={values.name}
                  disabled={update.isPending}
                  onChange={(event) => set({ name: event.target.value })}
                  {...described}
                />
              ),
            })}
            {field({
              name: "model",
              label: m.device_field_model(),
              hint: m.device_edit_model_hint(),
              children: (described) => (
                <Input
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={values.model}
                  disabled={update.isPending}
                  onChange={(event) => set({ model: event.target.value })}
                  {...described}
                />
              ),
            })}
          </>
        )}

        {values.kind === "other" && (
          <Field>
            <FieldTitle id={`${id}-icon-label`}>{m.device_edit_field_icon()}</FieldTitle>
            <DeviceIconPicker
              id={`${id}-icon`}
              aria-labelledby={`${id}-icon-label`}
              value={values.icon}
              disabled={update.isPending}
              onChange={(icon) => set({ icon })}
            />
          </Field>
        )}

        {/*===== Address =====*/}
        {field({
          name: "mgmtIp",
          label: m.device_field_address(),
          hint: m.device_edit_address_hint(),
          children: (described) => (
            <Input
              dir="ltr"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={values.mgmtIp}
              disabled={update.isPending}
              onChange={(event) => set({ mgmtIp: event.target.value })}
              {...described}
            />
          ),
        })}

        {/*===== Actions =====*/}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={update.isPending}>
            {update.isPending && <Spinner data-icon="inline-start" />}
            {m.device_edit_submit()}
          </Button>
          <Button type="button" variant="ghost" onClick={onDone}>
            {m.device_edit_cancel()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
