import { useMutation, useQueries, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { SETUP_SECTION_LABEL } from "#/lib/device-labels";
import { formatList } from "#/lib/locale";
import { orpc } from "#/orpc/client";
import type { DeviceDetail, DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { BatchRow, BatchTable, LaterBadge, SwitchCell, Tick } from "#/routes/devices_add/components/batch-table";
import type { TickState } from "#/routes/devices_add/components/batch-table";

/*===== Check =====*/
// The range's last stage: each switch's first ping and SNMP answers, ticked as the collector's rounds bring them in.
// Finishing doesn't wait for them; a switch whose set-up didn't complete says what it lacks, which its page lists too.

/** The collector pings every 10 s and polls SNMP every 30 s: a little faster shows each answer soon after. */
const CHECK_REFETCH_MS = 5000;

const pingOf = (now: DeviceDetail["device"] | undefined): TickState =>
  now?.lastPingAt && now.state === "up" ? "done" : "waiting";
const snmpOf = (now: DeviceDetail["device"] | undefined): TickState =>
  !now ? "waiting" : !now.snmpEnabled ? "off" : now.lastSnmpAt ? "done" : "waiting";

export function BatchCheck({ members }: { members: DeviceRow[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [here] = useState(() => members.filter((entry) => entry.setupStage === "check").map((entry) => entry.id));
  const details = useQueries({
    queries: here.map((deviceId) => ({
      ...orpc.device.detail.queryOptions({ input: { deviceId } }),
      refetchInterval: CHECK_REFETCH_MS,
    })),
  });
  const detailOf = (deviceId: number) => details[here.indexOf(deviceId)]?.data?.device;

  const finish = useMutation(
    orpc.device.setStage.mutationOptions({
      onSuccess: async () => {
        await Promise.all(
          [orpc.setup.device.key(), orpc.device.key()].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
        toast.add({ title: m.device_range_toast({ count: here.length }), type: "success" });
        await navigate({ to: "/devices" });
      },
    }),
  );
  const failure = finish.error ? describeApiFailure({ error: finish.error, fallback: m.add_switch_failed() }) : null;
  const label: Record<TickState, string> = {
    done: m.add_check_state_done(),
    waiting: m.add_check_state_waiting(),
    off: m.add_batch_snmp_off(),
    failed: "",
    queued: "",
  };

  // A switch still waiting for its first answers is live; the card is, while any is.
  const isWaiting = (deviceId: number) => {
    const now = detailOf(deviceId);
    return pingOf(now) === "waiting" || snmpOf(now) === "waiting";
  };
  const anyWaiting = here.some(isWaiting);

  return (
    <>
      <Card live={anyWaiting}>
        <CardHeader>
          <CardTitle>{m.add_stage_check()}</CardTitle>
          <CardDescription>{m.add_batch_check_intro()}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-4">
            <FormAlert message={failure?.message ?? undefined} />
            <div>
              <Button
                variant="highlight"
                disabled={finish.isPending}
                onClick={() => finish.mutate({ deviceIds: here, stage: "done" })}
              >
                {finish.isPending && <Spinner data-icon="inline-start" />}
                {m.add_batch_finish({ count: here.length })}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <BatchTable
        head={
          <>
            <span>{m.add_batch_col_switch()}</span>
            <span>{m.add_check_ping()}</span>
            <span>{m.add_check_snmp()}</span>
          </>
        }
      >
        {members.map((entry) => {
          if (!here.includes(entry.id)) {
            return (
              <BatchRow key={entry.id} dim>
                <SwitchCell name={entry.name} address={entry.mgmtIp} model={entry.model} />
                <span>
                  <LaterBadge entry={entry} />
                </span>
                <span />
              </BatchRow>
            );
          }
          const now = detailOf(entry.id);
          const ping = pingOf(now);
          const snmp = snmpOf(now);
          return (
            <BatchRow key={entry.id} live={ping === "waiting" || snmp === "waiting"}>
              <SwitchCell
                name={entry.name}
                address={entry.mgmtIp}
                model={entry.model}
                note={
                  entry.missing.length > 0 && (
                    <span className="text-caption text-warning">
                      {m.add_batch_missing({
                        sections: formatList(entry.missing.map((section) => SETUP_SECTION_LABEL[section]())),
                      })}
                    </span>
                  )
                }
              />
              {/* On a phone the columns' heads are gone: each tick says what it is. */}
              <span className="flex items-center gap-2" aria-live="polite">
                <span className="text-caption text-muted-foreground md:sr-only">{m.add_check_ping()}</span>
                <Tick state={ping} label={label[ping]} />
              </span>
              <span className="flex items-center gap-2" aria-live="polite">
                <span className="text-caption text-muted-foreground md:sr-only">{m.add_check_snmp()}</span>
                <Tick state={snmp} label={label[snmp]} />
              </span>
            </BatchRow>
          );
        })}
      </BatchTable>
    </>
  );
}
