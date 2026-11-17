import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { ListPlusIcon, PlusIcon, RefreshCwIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import { useState } from "react";

import { Alert, AlertDescription, AlertTitle } from "#/components/primitive/alert/alert";
import { Badge } from "#/components/primitive/badge/badge";
import { Button } from "#/components/primitive/button/button";
import { buttonVariants } from "#/components/primitive/button/button.styles";
import { Spinner } from "#/components/primitive/spinner/spinner";
import { toast } from "#/components/primitive/toast/toast";
import { DEVICE_KIND_ICON } from "#/components/shared/building-map/device-node";
import { AddDeviceSheet } from "#/components/shared/device-form/device-form";
import { PageHeader } from "#/components/shared/page-header/page-header";
import { SetupSettingsSummary } from "#/components/shared/setup-summary/setup-summary";
import { describeApiFailure } from "#/lib/api-error";
import { SETUP_SECTION_LABEL } from "#/lib/device-labels";
import { formatNumber } from "#/lib/locale";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import type { IncompleteDevice } from "#/orpc/setup/contract";
import { m } from "#/paraglide/messages";
import { AddRangeSheet } from "#/routes/settings_setup/components/add-range-sheet";

/*===== Route =====*/
// Device setup (PLAN.md 3.10), titled "Add device": a switch is added, alone or by a range of addresses, only when the
// monitor's own account signs in to it. Below, the monitored switches that sign-in found lacking parts of the
// template, each checked again or set up on its own page.

const setupQuery = () => orpc.setup.devices.queryOptions();

export const Route = createFileRoute("/_site-layout/_app-layout/_admin-layout/settings/setup")({
  loader: ({ context }) => context.queryClient.ensureQueryData(setupQuery()),
  head: (args) => pageMeta({ args, title: m.setup_title(), index: false }),
  component: SetupPage,
});

/*===== Page =====*/
function SetupPage() {
  const { data } = useSuspenseQuery(setupQuery());
  const [adding, setAdding] = useState(false);
  const [addingRange, setAddingRange] = useState(false);

  return (
    <section className="mx-auto flex max-w-site flex-col gap-6 px-4 py-10 sm:px-6">
      <PageHeader
        kicker={m.section_admin()}
        title={m.setup_title()}
        intro={m.setup_intro()}
        actions={
          <>
            <Button variant="outline" onClick={() => setAddingRange(true)}>
              <ListPlusIcon data-icon="inline-start" />
              {m.device_range_open()}
            </Button>
            <Button variant="highlight" onClick={() => setAdding(true)}>
              <PlusIcon data-icon="inline-start" />
              {m.map_devices_add()}
            </Button>
          </>
        }
      />

      {!data.settings.monitor && (
        <Alert variant="warning">
          <TriangleAlertIcon />
          <AlertTitle>{m.setup_off_title()}</AlertTitle>
          <AlertDescription>{m.setup_off_body()}</AlertDescription>
        </Alert>
      )}
      <SetupSettingsSummary settings={data.settings} />

      {/*===== Monitored, Not Complete =====*/}
      <section aria-labelledby="setup-incomplete-title" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="setup-incomplete-title" className="flex items-baseline gap-2 text-h3">
            {m.setup_incomplete_title()}
            <span className="text-body-sm text-muted-foreground tabular-nums">
              {formatNumber(data.incomplete.length)}
            </span>
          </h2>
          <p className="text-body-sm text-muted-foreground">{m.setup_incomplete_hint()}</p>
        </div>
        {data.incomplete.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-grid p-6 text-body text-muted-foreground">
            {m.setup_incomplete_none()}
          </p>
        ) : (
          <ul className="flex flex-col overflow-hidden rounded-lg bg-card shadow-sm ring-1 ring-border">
            {data.incomplete.map((device) => (
              <IncompleteRow key={device.id} device={device} canSetUp={Boolean(data.settings.monitor)} />
            ))}
          </ul>
        )}
      </section>

      <AddDeviceSheet open={adding} onOpenChange={setAdding} />
      <AddRangeSheet open={addingRange} onOpenChange={setAddingRange} />
    </section>
  );
}

/*===== Checking Again =====*/
/**
 * The monitor signs in to the switch with its own account again (`setup.activate`) and checks what it still lacks. The
 * toast says how it went.
 */
function useCheckAgain(name: string) {
  const queryClient = useQueryClient();
  return useMutation(
    orpc.setup.activate.mutationOptions({
      onSuccess: async ({ missing }) => {
        await Promise.all(
          [orpc.setup.key(), orpc.map.key(), orpc.availability.key()].map((queryKey) =>
            queryClient.invalidateQueries({ queryKey }),
          ),
        );
        const complete = missing.length === 0;
        toast.add({
          title: complete ? m.setup_check_complete({ name }) : m.setup_check_still_missing({ name }),
          type: complete ? "success" : "warning",
        });
      },
      onError: (error) =>
        toast.add({
          title: describeApiFailure({ error, fallback: m.setup_failed() }).message ?? m.setup_failed(),
          type: "error",
        }),
    }),
  );
}

/*===== Incomplete Row =====*/
function IncompleteRow({ device, canSetUp }: { device: IncompleteDevice; canSetUp: boolean }) {
  const Icon = DEVICE_KIND_ICON[device.kind];
  const check = useCheckAgain(device.name);

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 last:border-b-0">
      <Icon aria-hidden className="size-5 shrink-0 text-brand-text" />
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <bdi dir="ltr" className="max-w-full truncate text-body text-foreground">
          {device.name}
        </bdi>
        <span className="flex flex-wrap gap-x-3 text-body-sm text-muted-foreground">
          <bdi dir="ltr" className="font-mono tabular-nums">
            {device.mgmtIp}
          </bdi>
          <span>{[device.buildingName, device.areaName].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex flex-wrap items-center gap-1.5 text-body-sm text-muted-foreground">
          {m.setup_incomplete_missing()}
          {device.missing.map((section) => (
            <Badge key={section} variant="warning">
              {SETUP_SECTION_LABEL[section]()}
            </Badge>
          ))}
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={check.isPending}
          onClick={() => check.mutate({ deviceId: device.id })}
        >
          {check.isPending ? <Spinner data-icon="inline-start" /> : <RefreshCwIcon data-icon="inline-start" />}
          {m.setup_check_again()}
        </Button>
        {canSetUp && (
          <Link
            to="/settings/setup/$deviceId"
            params={{ deviceId: String(device.id) }}
            className={buttonVariants({ size: "sm" })}
          >
            <WrenchIcon data-icon="inline-start" />
            {m.setup_start()}
          </Link>
        )}
      </div>
    </li>
  );
}
