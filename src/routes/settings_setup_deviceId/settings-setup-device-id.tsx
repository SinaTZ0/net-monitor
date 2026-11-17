import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { ArrowRightIcon } from "lucide-react";

import { PageHeader } from "#/components/shared/page-header/page-header";
import { SwitchSetup } from "#/components/shared/switch-setup/switch-setup";
import { orNotFound } from "#/lib/not-found";
import { pageMeta } from "#/lib/seo";
import { orpc } from "#/orpc/client";
import { m } from "#/paraglide/messages";

/*===== Route =====*/
// One device's setup (PLAN.md 3.10) on its own page (`SwitchSetup`), all with the monitor's own account.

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
function SetupDevicePage() {
  const deviceId = parseDeviceId(Route.useParams().deviceId)!;
  const { data } = useSuspenseQuery(deviceQuery(deviceId));
  const { device, settings } = data;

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
        <PageHeader kicker={m.devices_title()} title={m.setup_device_title({ device: device.name })} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
          <bdi dir="ltr" className="font-mono tabular-nums">
            {device.mgmtIp}
          </bdi>
          <span>{device.buildingName ?? m.device_no_building()}</span>
        </div>
      </div>

      {/*===== Steps =====*/}
      <SwitchSetup device={device} settings={settings} />
    </section>
  );
}
