import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { ArrowRightIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { describeApiFailure } from "#/lib/api-error";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import { client, orpc } from "#/orpc/client";
import type { SetupStepEvent } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";
import { PlanView } from "#/routes/settings_setup_deviceId/components/plan-view";
import { ProgressView } from "#/routes/settings_setup_deviceId/components/progress-view";
import { SaveView } from "#/routes/settings_setup_deviceId/components/save-view";
import { SignInForm } from "#/routes/settings_setup_deviceId/components/sign-in-form";
import type { SwitchAccount } from "#/routes/settings_setup_deviceId/components/sign-in-form";

/*===== Route =====*/
// One device's setup (PLAN.md 3.10), in four steps on one page: sign in with the admin's own account (the monitor
// backs the switch up and plans), read the plan, apply it while each step shows, then save to the startup-config.
// The password stays in this page's memory only, for the steps that sign in again; leaving the page drops it.

const deviceQuery = (deviceId: number) => orpc.setup.device.queryOptions({ input: { deviceId } });

function parseDeviceId(value: string): number | null {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/settings/setup/$deviceId")({
  loader: async ({ context, params }) => {
    const deviceId = parseDeviceId(params.deviceId);
    if (deviceId === null) throw notFound();
    return orNotFound(context.queryClient.ensureQueryData(deviceQuery(deviceId)));
  },
  head: (args) =>
    pageMeta({ args, title: m.setup_device_title({ device: args.loaderData?.device.name ?? "" }), index: false }),
  component: SetupDevicePage,
});

/*===== Page =====*/
type Applying = { steps: SetupStepEvent[]; running: boolean; error: string | null };

function SetupDevicePage() {
  const deviceId = parseDeviceId(Route.useParams().deviceId)!;
  const { data } = useSuspenseQuery(deviceQuery(deviceId));
  const { device, settings } = data;
  const queryClient = useQueryClient();

  const [account, setAccount] = useState<SwitchAccount | null>(null);
  const [applying, setApplying] = useState<Applying | null>(null);
  const prepare = useMutation(orpc.setup.prepare.mutationOptions());
  const prepared = prepare.data ?? null;
  const prepareFailure = prepare.error
    ? describeApiFailure({ error: prepare.error, fallback: m.setup_failed() }).message
    : null;

  /*------ Steps ------*/
  const read = (next: SwitchAccount) => {
    setAccount(next);
    setApplying(null);
    prepare.mutate({ deviceId, username: next.username, password: next.password, clock: next.clock });
  };

  const apply = async () => {
    if (!account || !prepared) return;
    setApplying({ steps: [], running: true, error: null });
    try {
      const events = await client.setup.run({
        deviceId,
        username: account.username,
        password: account.password,
        clock: account.clock,
        planHash: prepared.planHash,
      });
      for await (const step of events) {
        // A step's `done` replaces its `running`; the steps show in the order they start.
        setApplying((current) => ({
          running: true,
          error: null,
          steps: current?.steps.some((entry) => entry.step === step.step)
            ? current.steps.map((entry) => (entry.step === step.step ? step : entry))
            : [...(current?.steps ?? []), step],
        }));
      }
      setApplying((current) => current && { ...current, running: false });
    } catch (error) {
      setApplying((current) => ({
        steps: current?.steps ?? [],
        running: false,
        error: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
      }));
    } finally {
      // The device may be watched now: on the map, the wall screen, the archive and the list of waiting ones.
      await Promise.all(
        [orpc.setup.key(), orpc.map.key(), orpc.config.key(), orpc.availability.key()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    }
  };

  const finished = applying?.steps.find((step) => step.step === "finished");
  const busy = prepare.isPending || Boolean(applying?.running);

  return (
    <section className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      {/*===== Header =====*/}
      <div className="flex flex-col gap-3">
        <Link
          to="/settings/setup"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-body-sm text-brand-text outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <ArrowRightIcon className="size-4 ltr:rotate-180" />
          {m.setup_back()}
        </Link>
        <PageHeader kicker={m.setup_title()} title={m.setup_device_title({ device: device.name })} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
          <bdi dir="ltr" className="font-mono tabular-nums">
            {device.mgmtIp}
          </bdi>
          <span>{device.buildingName}</span>
          <Badge variant={device.pending ? "warning" : "success"}>
            {device.pending ? m.setup_state_pending() : m.setup_state_active()}
          </Badge>
        </div>
      </div>

      {!settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      {/* Not after this page's own setup, whose outcome says it already. */}
      {!device.pending && !applying && (
        <Alert variant="info">
          <AlertTitle>{m.setup_again_title()}</AlertTitle>
          <AlertDescription>{m.setup_again_body()}</AlertDescription>
        </Alert>
      )}
      <SetupSettingsSummary settings={settings} />

      {/*===== Steps =====*/}
      <SignInForm
        ntpServer={settings.ntpServer}
        disabled={!settings.monitor || busy}
        pending={prepare.isPending}
        failure={prepareFailure}
        onSubmit={read}
      />
      {prepared && (
        <PlanView
          deviceId={deviceId}
          prepared={prepared}
          disabled={busy || finished !== undefined}
          applying={Boolean(applying?.running)}
          onApply={() => void apply()}
        />
      )}
      {applying && <ProgressView steps={applying.steps} running={applying.running} error={applying.error} />}
      {finished?.status === "done" && account && <SaveView deviceId={deviceId} account={account} name={device.name} />}
    </section>
  );
}
