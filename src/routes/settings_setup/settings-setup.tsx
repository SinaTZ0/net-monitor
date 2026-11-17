import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ArrowRightIcon, PlayIcon, SaveIcon, SquareIcon, TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "#/components/primitive/alert-dialog/alert-dialog";
import { Button } from "#/components/primitive/button/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "#/components/primitive/card/card";
import { Field, FieldContent, FieldDescription, FieldLabel } from "#/components/primitive/field/field";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { Switch } from "#/components/primitive/switch/switch";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { planLineCount } from "#/components/shared/setup-plan/setup-plan";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { kindNeedsSetup } from "#/lib/network-constants";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { DeviceRow } from "#/orpc/device/contract";
import { m } from "#/paraglide/messages";
import { SwitchItem } from "#/routes/settings_setup/components/switch-item";
import { finishedDone, isApplicable, isSaveable, useGroupSetup } from "#/routes/settings_setup/hooks/use-group-setup";
import type { Entry } from "#/routes/settings_setup/hooks/use-group-setup";
import { groupSetupSearchSchema } from "#/routes/settings_setup/search-params";

/*===== Route =====*/
// Several switches' setup together (PLAN.md 3.10), chosen on the devices page: each is read and planned as on its own
// page, one yes applies the plans one switch at a time, and a second yes saves them on the switches.

const settingsQuery = () => orpc.setup.settings.queryOptions();
const devicesQuery = () => orpc.device.all.queryOptions();

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/settings/setup")({
  validateSearch: groupSetupSearchSchema,
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(settingsQuery()),
      context.queryClient.ensureQueryData(devicesQuery()),
    ]);
  },
  head: (args) => pageMeta({ args, title: m.setup_group_title_plain(), index: false }),
  component: GroupSetupPage,
});

/*===== Page =====*/
function GroupSetupPage() {
  const { ids } = Route.useSearch();
  const { data: settings } = useSuspenseQuery(settingsQuery());
  const { data: all } = useSuspenseQuery(devicesQuery());
  // Only switches are set up; an ID that is gone, or of another kind, is left out. Kept as the page opened: a switch
  // removed meanwhile is still shown until the page is opened again.
  const [devices] = useState(() => all.filter((device) => ids.includes(device.id) && kindNeedsSetup(device.kind)));

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      {/*===== Header =====*/}
      <div className="flex flex-col gap-3">
        <Link
          to="/devices"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ArrowRightIcon className="size-4 ltr:rotate-180" />
          {m.nav_devices()}
        </Link>
        <PageHeader
          kicker={m.devices_title()}
          title={m.setup_group_title({ count: devices.length })}
          intro={m.setup_group_intro()}
        />
      </div>

      {!settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      <SetupSettingsSummary settings={settings} />

      {devices.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
          {m.setup_group_none()}
        </p>
      ) : (
        settings.monitor && <GroupSetup devices={devices} ntpServer={settings.ntpServer} />
      )}
    </section>
  );
}

/*===== Group =====*/
function GroupSetup({ devices, ntpServer }: { devices: DeviceRow[]; ntpServer: string }) {
  const id = useId();
  const [deviceIds] = useState(() => devices.map((device) => device.id));
  const setup = useGroupSetup({ deviceIds, enabled: true });
  const [confirming, setConfirming] = useState(false);

  const list = deviceIds.flatMap((deviceId) => {
    const entry = setup.entries[deviceId];
    return entry ? [entry] : [];
  });
  const count = (test: (entry: Entry) => boolean) => list.filter(test).length;
  const reading = count((entry) => entry.reading.status === "reading");
  const applicable = list.filter(isApplicable);
  const lines = applicable.reduce(
    (total, entry) => total + (entry.reading.status === "ready" ? planLineCount(entry.reading.prepared.plan) : 0),
    0,
  );
  const saveable = count(isSaveable);
  const busy = setup.phase !== "idle" || reading > 0;

  return (
    <>
      {/*===== Plan and Apply =====*/}
      <Card>
        <CardHeader>
          <CardTitle>{m.setup_group_step_plan()}</CardTitle>
          <CardDescription>{m.setup_group_plan_intro()}</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col gap-5">
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground" aria-live="polite">
              {reading > 0 && (
                <li className="flex items-center gap-2 text-foreground">
                  <Spinner />
                  {m.setup_group_count_reading({ count: reading })}
                </li>
              )}
              <li>{m.setup_group_count_ready({ count: applicable.length })}</li>
              <li>
                {m.setup_group_count_nothing({
                  count: count(
                    (entry) =>
                      entry.reading.status === "ready" &&
                      planLineCount(entry.reading.prepared.plan) === 0 &&
                      !entry.applying,
                  ),
                })}
              </li>
              <li>{m.setup_group_count_done({ count: count(finishedDone) })}</li>
              <li>
                {m.setup_group_count_failed({
                  count: count(
                    (entry) =>
                      entry.reading.status === "failed" ||
                      (!!entry.applying && !entry.applying.running && !finishedDone(entry)),
                  ),
                })}
              </li>
            </ul>

            <Field orientation="horizontal">
              <Switch
                id={`${id}-clock`}
                checked={setup.clock}
                disabled={busy}
                onCheckedChange={setup.changeClock}
                aria-describedby={`${id}-clock-hint`}
              />
              <FieldContent>
                <FieldLabel htmlFor={`${id}-clock`}>{m.setup_clock()}</FieldLabel>
                <FieldDescription id={`${id}-clock-hint`}>
                  {m.setup_clock_hint({ server: ntpServer || "—" })}
                </FieldDescription>
              </FieldContent>
            </Field>

            <div className="flex flex-wrap gap-2">
              {setup.phase === "applying" ? (
                <Button variant="outline" disabled={setup.stopRequested} onClick={setup.stop}>
                  {setup.stopRequested ? <Spinner data-icon="inline-start" /> : <SquareIcon data-icon="inline-start" />}
                  {setup.stopRequested ? m.setup_group_stopping() : m.setup_group_stop()}
                </Button>
              ) : (
                <Button
                  variant="highlight"
                  disabled={busy || applicable.length === 0}
                  onClick={() => setConfirming(true)}
                >
                  <PlayIcon data-icon="inline-start" />
                  {m.setup_group_apply({ count: applicable.length })}
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/*===== Each Switch =====*/}
      <ul className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
        {devices.map((device) => {
          const entry = setup.entries[device.id];
          return (
            entry && (
              <SwitchItem
                key={device.id}
                device={device}
                entry={entry}
                busy={setup.phase !== "idle"}
                onReadAgain={() => setup.readAgain(device.id)}
              />
            )
          );
        })}
      </ul>

      {/*===== Save =====*/}
      {(saveable > 0 || count((entry) => entry.saving !== null) > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>{m.setup_group_step_save()}</CardTitle>
            <CardDescription>{m.setup_group_save_intro()}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button disabled={setup.phase !== "idle" || saveable === 0} onClick={() => void setup.saveAll()}>
              {setup.phase === "saving" ? <Spinner data-icon="inline-start" /> : <SaveIcon data-icon="inline-start" />}
              {m.setup_group_save({ count: saveable })}
            </Button>
          </CardContent>
        </Card>
      )}

      {/*===== Confirm =====*/}
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{m.setup_group_confirm_title({ count: applicable.length })}</AlertDialogTitle>
            <AlertDialogDescription>{m.setup_group_confirm_body({ lines })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{m.device_add_cancel()}</AlertDialogCancel>
            <AlertDialogAction
              variant="highlight"
              onClick={() => {
                setConfirming(false);
                void setup.applyAll();
              }}
            >
              <PlayIcon data-icon="inline-start" />
              {m.setup_group_apply({ count: applicable.length })}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
