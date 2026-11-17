import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, CircleAlertIcon, CircleCheckIcon } from "lucide-react";
import { useId, useState } from "react";

import { Alert, AlertAction, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldLabel } from "#/components/primitive/field/field";
import { RadioGroup, RadioGroupItem } from "#/components/primitive/radio-group/radio-group";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { SETUP_STAGES, kindNeedsSetup } from "#/lib/network-constants";
import type { SetupStage } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import { ipv4ToNumber } from "#/orpc/device/address-range";
import { SWITCH_KINDS } from "#/orpc/device/contract";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { BatchCheck } from "#/routes/devices_add/components/batch-check";
import { BatchSetup } from "#/routes/devices_add/components/batch-setup";
import { BatchRow, BatchTable, LaterBadge, SwitchCell } from "#/routes/devices_add/components/batch-table";
import { StageList } from "#/routes/devices_add/components/stage-list";
import { allSwitchesQuery } from "#/routes/devices_add/queries";
import { TreePlaceLine, placeOf } from "#/routes/devices_add/components/tree-place";
import type { SwitchKind } from "#/routes/devices_add/components/tree-place";

/*===== Batch Stages =====*/
// A range's switches (or every unfinished one, "Continue all") through the flow's stages together, one table per
// stage. Each switch keeps its own stage on the server, so leaving loses nothing; the page opens at the earliest stage
// among them, and the switches already past it wait, dimmed, for their own. No batch is stored: it is the list of IDs
// in the address.

/** The earliest stage among the switches; null once all are finished. */
const earliestStage = (switches: DeviceRow[]): SetupStage | null =>
  SETUP_STAGES.find((stage) => switches.some((entry) => entry.setupStage === stage)) ?? null;

export function BatchStages({ ids }: { ids: number[] | "all" }) {
  const { data: devices } = useSuspenseQuery(allSwitchesQuery());
  // Kept as the page opened: a switch finished meanwhile stays listed, dimmed, and "all" doesn't grow.
  const [memberIds] = useState(() =>
    ids === "all"
      ? devices.filter((entry) => entry.setupStage !== null && kindNeedsSetup(entry.kind)).map((entry) => entry.id)
      : ids,
  );
  const members = memberIds
    .flatMap((id) => devices.filter((entry) => entry.id === id && kindNeedsSetup(entry.kind)))
    .toSorted((a, b) => ipv4ToNumber(a.mgmtIp) - ipv4ToNumber(b.mgmtIp));
  // The page's stage moves on only when its own button says so: a switch set up moves on to its check stage at once,
  // and the set-up table stays until the save is said yes or no to.
  const [stage, setStage] = useState(() => earliestStage(members));

  if (stage === null) return <NothingLeft />;

  return (
    <div className="flex flex-col gap-6">
      <StageList current={stage} />
      {/* Each stage moves its own switches on to the next, so the next stage has them all. */}
      {stage === "kind" && <BatchKind members={members} onDone={() => setStage("setup")} />}
      {stage === "setup" && <BatchSetup members={members} onDone={() => setStage("check")} />}
      {stage === "check" && <BatchCheck members={members} />}
    </div>
  );
}

/*===== Nothing Left =====*/
function NothingLeft() {
  return (
    <Alert variant="success">
      <CircleCheckIcon />
      <AlertTitle>{m.add_batch_none_title()}</AlertTitle>
      <AlertDescription>
        <p>{m.add_batch_none_body()}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link to="/devices" className={buttonVariants({ variant: "outline", size: "sm" })}>
            {m.nav_devices()}
          </Link>
          <Link to="/devices/add" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            {m.add_another()}
          </Link>
        </div>
      </AlertDescription>
    </Alert>
  );
}

/*===== What They Are =====*/
// Each switch's kind, guessed from its model, confirmed together; beside each, where the network tree hangs it (with
// the kind chosen here), or why it can't yet. The tree's own blocker is said once, above.

function BatchKind({ members, onDone }: { members: DeviceRow[]; onDone: () => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const [here] = useState(() => new Set(members.filter((entry) => entry.setupStage === "kind").map((e) => e.id)));
  const [kinds, setKinds] = useState<Record<number, SwitchKind>>(() =>
    Object.fromEntries(members.map((entry) => [entry.id, entry.kind === "core" ? "core" : "switch"])),
  );
  const tree = useQuery({ ...orpc.topology.tree.queryOptions(), staleTime: 0 });
  const confirm = useMutation(
    orpc.device.confirmKind.mutationOptions({
      onSuccess: async () => {
        await Promise.all(
          [orpc.setup.device.key(), orpc.device.key(), orpc.topology.key(), orpc.map.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        onDone();
      },
    }),
  );
  const failure = confirm.error ? describeApiFailure({ error: confirm.error, fallback: m.add_switch_failed() }) : null;
  const later = members.length - here.size;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>{m.add_stage_kind()}</CardTitle>
          <CardDescription>
            {later > 0 ? m.add_batch_continuing({ count: members.length, here: here.size }) : m.add_batch_kind_intro()}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            {tree.data && !tree.data.open && (
              <Alert variant="warning">
                <CircleAlertIcon />
                <AlertTitle>{m.add_batch_tree_closed_title()}</AlertTitle>
                <AlertDescription>{m.add_batch_tree_closed_body()}</AlertDescription>
                <AlertAction>
                  <Link to="/network-tree" className={buttonVariants({ variant: "outline", size: "sm" })}>
                    {m.device_edit_parent_tree_link()}
                  </Link>
                </AlertAction>
              </Alert>
            )}
            <FormAlert message={failure?.message ?? undefined} />
            <div>
              <Button
                variant="highlight"
                disabled={confirm.isPending}
                onClick={() =>
                  confirm.mutate({
                    switches: [...here].map((deviceId) => ({ deviceId, kind: kinds[deviceId] ?? "switch" })),
                  })
                }
              >
                {confirm.isPending && <Spinner data-icon="inline-start" />}
                {m.add_batch_confirm({ count: here.size })}
                <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <BatchTable
        head={
          <>
            <span>{m.add_batch_col_switch()}</span>
            <span>{m.add_batch_col_kind()}</span>
            <span>{m.add_batch_col_tree()}</span>
          </>
        }
      >
        {members.map((entry) => {
          const active = here.has(entry.id);
          const kind = kinds[entry.id] ?? "switch";
          return (
            <BatchRow key={entry.id} dim={!active}>
              <SwitchCell name={entry.name} address={entry.mgmtIp} model={entry.model} />
              {active ? (
                <RadioGroup
                  layout="inline"
                  aria-label={m.device_edit_kind()}
                  value={kind}
                  disabled={confirm.isPending}
                  onValueChange={(value) => setKinds((current) => ({ ...current, [entry.id]: value as SwitchKind }))}
                >
                  {SWITCH_KINDS.map((option) => (
                    <Field key={option} orientation="horizontal">
                      <RadioGroupItem value={option} id={`${id}-${entry.id}-${option}`} />
                      <FieldLabel htmlFor={`${id}-${entry.id}-${option}`}>{DEVICE_KIND_LABEL[option]()}</FieldLabel>
                    </Field>
                  ))}
                </RadioGroup>
              ) : (
                <span>
                  <LaterBadge entry={entry} />
                </span>
              )}
              {tree.data ? (
                <TreePlaceLine
                  place={placeOf({
                    tree: tree.data,
                    deviceId: entry.id,
                    storedKind: entry.kind,
                    kind: active ? kind : entry.kind === "core" ? "core" : "switch",
                  })}
                />
              ) : (
                <Spinner />
              )}
            </BatchRow>
          );
        })}
      </BatchTable>
    </>
  );
}
