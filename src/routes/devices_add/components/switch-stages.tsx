import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeftIcon, CircleCheckIcon } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { SwitchSetup } from "#/components/shared/switch-setup/switch-setup";
import { describeApiFailure } from "#/lib/api-error";
import { DEVICE_KIND_LABEL } from "#/lib/device-labels";
import { kindNeedsSetup } from "#/lib/network-constants";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";
import { CheckStage } from "#/routes/devices_add/components/check-stage";
import { KindStage } from "#/routes/devices_add/components/kind-stage";
import { StageList } from "#/routes/devices_add/components/stage-list";
import { addingSwitchQuery } from "#/routes/devices_add/queries";

/*===== Switch Stages =====*/
// A stored, unfinished switch: the stage it stopped at (`setupStage`), continued. Each stage's end is stored, so
// leaving the page and coming back (Continue on the devices page) opens the same stage.

export function SwitchStages({ deviceId }: { deviceId: number }) {
  const { data } = useSuspenseQuery(addingSwitchQuery(deviceId));
  const { device, settings } = data;

  if (!kindNeedsSetup(device.kind) || device.setupStage === null) return <Finished device={device} />;

  return (
    <div className="flex flex-col gap-6">
      <StageList current={device.setupStage} />

      {/*------ The Switch ------*/}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 className="text-h3">
          <bdi dir="ltr">{device.name}</bdi>
        </h2>
        <span className="text-body-sm text-muted-foreground">
          <bdi dir="ltr" className="font-mono tabular-nums">
            {device.mgmtIp}
          </bdi>
          {device.model && (
            <>
              {" · "}
              <bdi dir="ltr">{device.model}</bdi>
            </>
          )}
          {" · "}
          {DEVICE_KIND_LABEL[device.kind]()}
        </span>
      </div>

      {device.setupStage === "kind" && <KindStage device={device} />}
      {device.setupStage === "setup" && <SetupStage device={device} settings={settings} />}
      {device.setupStage === "check" && <CheckStage device={device} />}
    </div>
  );
}

/*===== Set Up =====*/
// The switch's lines (`SwitchSetup`); once applied, or skipped, the flow waits for its first answers.

function SetupStage({
  device,
  settings,
}: {
  device: { id: number; name: string };
  settings: { monitor: string; ntpServer: string; snmp: boolean; account: boolean };
}) {
  const queryClient = useQueryClient();
  const [applied, setApplied] = useState(false);
  const next = useMutation(
    orpc.device.setStage.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.setup.device.key() }),
    }),
  );
  const failure = next.error ? describeApiFailure({ error: next.error, fallback: m.add_switch_failed() }) : null;

  return (
    <div className="flex flex-col gap-6">
      <SwitchSetup device={device} settings={settings} onFinished={() => setApplied(true)} />
      <FormAlert message={failure?.message ?? undefined} />
      <div className="flex flex-wrap items-center gap-3">
        {applied && (
          <Button
            variant="highlight"
            disabled={next.isPending}
            onClick={() => next.mutate({ deviceIds: [device.id], stage: "check" })}
          >
            {next.isPending && <Spinner data-icon="inline-start" />}
            {m.add_setup_next()}
            <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />
          </Button>
        )}
        {!applied && (
          <Button
            variant="ghost"
            disabled={next.isPending}
            onClick={() => next.mutate({ deviceIds: [device.id], stage: "check" })}
          >
            {m.add_setup_skip()}
          </Button>
        )}
      </div>
    </div>
  );
}

/*===== Finished =====*/

function Finished({ device }: { device: { id: number; name: string } }) {
  return (
    <Alert variant="success">
      <CircleCheckIcon />
      <AlertTitle>{m.add_finished_title({ name: device.name })}</AlertTitle>
      <AlertDescription>
        <p>{m.add_finished_body()}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <Link
            to="/devices/$deviceId"
            params={{ deviceId: String(device.id) }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {m.add_open_device()}
          </Link>
          <Link to="/devices/add" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            {m.add_another()}
          </Link>
        </div>
      </AlertDescription>
    </Alert>
  );
}
