import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "#/components/primitive/select/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "#/components/primitive/sheet/sheet";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { DEVICE_KINDS, kindNeedsSetup } from "#/lib/network-constants";
import type { DeviceKind } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import type { DeviceEditOptions, UpstreamChoice } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";

/*===== Device Edit Sheet =====*/
// An admin corrects what a device is, its address and its upstream device (`device.update`), from the map's device
// sheet and from the devices pages. Where it is only shows here: its floor changes by dragging it on the map, its
// building in the map's Arrange panel. The upstream choices put the devices CDP shows next to it first, with the ports.

export function DeviceEditSheet({
  deviceId,
  onClose,
}: {
  /** The device to edit; undefined keeps the sheet closed. */
  deviceId: number | undefined;
  onClose: () => void;
}) {
  // Read each time it opens: CDP and the other devices change while the page stays open.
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
const NONE = "none";

/** `s_311 · Gi0/24 ↔ Te1/15`: the device and the ports between the two, when CDP named them. */
function choiceLabel(choice: UpstreamChoice): string {
  const ports = [choice.localPort, choice.remotePort].filter(Boolean).join(" ↔ ");
  const name = ports ? `${choice.name} · ${ports}` : choice.name;
  return choice.below ? m.device_edit_parent_below({ name }) : name;
}

function EditForm({ options, onDone }: { options: DeviceEditOptions; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const { device } = options;
  const [values, setValues] = useState({
    kind: device.kind as DeviceKind,
    mgmtIp: device.mgmtIp,
    parent: device.parentDeviceId === null ? NONE : String(device.parentDeviceId),
    name: device.name,
    model: device.model ?? "",
  });
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));
  const ownName = kindNeedsSetup(values.kind);

  const update = useMutation(
    orpc.device.update.mutationOptions({
      onSuccess: async ({ changed }) => {
        // What it is and its upstream device shape the maps, the lists, the drift findings and who alerts.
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
  const parentItems = [
    { value: NONE, label: m.device_edit_parent_none() },
    ...[...options.neighbours, ...options.others].map((choice) => ({
      value: String(choice.deviceId),
      label: choiceLabel(choice),
    })),
  ];
  const place = [device.buildingName, device.areaName ?? m.device_edit_no_floor()].join(" · ");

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
          parentDeviceId: values.parent === NONE ? null : Number(values.parent),
          name: values.name,
          model: values.model,
        });
      }}
    >
      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />

        {/*===== Where It Is =====*/}
        <div className="flex flex-col gap-1 rounded-md bg-muted px-3 py-2 text-body-sm">
          <span className="text-muted-foreground">{m.device_field_place()}</span>
          <span className="text-foreground">{place}</span>
          <span className="text-caption text-muted-foreground">{m.device_edit_place_hint()}</span>
        </div>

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

        {/*===== Upstream =====*/}
        {field({
          name: "parentDeviceId",
          label: m.device_field_parent(),
          hint: (
            <>
              {options.neighbours.length === 0 && <span className="block">{m.device_edit_parent_no_cdp()}</span>}
              {m.device_edit_parent_hint()}
            </>
          ),
          children: (described) => (
            <Select
              items={parentItems}
              value={values.parent}
              disabled={update.isPending}
              onValueChange={(value) => set({ parent: value ?? NONE })}
            >
              <SelectTrigger className="w-full" {...described}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{m.device_edit_parent_none()}</SelectItem>
                {options.neighbours.length > 0 && (
                  <>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel>{m.device_edit_parent_cdp()}</SelectLabel>
                      {options.neighbours.map((choice) => (
                        <SelectItem key={choice.deviceId} value={String(choice.deviceId)} disabled={choice.below}>
                          <span dir="ltr">{choiceLabel(choice)}</span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </>
                )}
                {options.others.length > 0 && (
                  <>
                    <SelectSeparator />
                    <SelectGroup>
                      <SelectLabel>{m.device_edit_parent_others()}</SelectLabel>
                      {options.others.map((choice) => (
                        <SelectItem key={choice.deviceId} value={String(choice.deviceId)} disabled={choice.below}>
                          <span dir="ltr">{choiceLabel(choice)}</span>
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </>
                )}
              </SelectContent>
            </Select>
          ),
        })}

        {options.strangers.length > 0 && (
          <div className="flex flex-col gap-1 text-body-sm">
            <span className="text-muted-foreground">{m.device_edit_strangers()}</span>
            <ul className="flex flex-col gap-0.5">
              {options.strangers.map((stranger) => (
                <li key={`${stranger.localPort}|${stranger.name}`} dir="ltr" className="text-start text-foreground">
                  {stranger.name} · {[stranger.localPort, stranger.remotePort].filter(Boolean).join(" ↔ ")}
                </li>
              ))}
            </ul>
          </div>
        )}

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
