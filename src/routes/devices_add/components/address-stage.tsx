import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftIcon, CircleAlertIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "#/components/primitive/field/field";
import { Input } from "#/components/primitive/input/input";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Tabs, TabsList, TabsTrigger } from "#/components/primitive/tabs/tabs";
import { toast } from "#/components/primitive/toast/toast";
import { FormAlert } from "#/components/shared/form-alert/form-alert";
import { describeApiFailure } from "#/lib/api-error";
import { orpc } from "#/orpc/client";
import type { DeviceAddSwitchOutput } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { PlaceNote } from "#/routes/devices_add/components/place-note";
import type { AddPlace } from "#/routes/devices_add/components/place-note";
import { RangeSearch } from "#/routes/devices_add/components/range-search";
import { StageList } from "#/routes/devices_add/components/stage-list";

/*===== Address =====*/
// The flow's first stage: the switch's address. The monitor signs in there with its own account, reads what the switch
// is, backs its config up and reads its CDP; the switch is stored unfinished and the flow goes on with it. The tabs
// switch to a range of addresses (`RangeSearch`), whose switches then go through the stages together.

type NotReady = Extract<DeviceAddSwitchOutput, { kind: "not-ready" }>;

const notReadyText = (result: NotReady, address: string) => {
  switch (result.cause) {
    case "off":
      return m.setup_detail_no_account();
    case "silent":
      return m.add_error_silent({ address });
    case "failed":
      return m.add_error_failed({ reason: result.reason });
  }
};

export function AddressStage({
  settings,
  place,
  initialAddress,
  range,
}: {
  settings: { account: boolean };
  place: AddPlace;
  initialAddress: string;
  /** The range form rather than one address. */
  range: boolean;
}) {
  const navigate = useNavigate({ from: "/devices/add" });
  const tabs = (
    <Tabs
      value={range ? "range" : "one"}
      onValueChange={(value) =>
        void navigate({
          search: (prev) => ({ ...prev, range: value === "range" || undefined }),
          replace: true,
        })
      }
    >
      <TabsList aria-label={m.add_mode_label()}>
        <TabsTrigger value="one">{m.add_mode_one()}</TabsTrigger>
        <TabsTrigger value="range">{m.add_mode_range()}</TabsTrigger>
      </TabsList>
    </Tabs>
  );

  return (
    <div className="flex flex-col gap-6">
      <StageList current="address" />
      {range ? (
        <RangeSearch settings={settings} place={place} tabs={tabs} />
      ) : (
        <OneAddress settings={settings} place={place} initialAddress={initialAddress} tabs={tabs} />
      )}
    </div>
  );
}

/*===== One Address =====*/
function OneAddress({
  settings,
  place,
  initialAddress,
  tabs,
}: {
  settings: { account: boolean };
  place: AddPlace;
  initialAddress: string;
  tabs: ReactNode;
}) {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [address, setAddress] = useState(initialAddress);
  const [notReady, setNotReady] = useState<string | null>(null);

  const add = useMutation(
    orpc.device.addSwitch.mutationOptions({
      onSuccess: async (result, input) => {
        if (result.kind === "not-ready") return setNotReady(notReadyText(result, input.mgmtIp));
        await queryClient.invalidateQueries({ queryKey: orpc.device.key() });
        if (result.kind === "unfinished") {
          toast.add({ title: m.add_switch_unfinished({ name: result.name }), type: "info" });
        }
        // Replaced: going back from the next stage leaves the flow rather than adding the switch again.
        await navigate({ to: "/devices/add", search: { device: result.deviceId }, replace: true });
      },
    }),
  );
  const failure = add.error ? describeApiFailure({ error: add.error, fallback: m.add_switch_failed() }) : null;
  const error = failure?.fields.mgmtIp;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.add_stage_address()}</CardTitle>
        <CardDescription>{m.add_address_intro()}</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            setNotReady(null);
            add.mutate({ mgmtIp: address, buildingId: place.buildingId });
          }}
        >
          <FieldGroup>
            {tabs}
            {!settings.account && (
              <Alert variant="warning">
                <CircleAlertIcon />
                <AlertDescription>{m.setup_detail_no_account()}</AlertDescription>
              </Alert>
            )}
            <FormAlert message={failure?.message ?? undefined} />
            {notReady && (
              <Alert variant="destructive" role="alert">
                <CircleAlertIcon />
                <AlertTitle>{m.add_not_ready_title()}</AlertTitle>
                <AlertDescription>{notReady}</AlertDescription>
              </Alert>
            )}

            <Field data-invalid={!!error || undefined}>
              <FieldLabel htmlFor={`${id}-address`}>{m.device_field_address()}</FieldLabel>
              <Input
                id={`${id}-address`}
                dir="ltr"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder="192.168.0.10"
                value={address}
                disabled={add.isPending}
                aria-invalid={!!error}
                aria-describedby={`${id}-address-hint${error ? ` ${id}-address-error` : ""}`}
                onChange={(event) => setAddress(event.target.value)}
              />
              <FieldDescription id={`${id}-address-hint`}>{m.add_address_hint()}</FieldDescription>
              <FieldError id={`${id}-address-error`}>{error}</FieldError>
            </Field>

            <PlaceNote place={place} />

            <div>
              <Button type="submit" variant="highlight" disabled={add.isPending || !settings.account}>
                {add.isPending ? <Spinner data-icon="inline-start" /> : null}
                {add.isPending ? m.add_address_reading() : m.add_address_submit()}
                {!add.isPending && <ArrowLeftIcon data-icon="inline-end" className="ltr:rotate-180" />}
              </Button>
            </div>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}
