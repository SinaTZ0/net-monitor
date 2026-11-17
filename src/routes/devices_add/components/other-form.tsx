import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { DeviceIconPicker } from "#/components/shared/device-icon/device-icon";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import type { DeviceIcon } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { PlaceNote } from "#/routes/devices_add/components/place-note";
import type { AddPlace } from "#/routes/devices_add/components/place-note";

/*===== Another Device =====*/
// An access point or another device in one short form: a name, an address and, for another device, its icon. It is
// only pinged, from the collector's next round; it hangs from the switch it is linked to on the map.

export function OtherForm({
  kind,
  place,
  initial,
}: {
  kind: "ap" | "other";
  place: AddPlace;
  initial: { name: string; mgmtIp: string };
}) {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [values, setValues] = useState({ ...initial, icon: null as DeviceIcon | null });
  const set = (patch: Partial<typeof values>) => setValues((current) => ({ ...current, ...patch }));

  const add = useMutation(
    orpc.device.addOther.mutationOptions({
      onSuccess: async ({ deviceId, name }) => {
        await Promise.all(
          [orpc.device.key(), orpc.map.key(), orpc.topology.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.add_other_done({ name }), type: "success" });
        await navigate({ to: "/devices/$deviceId", params: { deviceId: String(deviceId) } });
      },
    }),
  );
  const failure = add.error ? describeApiFailure({ error: add.error, fallback: m.add_other_failed() }) : null;

  const field = ({
    name,
    label,
    hint,
    children,
  }: {
    name: "name" | "mgmtIp";
    label: string;
    hint: string;
    children: (described: { id: string; "aria-invalid": boolean; "aria-describedby": string }) => ReactNode;
  }) => {
    const error = failure?.fields[name];
    return (
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
        {children({
          id: `${id}-${name}`,
          "aria-invalid": !!error,
          "aria-describedby": `${id}-${name}-hint${error ? ` ${id}-${name}-error` : ""}`,
        })}
        <FieldDescription id={`${id}-${name}-hint`}>{hint}</FieldDescription>
        <FieldError id={`${id}-${name}-error`}>{error}</FieldError>
      </Field>
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{kind === "ap" ? m.add_choice_ap() : m.add_choice_other()}</CardTitle>
        <CardDescription>{kind === "ap" ? m.add_ap_intro() : m.add_other_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            add.mutate({ kind, ...values, buildingId: place.buildingId });
          }}
        >
          <FieldGroup>
            <FormAlert message={failure?.message ?? undefined} />
            {field({
              name: "name",
              label: m.device_edit_name(),
              hint: m.add_other_name_hint(),
              children: (described) => (
                <Input
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={values.name}
                  disabled={add.isPending}
                  onChange={(event) => set({ name: event.target.value })}
                  {...described}
                />
              ),
            })}
            {field({
              name: "mgmtIp",
              label: m.device_field_address(),
              hint: m.add_other_address_hint(),
              children: (described) => (
                <Input
                  dir="ltr"
                  inputMode="decimal"
                  autoComplete="off"
                  spellCheck={false}
                  value={values.mgmtIp}
                  disabled={add.isPending}
                  onChange={(event) => set({ mgmtIp: event.target.value })}
                  {...described}
                />
              ),
            })}
            {kind === "other" && (
              <Field>
                <FieldTitle id={`${id}-icon-label`}>{m.device_edit_field_icon()}</FieldTitle>
                <DeviceIconPicker
                  id={`${id}-icon`}
                  aria-labelledby={`${id}-icon-label`}
                  value={values.icon}
                  disabled={add.isPending}
                  onChange={(icon) => set({ icon })}
                />
              </Field>
            )}

            <PlaceNote place={place} />

            <div>
              <Button type="submit" variant="highlight" disabled={add.isPending}>
                {add.isPending && <Spinner data-icon="inline-start" />}
                {m.add_other_submit()}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
