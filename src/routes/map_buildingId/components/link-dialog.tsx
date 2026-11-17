import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#/components/primitive/alert-dialog/alert-dialog";
import { Button } from "#/components/primitive/button/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/primitive/select/select";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { canTakeLink } from "#/components/shared/building-map/build-map-graph";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import type { MapSnapshot } from "#/orpc/map/contract";
import { m } from "#/paraglide/messages";

/*===== Link Dialog =====*/
// An other device's link (`map.addLink`), after it was drawn to a switch or hub on the canvas, or picked from the devices
// panel's menu. The switch's port is optional: with it the link shows the port's traffic and goes down with it. The
// device's old link up is replaced; the network tree then hangs it from the new far end.

/** The device being linked, and the far end when it was drawn to one. */
export type LinkDraft = { deviceId: number; toDeviceId?: number };

const NO_PORT = "none";

export function LinkDialog({
  snapshot,
  draft,
  onClose,
}: {
  snapshot: MapSnapshot;
  draft: LinkDraft | null;
  onClose: () => void;
}) {
  return (
    <AlertDialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        {/* Keyed: each drawn link starts from its own far end, not the last dialog's choices. */}
        {draft && (
          <LinkForm key={`${draft.deviceId}-${draft.toDeviceId}`} snapshot={snapshot} draft={draft} onDone={onClose} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function LinkForm({ snapshot, draft, onDone }: { snapshot: MapSnapshot; draft: LinkDraft; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const device = snapshot.devices.find((entry) => entry.id === draft.deviceId);

  /*------ Choices ------*/
  // This building's switches, cores and hubs; a device can't hang from itself.
  const targets = snapshot.devices
    .filter((entry) => entry.buildingId === snapshot.building.id && entry.id !== draft.deviceId && canTakeLink(entry))
    .toSorted((one, other) => one.name.localeCompare(other.name));
  const [toId, setToId] = useState(draft.toDeviceId === undefined ? "" : String(draft.toDeviceId));
  const [port, setPort] = useState(NO_PORT);
  const target = targets.find((entry) => String(entry.id) === toId);
  const isSwitch = target !== undefined && target.kind !== "other";

  // A switch's ports, as its SNMP walk found them; a hub has none the monitor knows.
  const detail = useQuery({
    ...orpc.device.detail.queryOptions({ input: { deviceId: target?.id ?? 0 } }),
    enabled: isSwitch,
  });
  const ports = isSwitch ? (detail.data?.ports ?? []) : [];
  const portItems = [
    { value: NO_PORT, label: m.map_link_no_port() },
    ...ports.map((entry) => ({
      value: entry.name,
      // What's on the port already: several devices may share one (a hub or a dumb switch between them).
      label: [entry.name, entry.alias, entry.peer && `→ ${entry.peer.name}`].filter(Boolean).join(" · "),
    })),
  ];
  const targetItems = targets.map((entry) => ({ value: String(entry.id), label: entry.name }));

  /*------ Saving ------*/
  const link = useMutation(
    orpc.map.addLink.mutationOptions({
      onSuccess: async () => {
        await Promise.all(
          [orpc.map.key(), orpc.device.key(), orpc.topology.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        toast.add({ title: m.map_link_added({ name: device?.name ?? "", to: target?.name ?? "" }), type: "success" });
        onDone();
      },
    }),
  );
  const failure = link.error ? describeApiFailure({ error: link.error, fallback: m.map_link_failed() }) : null;
  const submit = () => {
    if (!target) return;
    link.mutate({ deviceId: draft.deviceId, toDeviceId: target.id, port: port === NO_PORT ? null : port });
  };

  const select = ({
    name,
    label,
    hint,
    items,
    value,
    onChange,
    disabled,
  }: {
    name: "toDeviceId" | "port";
    label: string;
    hint?: string;
    items: { value: string; label: string }[];
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
  }) => {
    const error = failure?.fields[name];
    return (
      <Field data-invalid={!!error || undefined}>
        <FieldLabel htmlFor={`${id}-${name}`}>{label}</FieldLabel>
        <Select
          items={items}
          value={value}
          disabled={disabled || link.isPending}
          onValueChange={(next) => onChange(next ?? "")}
        >
          <SelectTrigger
            id={`${id}-${name}`}
            className="w-full"
            aria-invalid={!!error}
            aria-describedby={
              [hint && `${id}-${name}-hint`, error && `${id}-${name}-error`].filter(Boolean).join(" ") || undefined
            }
          >
            <SelectValue placeholder={m.map_link_pick()} />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                <span dir="auto">{item.label}</span>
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
      className="contents"
    >
      <AlertDialogHeader>
        <AlertDialogTitle>{m.map_link_title({ name: device?.name ?? "" })}</AlertDialogTitle>
        <AlertDialogDescription>{m.map_link_description()}</AlertDialogDescription>
      </AlertDialogHeader>

      <FieldGroup>
        <FormAlert message={failure?.message ?? undefined} />
        {select({
          name: "toDeviceId",
          label: m.map_link_to(),
          items: targetItems,
          value: toId,
          onChange: (value) => {
            setToId(value);
            // Another switch's ports don't fit.
            setPort(NO_PORT);
          },
        })}
        {select({
          name: "port",
          label: m.map_link_port(),
          hint: target?.kind === "other" ? m.map_link_port_hub() : m.map_link_port_hint(),
          items: portItems,
          value: port,
          onChange: setPort,
          disabled: !isSwitch || detail.isPending,
        })}
      </FieldGroup>

      <AlertDialogFooter>
        <AlertDialogCancel type="button">{m.map_edit_cancel()}</AlertDialogCancel>
        <Button type="submit" disabled={!target || link.isPending}>
          {link.isPending && <Spinner data-icon="inline-start" />}
          {m.map_link_submit()}
        </Button>
      </AlertDialogFooter>
    </form>
  );
}
