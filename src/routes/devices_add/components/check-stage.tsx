import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { CircleCheckIcon, CircleMinusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Check =====*/
// The flow's last stage: the switch's first ping answer and first SNMP answer, each ticked as the collector's rounds
// bring them in. Finishing doesn't wait for them: the device page shows the same as they arrive.

/** The collector pings every 10 s and polls SNMP every 30 s: a little faster shows each answer soon after. */
const CHECK_REFETCH_MS = 5000;

type Tick = "waiting" | "done" | "off";

export function CheckStage({ device }: { device: { id: number; name: string } }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = useQuery({
    ...orpc.device.detail.queryOptions({ input: { deviceId: device.id } }),
    refetchInterval: CHECK_REFETCH_MS,
  });
  const now = detail.data?.device;
  const ping: Tick = now?.lastPingAt && now.state === "up" ? "done" : "waiting";
  const snmp: Tick = !now ? "waiting" : !now.snmpEnabled ? "off" : now.lastSnmpAt ? "done" : "waiting";

  const finish = useMutation(
    orpc.device.setStage.mutationOptions({
      onSuccess: async () => {
        await Promise.all(
          [orpc.setup.device.key(), orpc.device.key()].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
        );
        toast.add({ title: m.add_switch_done({ name: device.name }), type: "success" });
        await navigate({ to: "/devices/$deviceId", params: { deviceId: String(device.id) } });
      },
    }),
  );
  const failure = finish.error ? describeApiFailure({ error: finish.error, fallback: m.add_switch_failed() }) : null;
  const waiting = ping === "waiting" || snmp === "waiting";

  return (
    <Card live={waiting}>
      <CardHeader>
        <CardTitle>{m.add_stage_check()}</CardTitle>
        <CardDescription>{m.add_check_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4">
          <FormAlert message={failure?.message ?? undefined} />
          <ul aria-live="polite" className="flex flex-col gap-2 text-body">
            <TickRow tick={ping} label={m.add_check_ping()} />
            <TickRow tick={snmp} label={m.add_check_snmp()} off={m.add_check_snmp_off()} />
          </ul>
          {waiting && <p className="text-body-sm text-muted-foreground">{m.add_check_finish_anyway()}</p>}
          <div>
            <Button
              variant={waiting ? "outline" : "highlight"}
              disabled={finish.isPending}
              onClick={() => finish.mutate({ deviceIds: [device.id], stage: "done" })}
            >
              {finish.isPending && <Spinner data-icon="inline-start" />}
              {m.add_check_done()}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function TickRow({ tick, label, off }: { tick: Tick; label: string; off?: string }) {
  const icon: Record<Tick, ReactNode> = {
    done: <CircleCheckIcon aria-hidden className="size-5 shrink-0 text-success" />,
    waiting: <Spinner aria-hidden className="size-5 shrink-0" />,
    off: <CircleMinusIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />,
  };
  const state: Record<Tick, string> = {
    done: m.add_check_state_done(),
    waiting: m.add_check_state_waiting(),
    off: off ?? "",
  };
  return (
    <li className="flex items-start gap-2">
      {icon[tick]}
      <span className="flex flex-col">
        <span>{label}</span>
        <span className="text-body-sm text-muted-foreground">{state[tick]}</span>
      </span>
    </li>
  );
}
