import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, GitForkIcon } from "lucide-react";
import { useId, useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "#/components/primitive/field/field";
import { RadioGroup, RadioGroupItem } from "#/components/primitive/radio-group/radio-group";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import type { DeviceKind } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import { SWITCH_KINDS } from "#/orpc/device/contract";
import type { NetworkTreeView } from "#/orpc/topology/contract";
import { m } from "#/paraglide/messages";

/*===== What It Is =====*/
// The flow's second stage: the switch's name and model are its own (`show version`); its kind was guessed from the
// model, and the admin confirms it. Beside it, where the network tree hangs it, or why it can't yet.

type SwitchKind = (typeof SWITCH_KINDS)[number];

const KIND_HINT: Record<SwitchKind, () => string> = {
  switch: m.add_kind_switch_hint,
  core: m.add_kind_core_hint,
};

export function KindStage({ device }: { device: { id: number; kind: DeviceKind } }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<SwitchKind>(device.kind === "core" ? "core" : "switch");
  const confirm = useMutation(
    orpc.device.confirmKind.mutationOptions({
      onSuccess: () =>
        Promise.all(
          [orpc.setup.device.key(), orpc.device.key(), orpc.topology.key(), orpc.map.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        ),
    }),
  );
  const failure = confirm.error ? describeApiFailure({ error: confirm.error, fallback: m.add_switch_failed() }) : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.add_stage_kind()}</CardTitle>
        <CardDescription>{m.add_kind_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <FormAlert message={failure?.message ?? undefined} />
          <RadioGroup
            aria-label={m.device_edit_kind()}
            value={kind}
            onValueChange={(value) => setKind(value as SwitchKind)}
            disabled={confirm.isPending}
          >
            {SWITCH_KINDS.map((option) => (
              <FieldLabel key={option} htmlFor={`${id}-${option}`}>
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle>{DEVICE_KIND_LABEL[option]()}</FieldTitle>
                    <FieldDescription>{KIND_HINT[option]()}</FieldDescription>
                  </FieldContent>
                  <RadioGroupItem value={option} id={`${id}-${option}`} />
                </Field>
              </FieldLabel>
            ))}
          </RadioGroup>

          <TreePlace deviceId={device.id} storedKind={device.kind} kind={kind} />

          <div>
            <Button
              variant="highlight"
              disabled={confirm.isPending}
              onClick={() => confirm.mutate({ deviceId: device.id, kind })}
            >
              {confirm.isPending && <Spinner data-icon="inline-start" />}
              {m.add_kind_confirm()}
              <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />
            </Button>
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

/*===== Tree Place =====*/
/**
 * Where the network tree hangs the switch, as it is stored now (the kind confirmed here moves it when it differs):
 * under which device and by which ports, a root as a core, or no route yet. Says when the tree isn't applied yet.
 */
function TreePlace({ deviceId, storedKind, kind }: { deviceId: number; storedKind: DeviceKind; kind: SwitchKind }) {
  const tree = useQuery({ ...orpc.topology.tree.queryOptions(), staleTime: 0 });
  if (!tree.data) {
    return (
      <p className="flex items-center gap-2 text-body-sm text-muted-foreground">
        <Spinner />
        {m.common_loading()}
      </p>
    );
  }
  const place = placeOf({ tree: tree.data, deviceId, storedKind, kind });

  return (
    <div className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-body-sm">
      <GitForkIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
      <div className="flex flex-col gap-1">
        {place.kind === "under" ? (
          <span className="text-foreground">
            {m.add_tree_under()} <bdi dir="ltr">{place.name}</bdi>
            {place.ports && (
              <bdi dir="ltr" className="block text-caption text-muted-foreground">
                {place.ports}
              </bdi>
            )}
          </span>
        ) : (
          <span className="text-foreground">{place.text}</span>
        )}
        {!tree.data.open && (
          <span className="text-muted-foreground">
            {m.add_tree_closed()}{" "}
            <Link
              to="/network-tree"
              className="rounded-sm text-brand-text underline-offset-4 outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            >
              {m.device_edit_parent_tree_link()}
            </Link>
          </span>
        )}
      </div>
    </div>
  );
}

type Place = { kind: "under"; name: string; ports: string } | { kind: "text"; text: string };

function placeOf({
  tree,
  deviceId,
  storedKind,
  kind,
}: {
  tree: NetworkTreeView;
  deviceId: number;
  storedKind: DeviceKind;
  kind: SwitchKind;
}): Place {
  if (kind === "core") return { kind: "text", text: m.add_tree_core() };
  // Stored as a core, confirmed a switch: the tree places it once confirmed.
  if (storedKind === "core") return { kind: "text", text: m.add_tree_after_confirm() };
  const node = tree.nodes.find((entry) => entry.id === deviceId);
  const parent = node && !node.noRoute ? tree.nodes.find((entry) => entry.id === node.treeParentId) : undefined;
  if (!node || !parent) return { kind: "text", text: m.add_tree_no_route() };
  const ports = node.ports.map((pair) => [pair.local, pair.remote].filter(Boolean).join(" ↔ ")).join(", ");
  return { kind: "under", name: parent.name, ports };
}
